import { describe, expect, it } from 'vitest';
import {
  computeExactLineNetMinor,
  formatUnitPricePrecision,
  inspectEn16931Invoice,
  parseEn16931Document,
  verifyInvoiceLocally,
} from '@openpo/einvoice';
import { validateEn16931Arithmetic } from '../src/three-way-matcher';

const HETZNER_SUBCENT_UBL = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>CLOUD-2026-0067</cbc:ID>
  <cbc:IssueDate>2026-12-08</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>IT-OPS-01</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PostalAddress><cbc:CityName>Gunzenhausen</cbc:CityName><cbc:PostalZone>91710</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
      <cac:PartyTaxScheme><cbc:CompanyID>DE812871812</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress><cbc:CityName>Berlin</cbc:CityName><cbc:PostalZone>10115</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">0.92</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">4.82</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">0.92</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">4.82</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">5.74</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">5.74</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="HUR">720</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>CX22 Cloud Server Hourly</cbc:Name></cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="EUR">0.0067</cbc:PriceAmount>
      <cbc:BaseQuantity unitCode="HUR">1</cbc:BaseQuantity>
    </cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>`;

function makeCiiInvoice(opts: {
  id: string;
  qty: string;
  chargeAmount: string;
  basisQty?: string;
  lineTotal: string;
  net: string;
  vat: string;
  gross: string;
}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${opts.id}</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261208</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Schrauben / Energie</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice>
          <ram:ChargeAmount>${opts.chargeAmount}</ram:ChargeAmount>
          ${opts.basisQty ? `<ram:BasisQuantity unitCode="C62">${opts.basisQty}</ram:BasisQuantity>` : ''}
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${opts.qty}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>19.00</ram:RateApplicablePercent></ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${opts.lineTotal}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>REF-36</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Industriebedarf GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>20095</ram:PostcodeCode><ram:CityName>Hamburg</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Werkstatt AG</ram:Name>
        <ram:PostalTradeAddress><ram:PostcodeCode>10115</ram:PostcodeCode><ram:CityName>Berlin</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery />
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${opts.vat}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>${opts.net}</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${opts.net}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${opts.net}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">${opts.vat}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${opts.gross}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${opts.gross}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
}

describe('Pass 36 — High-precision sub-cent BT-146 / BT-149 arithmetic & verifier per-line parity', () => {
  it('computes exact sub-cent line totals and formats significant decimals cleanly', () => {
    expect(computeExactLineNetMinor(720_000_000n, 1n, 6_700n)).toBe(482n); // 0.0067 × 720 = 4.824 -> 4.82
    expect(computeExactLineNetMinor(1_000_000_000n, 5n, 45_000n)).toBe(4500n); // 0.045 × 1000 = 45.00
    expect(computeExactLineNetMinor(1_000_000_000n, 28n, 284_500n)).toBe(28450n); // 0.2845 × 1000 = 284.50
    expect(formatUnitPricePrecision(1n, 6_700n)).toBe('0.0067');
    expect(formatUnitPricePrecision(5n, 45_000n)).toBe('0.045');
    expect(formatUnitPricePrecision(28n, 284_500n)).toBe('0.2845');
    expect(formatUnitPricePrecision(1990n, 19_900_000n)).toBe('19.90');
  });

  it('passes valid UBL 2.1 sub-cent hourly cloud invoice (0.0067 EUR/h × 720h = 4.82 EUR) across all 3 evaluators', async () => {
    const bytes = new TextEncoder().encode(HETZNER_SUBCENT_UBL);
    const parsed = await parseEn16931Document(bytes, 'application/xml');
    expect(parsed.lines[0]?.unitPriceMicro).toBe(6_700n);
    expect(validateEn16931Arithmetic(parsed)).toEqual([]);

    const report = await inspectEn16931Invoice(bytes, 'application/xml', {
      expectedIban: 'DE89370400440532013000',
    });
    expect(report.verdict).toBe('PASS');
    expect(report.lines[0]?.unitPriceFormatted).toBe('0.0067');
    expect(report.checks.some((c) => c.code === 'LINE_UNIT_MATH' && c.status === 'pass')).toBe(true);

    const verified = await verifyInvoiceLocally(bytes, 'application/xml', {
      approvedVendor: { status: 'approved', vatId: 'DE812871812', iban: 'DE89370400440532013000' },
    });
    expect(verified.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(verified.payableFormatted).toBe('5.74');
  });

  it('passes valid CII wholesale BaseQuantity=1000 (45.00 EUR/1000 × 1000) & energy (0.2845 EUR/kWh × 1000) invoices across all 3 evaluators', async () => {
    const wholesaleBytes = new TextEncoder().encode(
      makeCiiInvoice({
        id: 'WS-1000-36',
        qty: '1000',
        chargeAmount: '45.00',
        basisQty: '1000',
        lineTotal: '45.00',
        net: '45.00',
        vat: '8.55',
        gross: '53.55',
      })
    );
    const wsParsed = await parseEn16931Document(wholesaleBytes, 'application/xml');
    expect(wsParsed.lines[0]?.unitPriceMicro).toBe(45_000n);
    expect(validateEn16931Arithmetic(wsParsed)).toEqual([]);

    const wsReport = await inspectEn16931Invoice(wholesaleBytes, 'application/xml');
    expect(wsReport.verdict).toBe('PASS');
    expect(wsReport.lines[0]?.unitPriceFormatted).toBe('0.045');

    const wsVerify = await verifyInvoiceLocally(wholesaleBytes, 'application/xml');
    expect(wsVerify.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(wsVerify.payableFormatted).toBe('53.55');

    const energyBytes = new TextEncoder().encode(
      makeCiiInvoice({
        id: 'KWH-2845-36',
        qty: '1000',
        chargeAmount: '0.2845',
        lineTotal: '284.50',
        net: '284.50',
        vat: '54.06',
        gross: '338.56',
      })
    );
    const enParsed = await parseEn16931Document(energyBytes, 'application/xml');
    expect(validateEn16931Arithmetic(enParsed)).toEqual([]);
    const enReport = await inspectEn16931Invoice(energyBytes, 'application/xml');
    expect(enReport.verdict).toBe('PASS');
    expect(enReport.lines[0]?.unitPriceFormatted).toBe('0.2845');
    const enVerify = await verifyInvoiceLocally(energyBytes, 'application/xml');
    expect(enVerify.decision).toBe('APPROVE_FOR_PAYMENT');
  });

  it('deterministically rejects tampered line math across inspector, verifier (REJECT_COMPLIANCE / 0.00 payable), and server matcher', async () => {
    const tamperedBytes = new TextEncoder().encode(
      makeCiiInvoice({
        id: 'TAMPER-LINE-36',
        qty: '1000',
        chargeAmount: '0.2845',
        lineTotal: '299.00', // True value is 284.50; inflated by +14.50 EUR while header totals match 299.00
        net: '299.00',
        vat: '56.81',
        gross: '355.81',
      })
    );
    const parsed = await parseEn16931Document(tamperedBytes, 'application/xml');
    expect(validateEn16931Arithmetic(parsed).some((e) => e.code === 'EN16931_LINE_MATH_MISMATCH')).toBe(true);

    const report = await inspectEn16931Invoice(tamperedBytes, 'application/xml');
    expect(report.verdict).toBe('PASS_WITH_WARNINGS');
    expect(report.checks.some((c) => c.code === 'LINE_UNIT_MATH' && c.status === 'warn')).toBe(true);

    const verified = await verifyInvoiceLocally(tamperedBytes, 'application/xml');
    expect(verified.decision).toBe('REJECT_COMPLIANCE');
    expect(verified.payableMinor).toBe('0');
    expect(verified.findings.some((f) => f.code === 'EN16931_LINE_MATH_MISMATCH' && f.severity === 'fail')).toBe(true);
  });
});
