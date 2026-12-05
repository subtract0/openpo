/**
 * Browser- & Node-safe deterministic EN 16931 CII XRechnung 3.0 XML generator (PO-Flip).
 * Zero external dependencies, zero Node built-ins, zero IEEE-754 floating-point math.
 */

export interface XRechnungPoFlipLineInput {
  poLineNumber: number; // BT-132
  sku?: string | null;
  description: string;
  uomCode?: string; // UN/ECE Rec 20 (default C62)
  qtyMicro: string | bigint; // 1_000_000 = 1 unit
  unitPriceMinor: string | bigint; // 100 = 1.00 currency unit
  vatRateBps?: number; // 1900 = 19.00%
}

export interface XRechnungPoFlipInput {
  invoiceNumber: string; // BT-1
  issueDateIso?: string; // YYYY-MM-DD (defaults to today UTC)
  poNumber: string; // BT-13
  buyerName: string;
  buyerReference?: string; // BT-10 (Leitweg-ID or cost center)
  sellerName: string;
  sellerVatId: string;
  sellerIban: string;
  currency: string;
  lines: XRechnungPoFlipLineInput[];
}

export interface XRechnungPoFlipResult {
  xml: string;
  filename: string;
  totals: {
    netMinor: bigint;
    vatMinor: bigint;
    grossMinor: bigint;
    netFormatted: string;
    vatFormatted: string;
    grossFormatted: string;
  };
}

