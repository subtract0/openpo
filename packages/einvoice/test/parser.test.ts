import { describe, it, expect } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  parseEn16931Document,
  inspectEn16931Invoice,
  buildXRechnungCiiXml,
  decimalToScaledBigInt,
  sha256Iban,
} from '@openpo/einvoice';

const SAMPLE_UBL_WITH_ALLOWANCES = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>XR-2026-777</cbc:ID>
  <cbc:IssueDate>2026-12-03</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>ENG-INFRA</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-2026-00001</cbc:ID></cac:OrderReference>
  <cac:BillingReference>
    <cac:InvoiceDocumentReference><cbc:ID>XR-2026-700</cbc:ID></cac:InvoiceDocumentReference>
  </cac:BillingReference>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme>
    <cbc:CompanyID>DE812871812</cbc:CompanyID>
    <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
  </cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>DE89 3704 0044 0532 0130 00</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
    <cbc:Amount currencyID="EUR">10.00</cbc:Amount>
  </cac:AllowanceCharge>
  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>true</cbc:ChargeIndicator>
    <cbc:Amount currencyID="EUR">5.00</cbc:Amount>
  </cac:AllowanceCharge>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">37.05</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">195.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">232.05</cbc:TaxInclusiveAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">200.00</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>2</cbc:LineID></cac:OrderLineReference>
    <cac:Item><cbc:Name>NVMe Node</cbc:Name><cac:SellersItemIdentification><cbc:ID>NODE-01</cbc:ID></cac:SellersItemIdentification></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">20.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>`;

const SAMPLE_CII_NO_BT132 = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>ZF-2026-999</ram:ID>
    <ram:TypeCode>381</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261204</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:SellerAssignedID>NODE-03</ram:SellerAssignedID>
        <ram:Name>Line Three Item</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>19.90</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">5</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>99.50</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>ENG-INFRA</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Hetzner GmbH</ram:Name>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE812871812</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>PO-2026-00001</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:InvoiceReferencedDocument><ram:IssuerAssignedID>ZF-2026-1002</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>
      <ram:SpecifiedTradeAllowanceCharge>
        <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
        <ram:ActualAmount>4.50</ram:ActualAmount>
      </ram:SpecifiedTradeAllowanceCharge>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>95.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">18.05</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>113.05</ram:GrandTotalAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

