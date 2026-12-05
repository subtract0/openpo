import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  parseEn16931Document,
  inspectEn16931Invoice,
  buildXRechnungCiiXml,
} from '@openpo/einvoice';
import {
  buildSepaPain001v09Xml,
  createWormStorageAdapter,
  validateEn16931Arithmetic,
} from '../src/index';

describe('OpenPO Pass 16 Zero-Based Audit Regression Suite', () => {
  it('parses BT-113 prepaid and BT-115 duePayableMinor (119 EUR gross - 100 EUR prepaid = 19 EUR due) in CII and UBL', async () => {
    const ciiPrepaidXml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>RE-PREPAID-19</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261205</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Final Milestone</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Seller GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Buyer GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>PO-2026-00010</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>100.00</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>19.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

    const parsed = await parseEn16931Document(Buffer.from(ciiPrepaidXml, 'utf8'), 'application/xml');
    expect(parsed.totalGrossMinor).toBe(11_900n);
    expect(parsed.prepaidMinor).toBe(10_000n);
    expect(parsed.duePayableMinor).toBe(1_900n);
    expect(validateEn16931Arithmetic(parsed)).toEqual([]);

    const withoutPayable = ciiPrepaidXml.replace('<ram:DuePayableAmount>19.00</ram:DuePayableAmount>', '');
    const incomplete = await parseEn16931Document(Buffer.from(withoutPayable), 'application/xml');
    expect(incomplete.duePayableMinor).toBeNull();
    expect(validateEn16931Arithmetic(incomplete).map((e) => e.code)).toContain('EN16931_DUE_PAYABLE_MATH_MISMATCH');

    const sepaXml = buildSepaPain001v09Xml({
      messageId: 'OPENPO-PREPAID-CHECK',
      executionDateIso: '2026-12-05',
      debtorName: 'Müller & Söhne GmbH',
      debtorIban: 'DE89370400440532013000',
      transfers: [
        {
          endToEndId: 'PO-2026-00010;<=>RE-PREPAID-19',
          amountMinor: parsed.duePayableMinor!,
          currency: 'EUR',
          creditorName: 'Straße & Öl GmbH',
          creditorIban: 'DE89370400440532013000',
          remittanceText: 'Schlussrechnung über 19 EUR',
        },
      ],
    });

    // Must wire 19.00 EUR, NEVER 119.00 EUR!
    expect(sepaXml).toContain('<InstdAmt Ccy="EUR">19.00</InstdAmt>');
    expect(sepaXml).not.toContain('>119.00<');
    // Must strip ;<=> (proving /-? ASCII range bug is gone) and transliterate German umlauts
    expect(sepaXml).not.toContain(';<=>');
    expect(sepaXml).toContain('<Nm>Mueller &amp; Soehne GmbH</Nm>');
    expect(sepaXml).toContain('<Nm>Strasse &amp; Oel GmbH</Nm>');
  });

  it('rejects impossible SEPA calendar dates like 2026-02-31 and flags BR-CO-16 due-payable tampering', async () => {
    expect(() =>
      buildSepaPain001v09Xml({
        messageId: 'OPENPO-BAD-DATE',
        executionDateIso: '2026-02-31',
        debtorName: 'Acme GmbH',
        debtorIban: 'DE89370400440532013000',
        transfers: [
          {
            endToEndId: 'E2E-1',
            amountMinor: 1000n,
            currency: 'EUR',
            creditorName: 'Vendor GmbH',
            creditorIban: 'DE89370400440532013000',
            remittanceText: 'Test',
          },
        ],
      })
    ).toThrow(/INVALID_EXECUTION_DATE/);

    const badDueXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>RE-BAD-DUE</cbc:ID>
  <cbc:IssueDate>2026-12-05</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress></cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>
    <cbc:PrepaidAmount currencyID="EUR">100.00</cbc:PrepaidAmount>
    <cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Item</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;

    const report = await inspectEn16931Invoice(Buffer.from(badDueXml, 'utf8'), 'application/xml');
    expect(report.verdict).toBe('FAIL_COMPLIANCE');
    expect(report.checks.some((c) => c.code === 'BR_CO_16_DUE_PAYABLE' && c.status === 'fail')).toBe(
      true
    );
  });

  it('PO-Flip generator includes mandatory EN 16931 BR-08/BR-10 addresses, BR-DE-2 contact & BR-CO-25 due date; addressless XML fails inspector', async () => {
    const generated = buildXRechnungCiiXml({
      buyerAddress: {street: 'Testweg 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE'},
      sellerAddress: {street: 'Testweg 2', city: 'Bonn', postalCode: '53111', countryCode: 'DE'},
      buyerEmail: 'buyer@example.test', sellerEmail: 'seller@example.test',
      sellerContactName: 'Test Accounting', sellerContactPhone: '+49 30 000000',
      invoiceNumber: 'RE-POFLIP-16',
      poNumber: 'PO-2026-00001',
      buyerName: 'Buyer GmbH',
      sellerName: 'Seller GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      currency: 'EUR',
      lines: [
        {
          poLineNumber: 1,
          description: 'Node Cluster',
          qtyMicro: 1_000_000n,
          unitPriceMinor: 10_000n,
          vatRateBps: 1900,
        },
      ],
    });

    expect(generated.xml).toContain('<ram:PostalTradeAddress>');
    expect(generated.xml).toContain('<ram:DefinedTradeContact>');
    expect(generated.xml).toContain('<ram:DueDateDateTime>');
    expect(generated.xml).toContain('<ram:BusinessProcessSpecifiedDocumentContextParameter>');

    const report = await inspectEn16931Invoice(Buffer.from(generated.xml, 'utf8'), 'application/xml', {
      expectedIban: 'DE89370400440532013000',
      expectedPoNumber: 'PO-2026-00001',
      expectedNetEur: '100.00',
    });
    expect(report.verdict).toBe('PASS');
    expect(
      report.checks.some((c) => c.code === 'BR_08_10_POSTAL_ADDRESSES' && c.status === 'pass')
    ).toBe(true);

    // Strip PostalTradeAddress -> inspector MUST fail BR-08/BR-10 instead of rubber-stamping PASS
    const strippedXml = generated.xml.replace(
      /<ram:PostalTradeAddress>[\s\S]*?<\/ram:PostalTradeAddress>/g,
      ''
    );
    const badReport = await inspectEn16931Invoice(Buffer.from(strippedXml, 'utf8'), 'application/xml');
    expect(badReport.verdict).toBe('FAIL_COMPLIANCE');
    expect(
      badReport.checks.some((c) => c.code === 'BR_08_10_POSTAL_ADDRESSES' && c.status === 'fail')
    ).toBe(true);
  });

  it('local_fs WORM adapter is idempotent on identical retry bytes and rejects colliding different bytes', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openpo-worm-p16-'));
    try {
      const adapter = createWormStorageAdapter({
        provider: 'local_fs',
        bucket: 'local',
        region: 'auto',
        localDir: tmpDir,
      });
      const bytesA = Buffer.from('<Invoice>A</Invoice>', 'utf8');
      const shaA = crypto.createHash('sha256').update(bytesA).digest('hex');

      const uri1 = await adapter.putImmutable({
        key: 'ws1/inv-1',
        bytes: bytesA,
        contentType: 'application/xml',
        sha256Hex: shaA,
        retentionYears: 8,
      });
      // Retrying exact same bytes must succeed idempotently (fixes EEXIST crash after partial DB failure)
      const uri2 = await adapter.putImmutable({
        key: 'ws1/inv-1',
        bytes: bytesA,
        contentType: 'application/xml',
        sha256Hex: shaA,
        retentionYears: 8,
      });
      expect(uri2).toBe(uri1);
      const sameDocument = { key: 'ws1/concurrent', bytes: bytesA, contentType: 'application/xml', sha256Hex: shaA, retentionYears: 8 };
      const copies = await Promise.all(Array.from({ length: 5 }, () => adapter.putImmutable(sameDocument)));
      expect(new Set(copies).size).toBe(1);
      expect((await fs.readdir(path.join(tmpDir, 'invoices', 'ws1'))).sort()).toEqual(['concurrent', 'inv-1']);

      // Different bytes at same key must still be blocked
      const bytesB = Buffer.from('<Invoice>TAMPERED</Invoice>', 'utf8');
      const shaB = crypto.createHash('sha256').update(bytesB).digest('hex');
      await expect(
        adapter.putImmutable({
          key: 'ws1/inv-1',
          bytes: bytesB,
          contentType: 'application/xml',
          sha256Hex: shaB,
          retentionYears: 8,
        })
      ).rejects.toThrow(/WORM_KEY_COLLISION_DIFFERENT_BYTES/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