function escapeXml(raw: string): string {
  // Strip XML 1.0 illegal control characters and escape reserved characters
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatMinorDecimal(minor: bigint): string {
  const neg = minor < 0n ? '-' : '';
  const abs = minor < 0n ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg}${whole}.${frac}`;
}

export function formatMicroQty(micro: bigint): string {
  const neg = micro < 0n ? '-' : '';
  const abs = micro < 0n ? -micro : micro;
  const whole = abs / 1_000_000n;
  const rem = (abs % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return rem ? `${neg}${whole}.${rem}` : `${neg}${whole}`;
}

function formatVatPercent(bps: number): string {
  const safe = Math.max(0, Math.min(10000, Math.round(bps)));
  const whole = Math.floor(safe / 100);
  const frac = String(safe % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

function normalizeIbanCompact(iban: string): string {
  return iban.replace(/\s+/g, '').toUpperCase();
}

function toCiiDate102(isoDate: string): string {
  const cleaned = isoDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    throw new Error(`INVALID_ISSUE_DATE_ISO:${isoDate}`);
  }
  return cleaned.replace(/-/g, '');
}

/**
 * Generates an EN 16931 XRechnung 3.0 Cross-Industry Invoice (CII) XML directly from a Purchase Order.
 * All line, tax-basis, VAT, and gross totals are computed with exact BigInt arithmetic so
 * EN 16931 BR-CO-10, BR-CO-13, and BR-CO-15 invariants hold identically.
 */
export function buildXRechnungCiiXml(input: XRechnungPoFlipInput): XRechnungPoFlipResult {
  if (!input.lines || input.lines.length === 0) {
    throw new Error('PO_FLIP_REQUIRES_AT_LEAST_ONE_LINE');
  }
  const invoiceNumber = input.invoiceNumber.trim();
  const poNumber = input.poNumber.trim();
  const sellerVatId = input.sellerVatId.replace(/\s+/g, '').toUpperCase();
  const sellerIban = normalizeIbanCompact(input.sellerIban);
  const currency = input.currency.trim().toUpperCase() || 'EUR';
  const issueDateIso = input.issueDateIso ?? new Date().toISOString().slice(0, 10);
  const issueDate102 = toCiiDate102(issueDateIso);
  const buyerRef = (input.buyerReference?.trim() || poNumber).slice(0, 120);

  if (!invoiceNumber) throw new Error('MISSING_INVOICE_NUMBER');
  if (!poNumber) throw new Error('MISSING_PO_NUMBER');
  if (!sellerIban || sellerIban.length < 15) throw new Error('INVALID_SELLER_IBAN');

  let totalNetMinor = 0n;
  const vatGroups = new Map<number, bigint>();

  const lineXmlBlocks = input.lines.map((line, idx) => {
    const qtyMicro = typeof line.qtyMicro === 'bigint' ? line.qtyMicro : BigInt(line.qtyMicro);
    const unitPriceMinor =
      typeof line.unitPriceMinor === 'bigint' ? line.unitPriceMinor : BigInt(line.unitPriceMinor);
    if (qtyMicro <= 0n) throw new Error(`INVALID_LINE_QTY:line=${idx + 1}`);
    if (unitPriceMinor < 0n) throw new Error(`INVALID_LINE_PRICE:line=${idx + 1}`);

    const lineNetMinor = (qtyMicro * unitPriceMinor + 500_000n) / 1_000_000n;
    const vatRateBps = Math.max(0, Math.min(10000, Math.round(line.vatRateBps ?? 1900)));
    const vatCategory = vatRateBps === 0 ? 'Z' : 'S';

    totalNetMinor += lineNetMinor;
    vatGroups.set(vatRateBps, (vatGroups.get(vatRateBps) ?? 0n) + lineNetMinor);

    const uomCode = escapeXml((line.uomCode?.trim() || 'C62').toUpperCase());
    const skuTag = line.sku?.trim()
      ? `\n        <ram:SellerAssignedID>${escapeXml(line.sku.trim())}</ram:SellerAssignedID>`
      : '';

    return `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${idx + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>${skuTag}
        <ram:Name>${escapeXml(line.description.trim().slice(0, 240) || `Line ${idx + 1}`)}</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>${line.poLineNumber}</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>${formatMinorDecimal(unitPriceMinor)}</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${uomCode}">${formatMicroQty(qtyMicro)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>${vatCategory}</ram:CategoryCode>
          <ram:RateApplicablePercent>${formatVatPercent(vatRateBps)}</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${formatMinorDecimal(lineNetMinor)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>`;
  });

  let totalVatMinor = 0n;
  const taxSummaryXml = Array.from(vatGroups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([bps, basisMinor]) => {
      const taxMinor = (basisMinor * BigInt(bps) + 5_000n) / 10_000n;
      totalVatMinor += taxMinor;
      const cat = bps === 0 ? 'Z' : 'S';
      return `      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${formatMinorDecimal(taxMinor)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>${formatMinorDecimal(basisMinor)}</ram:BasisAmount>
        <ram:CategoryCode>${cat}</ram:CategoryCode>
        <ram:RateApplicablePercent>${formatVatPercent(bps)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>`;
    })
    .join('\n');

  const totalGrossMinor = totalNetMinor + totalVatMinor;
  const netFormatted = formatMinorDecimal(totalNetMinor);
  const vatFormatted = formatMinorDecimal(totalVatMinor);
  const grossFormatted = formatMinorDecimal(totalGrossMinor);

  const vatRegistrationXml = sellerVatId
    ? `\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${escapeXml(sellerVatId)}</ram:ID></ram:SpecifiedTaxRegistration>`
    : '';

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${escapeXml(invoiceNumber)}</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">${issueDate102}</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lineXmlBlocks.join('\n')}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>${escapeXml(buyerRef)}</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>${escapeXml(input.sellerName.trim() || 'Supplier')}</ram:Name>${vatRegistrationXml}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${escapeXml(input.buyerName.trim() || 'Buyer')}</ram:Name>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${escapeXml(poNumber)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery />
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${escapeXml(currency)}</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${escapeXml(sellerIban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
${taxSummaryXml}
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${netFormatted}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${netFormatted}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${escapeXml(currency)}">${vatFormatted}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${grossFormatted}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${grossFormatted}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const safeFileSlug = invoiceNumber.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64) || 'invoice';
  return {
    xml,
    filename: `${safeFileSlug}-xrechnung-3.0.xml`,
    totals: {
      netMinor: totalNetMinor,
      vatMinor: totalVatMinor,
      grossMinor: totalGrossMinor,
      netFormatted,
      vatFormatted,
      grossFormatted,
    },
  };
}
