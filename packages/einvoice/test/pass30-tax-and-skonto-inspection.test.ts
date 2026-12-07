import { describe, expect, it } from 'vitest';
import {
  buildXRechnungCiiXml,
  inspectEn16931Invoice,
  parseBrDe18SkontoTerms,
  parseEn16931Document,
} from '../src/index';

const BASE_ADDRESS = {
  street: 'Atelierstr. 8',
  city: 'Berlin',
  postalCode: '10115',
  countryCode: 'DE',
};

describe('Pass 30: BG-23 VAT Exemption (BR-E / BR-AE), BT-32 Separation & BR-DE-18 Skonto Inspection', () => {
  it('distinguishes BT-32 Steuernummer (schemeID=FC) from BT-31 VAT ID and validates Kleinunternehmer + BR-DE-18 Skonto on CII', async () => {
    const generated = buildXRechnungCiiXml({
      invoiceNumber: 'KU-2027-P30',
      buyerReference: 'KUNDEN-REF-P30',
      taxRegime: 'kleinunternehmer',
      issueDateIso: '2027-01-20',
      paymentTermsDays: 14,
      skontoDays: 10,
      skontoPercent: 2,
      sellerName: 'Studio Beispiel Design',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'studio@example.test',
      sellerContactName: 'Alex Beispiel',
      sellerContactPhone: '+49 30 000001',
      sellerAddress: BASE_ADDRESS,
      buyerName: 'Nordlicht Handel GmbH',
      buyerEmail: 'ap@example.test',
      buyerAddress: BASE_ADDRESS,
      currency: 'EUR',
      lines: [
        {
          description: 'Konzeption & Gestaltung (§ 19 UStG)',
          qtyMicro: '5000000',
          unitPriceMinor: '9500', // 5 * 95.00 = 475.00 EUR
          vatRateBps: 0,
        },
      ],
    });

    const report = await inspectEn16931Invoice(Buffer.from(generated.xml, 'utf8'), 'application/xml');
    expect(report.verdict).toBe('PASS');
    expect(report.sellerVatId).toBeNull();
    expect(report.sellerTaxNumber).toBe('12/345/67890');
    expect(report.buyerVatId).toBeNull();

    const sellerCheck = report.checks.find((c) => c.code === 'SELLER_IDENTITY_FIELDS');
    expect(sellerCheck?.status).toBe('pass');
    expect(sellerCheck?.detail).toContain('Tax No. BT-32 (12/345/67890)');
    expect(sellerCheck?.detail).not.toContain('Seller VAT ID (12/345/67890)');

    expect(report.vatBreakdown).toHaveLength(1);
    expect(report.vatBreakdown[0]).toMatchObject({
      categoryCode: 'E',
      taxableAmountFormatted: '475.00',
      taxAmountFormatted: '0.00',
    });
    expect(report.vatBreakdown[0].exemptionReason).toContain('§ 19 UStG');

    const vatCheck = report.checks.find((c) => c.code === 'VAT_EXEMPTION_AND_REGIME');
    expect(vatCheck?.status).toBe('pass');
    expect(vatCheck?.detail).toContain('Cat E');

    expect(report.skontoTerms).toHaveLength(1);
    expect(report.skontoTerms[0]).toMatchObject({
      days: 10,
      percent: '2.00',
      basisFormatted: '475.00',
      discountFormatted: '9.50',
      payableWithSkontoFormatted: '465.50',
    });

    const skontoCheck = report.checks.find((c) => c.code === 'BR_DE_18_SKONTO');
    expect(skontoCheck?.status).toBe('pass');
    expect(skontoCheck?.detail).toContain('465.50 EUR');
  });

  it('fails compliance (BR-E-10) when Category E XML omits ExemptionReason / BT-120', async () => {
    const generated = buildXRechnungCiiXml({
      invoiceNumber: 'KU-2027-NO-BT120',
      buyerReference: 'KUNDEN-REF-P30',
      taxRegime: 'kleinunternehmer',
      sellerName: 'Studio Beispiel',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'studio@example.test',
      sellerContactName: 'Alex Beispiel',
      sellerContactPhone: '+49 30 000001',
      sellerAddress: BASE_ADDRESS,
      buyerName: 'Nordlicht GmbH',
      buyerEmail: 'ap@example.test',
      buyerAddress: BASE_ADDRESS,
      currency: 'EUR',
      lines: [{ description: 'Design', qtyMicro: '1000000', unitPriceMinor: '10000', vatRateBps: 0 }],
    });

    const tampered = generated.xml.replace(/<ram:ExemptionReason>[^<]*<\/ram:ExemptionReason>/g, '');
    const report = await inspectEn16931Invoice(Buffer.from(tampered, 'utf8'), 'application/xml');
    expect(report.verdict).toBe('FAIL_COMPLIANCE');
    const vatCheck = report.checks.find((c) => c.code === 'VAT_EXEMPTION_AND_REGIME');
    expect(vatCheck?.status).toBe('fail');
    expect(vatCheck?.detail).toContain('BR-E-10');
  });

  it('validates Reverse Charge (Category AE, VATEX-EU-AE, BT-31 & BT-48) and fails BR-AE-02 when buyer VAT ID is stripped', async () => {
    const generated = buildXRechnungCiiXml({
      invoiceNumber: 'RC-2027-P30',
      buyerReference: 'PO-EU-2027-P30',
      taxRegime: 'reverse_charge',
      sellerName: 'Müller & Söhne GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'rechnung@example.test',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 000000',
      sellerAddress: BASE_ADDRESS,
      buyerName: 'Alpenwerk Handel GmbH',
      buyerVatId: 'ATU12345678',
      buyerEmail: 'ap@alpenwerk.example',
      buyerAddress: { street: 'Ringstr. 14', postalCode: '1010', city: 'Wien', countryCode: 'AT' },
      currency: 'EUR',
      lines: [{ description: 'IT Beratung EU', qtyMicro: '1000000', unitPriceMinor: '120000', vatRateBps: 0 }],
    });

    const okReport = await inspectEn16931Invoice(Buffer.from(generated.xml, 'utf8'), 'application/xml');
    expect(okReport.verdict).toBe('PASS');
    expect(okReport.sellerVatId).toBe('DE298765432');
    expect(okReport.buyerVatId).toBe('ATU12345678');
    expect(okReport.vatBreakdown[0]).toMatchObject({
      categoryCode: 'AE',
      exemptionReasonCode: 'VATEX-EU-AE',
      taxAmountFormatted: '0.00',
    });
    expect(okReport.checks.find((c) => c.code === 'VAT_EXEMPTION_AND_REGIME')?.status).toBe('pass');

    const strippedBuyerVat = generated.xml.replace(
      /<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">ATU12345678<\/ram:ID><\/ram:SpecifiedTaxRegistration>/,
      ''
    );
    const badReport = await inspectEn16931Invoice(
      Buffer.from(strippedBuyerVat, 'utf8'),
      'application/xml'
    );
    expect(badReport.verdict).toBe('FAIL_COMPLIANCE');
    const vatCheck = badReport.checks.find((c) => c.code === 'VAT_EXEMPTION_AND_REGIME');
    expect(vatCheck?.status).toBe('fail');
    expect(vatCheck?.detail).toContain('BR-AE-02');
    expect(vatCheck?.detail).toContain('BT-48');
  });

  it('parses BG-23, BT-32, BT-48, and multi-tier BR-DE-18 Skonto on UBL 2.1 invoices with exact BigInt math', async () => {
    const ublXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>UBL-RC-2027-01</cbc:ID>
  <cbc:IssueDate>2027-01-21</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE298765432</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>12/345/67890</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress><cac:Country><cbc:IdentificationCode>AT</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>ATU99887766</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:PaymentTerms>
    <cbc:Note>#SKONTO#TAGE=7#PROZENT=3.00#
#SKONTO#TAGE=14#PROZENT=2.00#BASISBETRAG=500.00#</cbc:Note>
  </cac:PaymentTerms>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1000.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>AE</cbc:ID>
        <cbc:Percent>0</cbc:Percent>
        <cbc:TaxExemptionReasonCode>VATEX-EU-AE</cbc:TaxExemptionReasonCode>
        <cbc:TaxExemptionReason>Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)</cbc:TaxExemptionReason>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1000.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1000.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="DAY">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Architecture Review</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">1000.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;

    const parsed = await parseEn16931Document(Buffer.from(ublXml, 'utf8'), 'application/xml');
    expect(parsed.sellerVatId).toBe('DE298765432');
    expect(parsed.sellerTaxNumber).toBe('12/345/67890');
    expect(parsed.buyerVatId).toBe('ATU99887766');
    expect(parsed.skontoTerms).toHaveLength(2);
    expect(parsed.skontoTerms?.[0].discountMinor).toBe(3000n); // 3% of 1000.00 = 30.00
    expect(parsed.skontoTerms?.[0].payableWithSkontoMinor).toBe(97000n); // 970.00
    expect(parsed.skontoTerms?.[1].discountMinor).toBe(1000n); // 2% of 500.00 BASISBETRAG = 10.00
    expect(parsed.skontoTerms?.[1].payableWithSkontoMinor).toBe(99000n); // 1000.00 - 10.00 = 990.00

    const report = await inspectEn16931Invoice(Buffer.from(ublXml, 'utf8'), 'application/xml');
    expect(report.verdict).toBe('PASS');
    expect(report.checks.find((c) => c.code === 'VAT_EXEMPTION_AND_REGIME')?.status).toBe('pass');
    expect(report.checks.find((c) => c.code === 'BR_DE_18_SKONTO')?.status).toBe('pass');
  });

  it('skips malformed BR-DE-18 Skonto values and handles half-up cent rounding deterministically', () => {
    const terms = parseBrDe18SkontoTerms(
      '#SKONTO#TAGE=10#PROZENT=2.00#\n#SKONTO#TAGE=0#PROZENT=2.00#\n#SKONTO#TAGE=14#PROZENT=99.00#',
      11900n // 119.00 EUR
    );
    expect(terms).toHaveLength(1);
    expect(terms[0]).toEqual({
      days: 10,
      percent: '2.00',
      basisMinor: 11900n,
      discountMinor: 238n, // 2.38 EUR
      payableWithSkontoMinor: 11662n, // 116.62 EUR
    });
  });
});
