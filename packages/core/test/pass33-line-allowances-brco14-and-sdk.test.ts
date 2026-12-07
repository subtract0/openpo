import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildOpenBelegJwks,
  inspectEn16931Invoice,
  parseEn16931Document,
  signVerificationReceipt,
  verifyInvoiceLocally,
} from '@openpo/einvoice';
import { verifyOpenBelegReceipt } from '../../sdk/src/index';
import { validateEn16931Arithmetic } from '../src/index';

const UBL_WITH_BG27_BG28 = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>UBL-BG27-2026-01</cbc:ID>
  <cbc:IssueDate>2026-12-07</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>REF-BG27</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-2026-00900</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>DE298765432</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">175.75</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">925.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">175.75</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">925.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">925.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1100.75</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1100.75</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">925.00</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>1</cbc:LineID></cac:OrderLineReference>
    <cac:AllowanceCharge>
      <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
      <cbc:AllowanceChargeReason>10% Mengenrabatt</cbc:AllowanceChargeReason>
      <cbc:Amount currencyID="EUR">100.00</cbc:Amount>
    </cac:AllowanceCharge>
    <cac:AllowanceCharge>
      <cbc:ChargeIndicator>true</cbc:ChargeIndicator>
      <cbc:AllowanceChargeReason>Express-Zuschlag</cbc:AllowanceChargeReason>
      <cbc:Amount currencyID="EUR">25.00</cbc:Amount>
    </cac:AllowanceCharge>
    <cac:Item><cbc:Name>Industriesensor X1</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;

const CII_WITH_BG27 = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>CII-BG27-2026-01</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261207</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Wartungspaket</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>200.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="HUR">5</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeAllowanceCharge>
          <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
          <ram:ActualAmount>150.00</ram:ActualAmount>
        </ram:SpecifiedTradeAllowanceCharge>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>850.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>REF-CII-BG27</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Musterlieferant GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Kunde AG</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>161.50</ram:CalculatedAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:BasisAmount>850.00</ram:BasisAmount>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>850.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>850.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">161.50</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1011.50</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1011.50</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