describe('EN 16931 Parser Hardening Suite (Passes 1–3)', () => {
  it('scales decimals with zero IEEE-754 float drift', () => {
    expect(decimalToScaledBigInt('19.90', 2)).toBe(1990n);
    expect(decimalToScaledBigInt('0.1', 2) + decimalToScaledBigInt('0.2', 2)).toBe(30n);
    expect(decimalToScaledBigInt('2.5', 6)).toBe(2_500_000n);
    expect(decimalToScaledBigInt('-12.345', 2)).toBe(-1235n);
  });

  it('parses UBL 2.1 XRechnung with BT-132, BT-25, BG-20/BG-21, and normalized IBAN hash', async () => {
    const parsed = await parseEn16931Document(
      Buffer.from(SAMPLE_UBL_WITH_ALLOWANCES, 'utf8'),
      'application/xml'
    );
    expect(parsed.sourceFormat).toBe('xrechnung_ubl');
    expect(parsed.invoiceNumber).toBe('XR-2026-777');
    expect(parsed.poReferenceRaw).toBe('PO-2026-00001');
    expect(parsed.precedingInvoiceNumber).toBe('XR-2026-700');
    expect(parsed.docAllowancesMinor).toBe(1000n);
    expect(parsed.docChargesMinor).toBe(500n);
    expect(parsed.totalNetMinor).toBe(19500n);
    expect(parsed.totalGrossMinor).toBe(23205n);
    expect(parsed.sellerIbanHash).toBe(sha256Iban('DE89370400440532013000'));
    expect(parsed.lines[0].poLineRef).toBe(2);
    expect(parsed.lines[0].qtyInvoicedMicro).toBe(10_000_000n);
  });

  it('enforces Pass 1 CII BT-132 strictness (never falls back to seller BT-126) & extracts ZUGFeRD PDF/A-3', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('ZUGFeRD 2.4 Credit Note Test', { x: 40, y: 780, size: 14, font });
    await pdf.attach(Buffer.from(SAMPLE_CII_NO_BT132, 'utf8'), 'factur-x.xml', {
      mimeType: 'text/xml',
    });
    const pdfBytes = await pdf.save();

    const parsed = await parseEn16931Document(pdfBytes, 'application/pdf');
    expect(parsed.sourceFormat).toBe('facturx_cii');
    expect(parsed.invoiceTypeCode).toBe('381');
    expect(parsed.issueDate).toBe('2026-12-04');
    expect(parsed.precedingInvoiceNumber).toBe('ZF-2026-1002');
    expect(parsed.docAllowancesMinor).toBe(450n);
    // Seller line ID is "1", but BuyerOrderReferencedDocument.LineID (BT-132) is absent -> MUST be null
    expect(parsed.lines[0].invoiceLineId).toBe('1');
    expect(parsed.lines[0].poLineRef).toBeNull();
  });

  it('blocks XXE / Billion Laughs XML entity expansion attacks', async () => {
    const bomb = `<?xml version="1.0"?>
<!DOCTYPE lolz [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
]>
<Invoice><ID>&lol2;</ID></Invoice>`;

    await expect(
      parseEn16931Document(Buffer.from(bomb, 'utf8'), 'application/xml')
    ).rejects.toThrow('XML_ENTITY_DECLARATION_BLOCKED');
  });

  it('scales BT-149 BaseQuantity prices, prefers matching currency TaxTotal, and guards int32 poLineRef overflow', async () => {
    const ubl = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>XR-2026-BASEQTY</cbc:ID>
  <cbc:IssueDate>2026-12-04</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:TaxTotal><cbc:TaxAmount currencyID="USD">22.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>99999999999999</cbc:LineID></cac:OrderLineReference>
    <cac:Item><cbc:Name>Packaged Compute Units</cbc:Name></cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount>
      <cbc:BaseQuantity unitCode="C62">10</cbc:BaseQuantity>
    </cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>`;

    const parsed = await parseEn16931Document(Buffer.from(ubl, 'utf8'), 'application/xml');
    expect(parsed.totalVatMinor).toBe(1900n); // Picked EUR TaxTotal over USD TaxTotal
    expect(parsed.lines[0].unitPriceMinor).toBe(1000n); // €100.00 / BaseQuantity 10 = €10.00
    expect(parsed.lines[0].poLineRef).toBeNull(); // Overflowing int32 LineID rejected cleanly
  });

  it('builds a valid EN 16931 XRechnung 3.0 PO-Flip XML that round-trips cleanly through parser & inspector (Pass 15)', async () => {
    const generated = buildXRechnungCiiXml({
      buyerAddress: {street: 'Testweg 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE'},
      sellerAddress: {street: 'Testweg 2', city: 'Bonn', postalCode: '53111', countryCode: 'DE'},
      buyerEmail: 'buyer@example.test', sellerEmail: 'seller@example.test',
      sellerContactName: 'Test Accounting', sellerContactPhone: '+49 30 000000',
      invoiceNumber: 'INV-2026-FLIP-01',
      issueDateIso: '2026-12-05',
      poNumber: 'PO-2026-00001',
      buyerName: 'Nordlicht & Partner GmbH',
      sellerName: 'NordCloud <EU> GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89 3704 0044 0532 0130 00',
      currency: 'EUR',
      lines: [
        {
          poLineNumber: 1,
          sku: 'SRV-NVME',
          description: 'EU NVMe Nodes & Backup',
          uomCode: 'C62',
          qtyMicro: '2500000', // 2.5 units
          unitPriceMinor: '20000', // €200.00 -> €500.00 net
          vatRateBps: 1900,
        },
        {
          poLineNumber: 2,
          description: 'Printed GoBD Handbook',
          uomCode: 'C62',
          qtyMicro: 1_000_000n,
          unitPriceMinor: 10_000n, // €100.00 net
          vatRateBps: 700,
        },
      ],
    });

    // Net = 500.00 + 100.00 = 600.00; VAT = 95.00 + 7.00 = 102.00; Gross = 702.00
    expect(generated.totals.netMinor).toBe(60_000n);
    expect(generated.totals.vatMinor).toBe(10_200n);
    expect(generated.totals.grossMinor).toBe(70_200n);

    const report = await inspectEn16931Invoice(Buffer.from(generated.xml, 'utf8'), 'application/xml', {
      expectedIban: 'DE89370400440532013000',
      expectedPoNumber: 'PO-2026-00001',
      expectedNetEur: '600.00',
    });
    expect(report.verdict).toBe('PASS');
    expect(report.fraudRisk).toBe(false);
    expect(report.invoiceNumber).toBe('INV-2026-FLIP-01');
    expect(report.lines.length).toBe(2);
    expect(report.lines[0].poLineRef).toBe(1);
    expect(report.lines[1].poLineRef).toBe(2);

    // Swapping IBAN on PO-Flip XML triggers instant BEC fraud halt
    const fraud = buildXRechnungCiiXml({
      buyerAddress: {street: 'Testweg 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE'},
      sellerAddress: {street: 'Testweg 2', city: 'Bonn', postalCode: '53111', countryCode: 'DE'},
      buyerEmail: 'buyer@example.test', sellerEmail: 'seller@example.test',
      sellerContactName: 'Test Accounting', sellerContactPhone: '+49 30 000000',
      invoiceNumber: 'INV-2026-FRAUD-01',
      issueDateIso: '2026-12-05',
      poNumber: 'PO-2026-00001',
      buyerName: 'Nordlicht GmbH',
      sellerName: 'NordCloud GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE02120300000000202051',
      currency: 'EUR',
      lines: [
        {
          poLineNumber: 1,
          description: 'EU NVMe Nodes',
          qtyMicro: 10_000_000n,
          unitPriceMinor: 20_000n,
        },
      ],
    });
    const fraudReport = await inspectEn16931Invoice(
      Buffer.from(fraud.xml, 'utf8'),
      'application/xml',
      {
        expectedIban: 'DE89370400440532013000',
        expectedPoNumber: 'PO-2026-00001',
      }
    );
    expect(fraudReport.verdict).toBe('HALT_FRAUD_RISK');
    expect(fraudReport.fraudRisk).toBe(true);
  });
});