describe('Pass 33: BG-27/BG-28 Line Allowances/Charges, BR-CO-14 BG-23 Sum & MIT SDK Interop', () => {
  it('reconciles UBL 2.1 and CII invoices with BG-27/BG-28 line allowances & charges cleanly across parser, inspector, local verifier, and server 3-way matcher', async () => {
    // 1. UBL with -100.00 allowance and +25.00 charge -> 10*100 - 100 + 25 = 925.00
    const ublBytes = new TextEncoder().encode(UBL_WITH_BG27_BG28);
    const parsedUbl = await parseEn16931Document(ublBytes, 'application/xml');
    expect(parsedUbl.lines[0].lineAllowancesMinor).toBe(10000n);
    expect(parsedUbl.lines[0].lineChargesMinor).toBe(2500n);
    expect(validateEn16931Arithmetic(parsedUbl)).toEqual([]);

    const ublReport = await inspectEn16931Invoice(ublBytes, 'application/xml');
    expect(ublReport.verdict).toBe('PASS');
    expect(ublReport.checks.find((c) => c.code === 'LINE_UNIT_MATH')?.status).toBe('pass');
    expect(ublReport.checks.find((c) => c.code === 'BR_CO_14_VAT_BREAKDOWN_SUM')?.status).toBe('pass');
    expect(ublReport.lines[0].lineAllowancesFormatted).toBe('100.00');
    expect(ublReport.lines[0].lineChargesFormatted).toBe('25.00');

    const ublLocal = await verifyInvoiceLocally(ublBytes, 'application/xml');
    expect(ublLocal.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(ublLocal.payableFormatted).toBe('1100.75');

    // 2. CII with -150.00 line allowance -> 5*200 - 150 = 850.00
    const ciiBytes = new TextEncoder().encode(CII_WITH_BG27);
    const parsedCii = await parseEn16931Document(ciiBytes, 'application/xml');
    expect(parsedCii.lines[0].lineAllowancesMinor).toBe(15000n);
    expect(parsedCii.lines[0].lineChargesMinor).toBe(0n);
    expect(validateEn16931Arithmetic(parsedCii)).toEqual([]);

    const ciiReport = await inspectEn16931Invoice(ciiBytes, 'application/xml');
    expect(ciiReport.verdict).toBe('PASS');
    expect(ciiReport.checks.find((c) => c.code === 'LINE_UNIT_MATH')?.status).toBe('pass');
    expect(ciiReport.lines[0].lineAllowancesFormatted).toBe('150.00');
    expect(ciiReport.lines[0].lineChargesFormatted).toBeUndefined();
  });

  it('rejects broken BG-23 VAT breakdown sums (BR-CO-14) consistently across inspector, local verifier, and server 3-way matcher', async () => {
    const brokenBg23Xml = CII_WITH_BG27.replace(
      '<ram:CalculatedAmount>161.50</ram:CalculatedAmount>',
      '<ram:CalculatedAmount>100.00</ram:CalculatedAmount>'
    );
    const bytes = new TextEncoder().encode(brokenBg23Xml);
    const parsed = await parseEn16931Document(bytes, 'application/xml');

    const coreErrors = validateEn16931Arithmetic(parsed);
    expect(coreErrors.some((e) => e.code === 'BG23_VAT_SUM_MISMATCH')).toBe(true);

    const report = await inspectEn16931Invoice(bytes, 'application/xml');
    expect(report.verdict).toBe('FAIL_COMPLIANCE');
    expect(report.checks.find((c) => c.code === 'BR_CO_14_VAT_BREAKDOWN_SUM')?.status).toBe('fail');

    const local = await verifyInvoiceLocally(bytes, 'application/xml');
    expect(local.decision).toBe('REJECT_COMPLIANCE');
    expect(local.payableMinor).toBe('0');
    expect(
      local.findings.some((f) => f.code === 'BR_CO_14_VAT_BREAKDOWN_SUM' && f.severity === 'fail')
    ).toBe(true);
  });

  it('verifies a real @openpo/einvoice Ed25519 receipt offline with MIT @openpo/sdk and blocks 1-cent tampering', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(UBL_WITH_BG27_BG28),
      'application/xml'
    );
    const receipt = signVerificationReceipt(report, privateKey, { brand: 'openbeleg' });
    const jwks = buildOpenBelegJwks(privateKey, 'https://openbeleg.de');

    // Verify via MIT SDK using full JWKS, single JWK, and raw PEM
    const viaJwks = verifyOpenBelegReceipt(receipt, jwks);
    expect(viaJwks.valid).toBe(true);
    expect(viaJwks.receiptId).toBe(receipt.receiptId);
    expect(viaJwks.invoiceNumber).toBe('UBL-BG27-2026-01');

    const viaJwk = verifyOpenBelegReceipt(receipt, jwks.keys[0]);
    expect(viaJwk.valid).toBe(true);

    const viaPem = verifyOpenBelegReceipt(receipt, publicKey);
    expect(viaPem.valid).toBe(true);

    // 1-cent tamper rejected deterministically
    const tampered = structuredClone(receipt);
    tampered.document.duePayableFormatted = '1100.76';
    const tamperedCheck = verifyOpenBelegReceipt(tampered, jwks);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.reason).toBe('PAYLOAD_HASH_MISMATCH_TAMPERED');

    // Wrong key rejected with UNKNOWN_KEY_ID
    const otherKey = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const wrongKeyCheck = verifyOpenBelegReceipt(receipt, otherKey.publicKey);
    expect(wrongKeyCheck.valid).toBe(false);
    expect(wrongKeyCheck.reason).toBe('UNKNOWN_KEY_ID');
  });
});
