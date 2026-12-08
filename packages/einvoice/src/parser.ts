import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { XMLParser } from 'fast-xml-parser';
import {
  PDFDocument,
  PDFName,
  PDFDict,
  PDFArray,
  PDFString,
  PDFHexString,
  PDFRawStream,
} from 'pdf-lib';

export const MAX_UNCOMPRESSED_XML_BYTES = 5 * 1024 * 1024; // 5 MB hard ceiling against FlateDecode bombs
export const MAX_INVOICE_LINE_ITEMS = 500;

export type En16931SourceFormat =
  | 'xrechnung_ubl'
  | 'xrechnung_cii'
  | 'zugferd_cii'
  | 'facturx_cii';

export interface CanonicalInvoiceLine {
  invoiceLineId: string;
  poLineRef: number | null; // Strictly BT-132; never falls back to seller line ID (BT-126)
  sku: string | null;
  description: string;
  uomCode: string | null;
  qtyInvoicedMicro: bigint;
  unitPriceMinor: bigint; // 2-decimal minor units (rounded half-up for backwards-compatible DB/PO comparison)
  unitPriceMicro?: bigint; // 6-decimal micro-units of currency (exact EN 16931 BT-146 / BT-149 sub-cent precision)
  lineAllowancesMinor?: bigint; // BG-27 (BT-136) line-level allowances/discounts
  lineChargesMinor?: bigint; // BG-28 (BT-141) line-level charges/surcharges
  lineNetMinor: bigint;
}

export interface CanonicalVatBreakdown {
  categoryCode: string; // BT-118: S, Z, E, AE, K, G, O, L, M
  ratePercent: string | null; // BT-119 (e.g. "19.00", "0.00")
  taxableAmountMinor: bigint; // BT-116
  taxAmountMinor: bigint; // BT-117
  exemptionReason: string | null; // BT-120
  exemptionReasonCode: string | null; // BT-121 (e.g. VATEX-EU-AE)
}

export interface CanonicalSkontoTerm {
  days: number;
  percent: string; // Normalized 2-decimal percentage string, e.g. "2.00"
  basisMinor: bigint;
  discountMinor: bigint;
  payableWithSkontoMinor: bigint;
}

export interface CanonicalInvoice {
  sourceFormat: En16931SourceFormat;
  profileUrn: string | null;
  invoiceNumber: string;
  invoiceTypeCode: string; // 380 = Commercial Invoice, 381 = Credit Note
  precedingInvoiceNumber: string | null; // BT-25
  issueDate: string; // YYYY-MM-DD
  currency: string; // ISO 4217 3-char
  buyerReference: string | null;
  poReferenceRaw: string | null; // BT-13
  sellerVatId: string | null; // BT-31 (VA / VAT)
  sellerTaxNumber?: string | null; // BT-32 (FC / Steuernummer)
  buyerVatId?: string | null; // BT-48 (Buyer VA / VAT)
  sellerIbanHash: string | null;
  paymentMeansCode: string | null; // BT-81 (e.g. 58 = SEPA credit transfer, 30 = credit transfer)
  paymentTermsText?: string | null; // BT-20 raw payment terms note / description
  sellerPostalCountry: string | null; // BT-55 (BR-08 / BR-09)
  buyerPostalCountry: string | null; // BT-40 (BR-10 / BR-11)
  docAllowancesMinor: bigint; // BG-20
  docChargesMinor: bigint; // BG-21
  totalNetMinor: bigint;
  totalVatMinor: bigint;
  totalGrossMinor: bigint; // BT-112
  prepaidMinor: bigint; // BT-113
  roundingMinor: bigint; // BT-114
  duePayableMinor: bigint | null; // BT-115 (exact amount owed for payout!)
  vatBreakdown?: CanonicalVatBreakdown[]; // BG-23 VAT breakdown
  skontoTerms?: CanonicalSkontoTerm[]; // XRechnung BR-DE-18 parsed Skonto terms
  rawXmlSha256: string;
  embeddedXmlSha256: string;
  lines: CanonicalInvoiceLine[];
}

const KNOWN_EMBEDDED_XML = new Set([
  'factur-x.xml',
  'zugferd-invoice.xml',
  'xrechnung.xml',
  'order-x.xml',
]);

// Pass 3 Security Fix: processEntities: false blocks Billion Laughs / XXE expansion DoS
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  processEntities: false,
  allowBooleanAttributes: false,
  trimValues: true,
});

export function sha256Iban(raw: string): string {
  const normalized = raw.replace(/\s+/g, '').toUpperCase();
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Pure string-to-BigInt decimal scaler (zero IEEE-754 float math).
 * Example: decimalToScaledBigInt("19.90", 2) -> 1990n; decimalToScaledBigInt("10", 6) -> 10_000_000n.
 */
export function decimalToScaledBigInt(raw: string | number | null | undefined, scale: number): bigint {
  const cleaned = String(raw ?? '0').trim().replace(/,/g, '.');
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) throw new Error(`INVALID_DECIMAL_VALUE:${cleaned}`);
  const [, signStr, wholePart, fracPart = ''] = match;
  const neg = signStr === '-';
  const factor = 10n ** BigInt(scale);

  if (fracPart.length <= scale) {
    const padded = fracPart.padEnd(scale, '0');
    const val = BigInt(wholePart) * factor + (padded.length > 0 ? BigInt(padded) : 0n);
    return neg ? -val : val;
  }

  // Round half-up beyond target scale
  const truncated = fracPart.slice(0, scale);
  const nextDigit = Number(fracPart[scale]);
  let val = BigInt(wholePart) * factor + (truncated.length > 0 ? BigInt(truncated) : 0n);
  if (nextDigit >= 5) val += 1n;
  return neg ? -val : val;
}

export function parseBrDe18SkontoTerms(
  paymentTermsText: string | null | undefined,
  fallbackBasisMinor: bigint
): CanonicalSkontoTerm[] {
  if (!paymentTermsText) return [];
  const results: CanonicalSkontoTerm[] = [];
  const pattern =
    /#SKONTO#TAGE=(\d+)#PROZENT=([0-9]+(?:\.[0-9]{1,2})?)#(?:BASISBETRAG=([0-9]+(?:\.[0-9]{1,2})?)#)?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(paymentTermsText)) !== null) {
    const days = Number.parseInt(match[1], 10);
    if (!Number.isSafeInteger(days) || days < 1 || days > 365) continue;
    const pctBps = decimalToScaledBigInt(match[2], 2);
    if (pctBps <= 0n || pctBps > 5_000n) continue;
    const basisMinor = match[3] ? decimalToScaledBigInt(match[3], 2) : fallbackBasisMinor;
    const discountMinor = basisMinor > 0n ? (basisMinor * pctBps + 5_000n) / 10_000n : 0n;
    const rawPayable = fallbackBasisMinor - discountMinor;
    const payableWithSkontoMinor =
      fallbackBasisMinor >= 0n && rawPayable < 0n ? 0n : rawPayable;
    const pctWhole = pctBps / 100n;
    const pctFrac = (pctBps % 100n).toString().padStart(2, '0');
    results.push({
      days,
      percent: `${pctWhole.toString()}.${pctFrac}`,
      basisMinor,
      discountMinor,
      payableWithSkontoMinor,
    });
  }
  return results;
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

const PREDEFINED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/**
 * Single-pass decoding of ONLY XML 1.0 predefined entities and safe numeric character references.
 * Keeps `processEntities: false` and the `<!DOCTYPE`/`<!ENTITY` hard block intact (zero XXE risk)
 * while restoring real-world names like "Müller & Söhne GmbH & Co. KG" and references like "MUSTER-&1".
 */
export function decodeXmlEntities(raw: string): string {
  if (!raw.includes('&')) return raw;
  return raw.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (match, token: string) => {
    const named = PREDEFINED_XML_ENTITIES[token];
    if (named !== undefined) return named;
    const codePoint = token.startsWith('#x')
      ? Number.parseInt(token.slice(2), 16)
      : Number.parseInt(token.slice(1), 10);
    if (
      !Number.isFinite(codePoint) ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff) ||
      (codePoint < 0x20 && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d)
    ) {
      return match;
    }
    return String.fromCodePoint(codePoint);
  });
}

function textVal(node: unknown): string | null {
  if (node === undefined || node === null) return null;
  if (typeof node === 'string') {
    const s = decodeXmlEntities(node).trim();
    return s.length > 0 ? s : null;
  }
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (typeof node === 'object' && '#text' in (node as Record<string, unknown>)) {
    return textVal((node as Record<string, unknown>)['#text']);
  }
  return null;
}

function sanitizeProse(raw: string | null | undefined, maxLen = 240): string {
  const clean = (raw ?? 'Line Item')
    .replace(/[\r\n\t<>`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, maxLen) || 'Line Item';
}

function normalizeIsoDate(raw: string | null): string {
  if (!raw) throw new Error('MISSING_INVOICE_ISSUE_DATE');
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  throw new Error(`UNSUPPORTED_INVOICE_DATE_FORMAT:${trimmed}`);
}

const MAX_PDF_NAME_TREE_DEPTH = 32;
const MAX_PG_INT32 = 2_147_483_647;

function parsePositiveInt32(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_PG_INT32 ? n : null;
}

function scaleBigIntByBaseQty(scaledPrice: bigint, baseQtyRaw: string | null): bigint {
  if (!baseQtyRaw) return scaledPrice;
  const baseQtyMicro = decimalToScaledBigInt(baseQtyRaw, 6);
  if (baseQtyMicro <= 0n || baseQtyMicro === 1_000_000n) return scaledPrice;
  const absPrice = scaledPrice < 0n ? -scaledPrice : scaledPrice;
  const scaled = (absPrice * 1_000_000n + baseQtyMicro / 2n) / baseQtyMicro;
  return scaledPrice < 0n ? -scaled : scaled;
}

function roundMicroPriceToMinor(priceMicro: bigint): bigint {
  const neg = priceMicro < 0n;
  const abs = neg ? -priceMicro : priceMicro;
  const minor = (abs + 5_000n) / 10_000n;
  return neg ? -minor : minor;
}

/**
 * Pass 36: Exact zero-float EN 16931 line net calculation supporting sub-cent BT-146 unit prices
 * and BT-149 BaseQuantity scaling (up to 6 decimals, e.g. 0.0067 EUR/h or 45.00 EUR per 1000 units).
 * Falls back cleanly to 2-decimal unitPriceMinor when unitPriceMicro is not provided.
 */
export function computeExactLineNetMinor(
  qtyInvoicedMicro: bigint,
  unitPriceMinor: bigint,
  unitPriceMicro?: bigint
): bigint {
  if (unitPriceMicro !== undefined) {
    // qtyInvoicedMicro (10^-6) * unitPriceMicro (10^-6) = 10^-12 currency units -> divide by 10^10 for 10^-2 minor units
    const prod = qtyInvoicedMicro * unitPriceMicro;
    const neg = prod < 0n;
    const abs = neg ? -prod : prod;
    const rounded = (abs + 5_000_000_000n) / 10_000_000_000n;
    return neg ? -rounded : rounded;
  }
  const prod = qtyInvoicedMicro * unitPriceMinor;
  const neg = prod < 0n;
  const abs = neg ? -prod : prod;
  const rounded = (abs + 500_000n) / 1_000_000n;
  return neg ? -rounded : rounded;
}

/**
 * Formats an invoice unit price with at least 2 decimals ("19.90") and preserves significant
 * sub-cent decimals up to 6 places ("0.0067", "0.045", "0.2845") when present.
 */
export function formatUnitPricePrecision(unitPriceMinor: bigint, unitPriceMicro?: bigint): string {
  if (unitPriceMicro !== undefined && unitPriceMicro % 10_000n !== 0n) {
    const neg = unitPriceMicro < 0n;
    const abs = neg ? -unitPriceMicro : unitPriceMicro;
    const whole = abs / 1_000_000n;
    const fracRaw = (abs % 1_000_000n).toString().padStart(6, '0');
    const trimmed = fracRaw.replace(/0+$/, '');
    const frac = trimmed.length < 2 ? fracRaw.slice(0, 2) : trimmed;
    return `${neg ? '-' : ''}${whole.toString()}.${frac}`;
  }
  const neg = unitPriceMinor < 0n;
  const abs = neg ? -unitPriceMinor : unitPriceMinor;
  return `${neg ? '-' : ''}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Pass 3/8 Fix: recursively walk ISO 32000 /Names and /Kids trees with cycle & depth protection */
function collectEmbeddedNameEntries(
  node: PDFDict,
  out: Array<{ name: string; spec: PDFDict }>,
  visited = new Set<PDFDict>(),
  depth = 0
): void {
  if (depth > MAX_PDF_NAME_TREE_DEPTH || visited.has(node)) return;
  visited.add(node);
  const namesArr = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (namesArr) {
    for (let i = 0; i < namesArr.size(); i += 2) {
      const k = namesArr.lookup(i);
      const spec = namesArr.lookupMaybe(i + 1, PDFDict);
      const name =
        k instanceof PDFString || k instanceof PDFHexString ? k.decodeText().toLowerCase() : '';
      if (name && spec) out.push({ name, spec });
    }
  }
  const kidsArr = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (kidsArr) {
    for (let i = 0; i < kidsArr.size(); i++) {
      const kid = kidsArr.lookupMaybe(i, PDFDict);
      if (kid) collectEmbeddedNameEntries(kid, out, visited, depth + 1);
    }
  }
}

async function safeInflatePdfStream(stream: PDFRawStream): Promise<Buffer> {
  const filterObj = stream.dict.lookup(PDFName.of('Filter'));

  // Case 1: Uncompressed embedded XML stream
  if (!filterObj) {
    if (stream.contents.byteLength > MAX_UNCOMPRESSED_XML_BYTES) {
      throw new Error(`PDF_STREAM_BOMB_LIMIT_EXCEEDED:max=${MAX_UNCOMPRESSED_XML_BYTES}`);
    }
    return Buffer.from(stream.contents);
  }

  // Case 2: Allow ONLY a single /FlateDecode filter (blocks chained zip-bomb filter arrays)
  const isSingleFlate =
    filterObj === PDFName.of('FlateDecode') ||
    (filterObj instanceof PDFArray &&
      filterObj.size() === 1 &&
      filterObj.lookup(0) === PDFName.of('FlateDecode'));

  if (!isSingleFlate) {
    throw new Error('UNSUPPORTED_OR_CHAINED_PDF_STREAM_FILTER');
  }

  // Stream through zlib with hard C++-level maxOutputLength abort
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const inflate = zlib.createInflate({ maxOutputLength: MAX_UNCOMPRESSED_XML_BYTES });

    const source = Readable.from([Buffer.from(stream.contents)]);
    const failLimit = () => {
      source.destroy();
      inflate.destroy();
      reject(new Error(`PDF_STREAM_BOMB_LIMIT_EXCEEDED:max=${MAX_UNCOMPRESSED_XML_BYTES}`));
    };

    inflate.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > MAX_UNCOMPRESSED_XML_BYTES) return failLimit();
      chunks.push(chunk);
    });
    inflate.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ERR_BUFFER_TOO_LARGE') return failLimit();
      reject(new Error(`PDF_FLATE_DECODE_ERROR:${err.message}`));
    });
    inflate.on('end', () => resolve(Buffer.concat(chunks, totalBytes)));

    source.pipe(inflate);
  });
}

export async function extractXmlFromPdfA3Bounded(pdfBytes: Uint8Array): Promise<string | null> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const names = pdfDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const embeddedFiles = names?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  if (!embeddedFiles) return null;

  const entries: Array<{ name: string; spec: PDFDict }> = [];
  collectEmbeddedNameEntries(embeddedFiles, entries);

  for (const { name, spec } of entries) {
    if (!KNOWN_EMBEDDED_XML.has(name) && !name.endsWith('.xml')) continue;
    const efDict = spec.lookupMaybe(PDFName.of('EF'), PDFDict);
    const stream = efDict?.lookup(PDFName.of('F'));
    if (!(stream instanceof PDFRawStream)) continue;
    const decoded = await safeInflatePdfStream(stream);
    return decoded.toString('utf8');
  }
  return null;
}

export const extractXmlFromPdfA3 = extractXmlFromPdfA3Bounded;

function parseUbl21(
  doc: Record<string, any>,
  isCreditNote: boolean,
  rawXmlSha256: string,
  embeddedXmlSha256: string
): CanonicalInvoice {
  const invoiceNumber = textVal(doc.ID);
  if (!invoiceNumber) throw new Error('UBL_MISSING_INVOICE_NUMBER');

  const profileUrn = textVal(doc.CustomizationID);
  const invoiceTypeCode =
    textVal(isCreditNote ? doc.CreditNoteTypeCode : doc.InvoiceTypeCode) ?? (isCreditNote ? '381' : '380');
  const issueDate = normalizeIsoDate(textVal(doc.IssueDate));
  const currency = (textVal(doc.DocumentCurrencyCode) ?? 'EUR').toUpperCase();
  const buyerReference = textVal(doc.BuyerReference);
  const poReferenceRaw = textVal(doc.OrderReference?.ID);

  // Pass 2: BT-25 preceding invoice reference
  const billingRefs = asArray(doc.BillingReference);
  const precedingInvoiceNumber = textVal(billingRefs[0]?.InvoiceDocumentReference?.ID);

  // Pass 2: BG-20 allowances & BG-21 charges
  let docAllowancesMinor = 0n;
  let docChargesMinor = 0n;
  for (const ac of asArray(doc.AllowanceCharge)) {
    const amt = decimalToScaledBigInt(textVal(ac.Amount) ?? '0', 2);
    if (String(textVal(ac.ChargeIndicator)).toLowerCase() === 'true') docChargesMinor += amt;
    else docAllowancesMinor += amt;
  }

  // Seller VAT ID (BT-31) & Seller Tax Number (BT-32) + Buyer VAT ID (BT-48)
  const taxSchemes = asArray(doc.AccountingSupplierParty?.Party?.PartyTaxScheme);
  const vatScheme =
    taxSchemes.find((s) => textVal(s?.TaxScheme?.ID)?.toUpperCase() === 'VAT') ??
    taxSchemes.find((s) => !textVal(s?.TaxScheme?.ID));
  const sellerVatId = textVal(vatScheme?.CompanyID);
  const fcScheme = taxSchemes.find((s) => {
    const id = textVal(s?.TaxScheme?.ID)?.toUpperCase();
    return Boolean(id && id !== 'VAT');
  });
  const sellerTaxNumber = textVal(fcScheme?.CompanyID);

  const buyerTaxSchemes = asArray(doc.AccountingCustomerParty?.Party?.PartyTaxScheme);
  const buyerVatScheme =
    buyerTaxSchemes.find((s) => textVal(s?.TaxScheme?.ID)?.toUpperCase() === 'VAT') ??
    buyerTaxSchemes.find((s) => !textVal(s?.TaxScheme?.ID));
  const buyerVatId = textVal(buyerVatScheme?.CompanyID);

  // Seller & Buyer postal country (EN 16931 BR-08..BR-11)
  const sellerPostalCountry =
    textVal(doc.AccountingSupplierParty?.Party?.PostalAddress?.Country?.IdentificationCode)?.toUpperCase() ??
    null;
  const buyerPostalCountry =
    textVal(doc.AccountingCustomerParty?.Party?.PostalAddress?.Country?.IdentificationCode)?.toUpperCase() ??
    null;

  // Seller IBAN -> SHA-256 hash & BT-81 payment means code
  const paymentMeans = asArray(doc.PaymentMeans);
  const paymentMeansCode =
    paymentMeans.map((pm) => textVal(pm?.PaymentMeansCode)).find((v): v is string => Boolean(v)) ?? null;
  const rawIban = paymentMeans
    .map((pm) => textVal(pm?.PayeeFinancialAccount?.ID))
    .find((v): v is string => Boolean(v));
  const sellerIbanHash = rawIban ? sha256Iban(rawIban) : null;

  // Monetary totals (match TaxTotal in document currency first per EN 16931 multi-currency rules)
  const taxTotals = asArray(doc.TaxTotal);
  const docTaxTotal =
    taxTotals.find(
      (t) => String(t?.TaxAmount?.['@_currencyID'] ?? '').toUpperCase() === currency
    ) ?? taxTotals[0];
  const totalVatMinor = decimalToScaledBigInt(textVal(docTaxTotal?.TaxAmount) ?? '0', 2);
  const monetary = doc.LegalMonetaryTotal ?? {};
  const totalNetMinor = decimalToScaledBigInt(textVal(monetary.TaxExclusiveAmount) ?? '0', 2);
  const totalGrossMinor = decimalToScaledBigInt(
    textVal(monetary.TaxInclusiveAmount) ?? '0',
    2
  );
  const prepaidMinor = decimalToScaledBigInt(textVal(monetary.PrepaidAmount) ?? '0', 2);
  const roundingMinor = decimalToScaledBigInt(textVal(monetary.PayableRoundingAmount) ?? '0', 2);
  const rawPayableStr = textVal(monetary.PayableAmount);
  const duePayableMinor =
    rawPayableStr !== null
      ? decimalToScaledBigInt(rawPayableStr, 2)
      : null;

  // BG-23 VAT breakdown
  const vatBreakdown: CanonicalVatBreakdown[] = asArray(docTaxTotal?.TaxSubtotal)
    .map((sub) => {
      const catNode = sub?.TaxCategory ?? {};
      const categoryCode = textVal(catNode.ID)?.toUpperCase() ?? '';
      if (!categoryCode) return null;
      return {
        categoryCode,
        ratePercent: textVal(catNode.Percent),
        taxableAmountMinor: decimalToScaledBigInt(textVal(sub?.TaxableAmount) ?? '0', 2),
        taxAmountMinor: decimalToScaledBigInt(textVal(sub?.TaxAmount) ?? '0', 2),
        exemptionReason: textVal(catNode.TaxExemptionReason),
        exemptionReasonCode: textVal(catNode.TaxExemptionReasonCode),
      };
    })
    .filter((v): v is CanonicalVatBreakdown => v !== null);

  // BT-20 Payment terms & XRechnung BR-DE-18 Skonto
  const paymentTermNotes = asArray(doc.PaymentTerms)
    .flatMap((pt) => asArray(pt?.Note))
    .map((n) => textVal(n))
    .filter((v): v is string => Boolean(v));
  const paymentTermsText = paymentTermNotes.length > 0 ? paymentTermNotes.join('\n') : null;
  const skontoTerms = parseBrDe18SkontoTerms(paymentTermsText, duePayableMinor ?? totalGrossMinor);

  // Lines
  const rawLines = asArray(isCreditNote ? doc.CreditNoteLine : doc.InvoiceLine);
  if (rawLines.length > MAX_INVOICE_LINE_ITEMS) {
    throw new Error(`INVOICE_LINE_LIMIT_EXCEEDED:max=${MAX_INVOICE_LINE_ITEMS}`);
  }
  const lines: CanonicalInvoiceLine[] = rawLines.map((line, idx) => {
    const invoiceLineId = textVal(line.ID) ?? String(idx + 1);
    const poLineRaw = textVal(line.OrderLineReference?.LineID);
    const poLineRef = parsePositiveInt32(poLineRaw);

    const qtyNode = isCreditNote ? line.CreditedQuantity : line.InvoicedQuantity;
    const uomCode =
      typeof qtyNode === 'object' && qtyNode !== null && '@_unitCode' in qtyNode
        ? String(qtyNode['@_unitCode'])
        : null;
    const qtyInvoicedMicro = decimalToScaledBigInt(textVal(qtyNode) ?? '0', 6);
    const rawUnitPriceMicro = decimalToScaledBigInt(textVal(line.Price?.PriceAmount) ?? '0', 6);
    const unitPriceMicro = scaleBigIntByBaseQty(rawUnitPriceMicro, textVal(line.Price?.BaseQuantity));
    const unitPriceMinor = roundMicroPriceToMinor(unitPriceMicro);
    let lineAllowancesMinor = 0n;
    let lineChargesMinor = 0n;
    for (const ac of asArray(line.AllowanceCharge)) {
      const amt = decimalToScaledBigInt(textVal(ac?.Amount) ?? '0', 2);
      if (String(textVal(ac?.ChargeIndicator)).toLowerCase() === 'true') lineChargesMinor += amt;
      else lineAllowancesMinor += amt;
    }
    const lineNetMinor = decimalToScaledBigInt(textVal(line.LineExtensionAmount) ?? '0', 2);
    const sku = textVal(line.Item?.SellersItemIdentification?.ID);
    const description = sanitizeProse(textVal(line.Item?.Name) ?? textVal(line.Item?.Description));

    return {
      invoiceLineId,
      poLineRef,
      sku,
      description,
      uomCode,
      qtyInvoicedMicro,
      unitPriceMinor,
      unitPriceMicro,
      lineAllowancesMinor,
      lineChargesMinor,
      lineNetMinor,
    };
  });

  return {
    sourceFormat: 'xrechnung_ubl',
    profileUrn,
    invoiceNumber,
    invoiceTypeCode,
    precedingInvoiceNumber,
    issueDate,
    currency,
    buyerReference,
    poReferenceRaw,
    sellerVatId,
    sellerTaxNumber,
    buyerVatId,
    sellerIbanHash,
    paymentMeansCode,
    paymentTermsText,
    sellerPostalCountry,
    buyerPostalCountry,
    docAllowancesMinor,
    docChargesMinor,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor,
    prepaidMinor,
    roundingMinor,
    duePayableMinor,
    vatBreakdown,
    skontoTerms,
    rawXmlSha256,
    embeddedXmlSha256,
    lines,
  };
}

function parseCii(
  doc: Record<string, any>,
  fromPdf: boolean,
  rawXmlSha256: string,
  embeddedXmlSha256: string
): CanonicalInvoice {
  const ctxParam = doc.ExchangedDocumentContext?.GuidelineSpecifiedDocumentContextParameter;
  const profileUrn = textVal(ctxParam?.ID);
  const exchanged = doc.ExchangedDocument ?? {};
  const invoiceNumber = textVal(exchanged.ID);
  if (!invoiceNumber) throw new Error('CII_MISSING_INVOICE_NUMBER');

  const invoiceTypeCode = textVal(exchanged.TypeCode) ?? '380';
  const issueDate = normalizeIsoDate(textVal(exchanged.IssueDateTime?.DateTimeString));

  const tx = doc.SupplyChainTradeTransaction ?? {};
  const headerAgreement = tx.ApplicableHeaderTradeAgreement ?? {};
  const settlement = tx.ApplicableHeaderTradeSettlement ?? {};

  const buyerReference = textVal(headerAgreement.BuyerReference);
  const poReferenceRaw = textVal(headerAgreement.BuyerOrderReferencedDocument?.IssuerAssignedID);
  const currency = (textVal(settlement.InvoiceCurrencyCode) ?? 'EUR').toUpperCase();

  // Pass 2: BT-25 preceding invoice reference
  const refDocs = asArray(settlement.InvoiceReferencedDocument);
  const precedingInvoiceNumber = textVal(refDocs[0]?.IssuerAssignedID);

  // Pass 2: BG-20 allowances & BG-21 charges
  let docAllowancesMinor = 0n;
  let docChargesMinor = 0n;
  for (const ac of asArray(settlement.SpecifiedTradeAllowanceCharge)) {
    const amt = decimalToScaledBigInt(textVal(ac.ActualAmount) ?? '0', 2);
    const isCharge = String(textVal(ac.ChargeIndicator?.Indicator)).toLowerCase() === 'true';
    if (isCharge) docChargesMinor += amt;
    else docAllowancesMinor += amt;
  }

  // Seller VAT ID (BT-31, schemeID="VA") & Seller Tax Number (BT-32, schemeID="FC") + Buyer VAT ID (BT-48)
  const taxRegs = asArray(headerAgreement.SellerTradeParty?.SpecifiedTaxRegistration);
  const vatReg =
    taxRegs.find((r) => String(r?.ID?.['@_schemeID'] ?? '').toUpperCase() === 'VA') ??
    taxRegs.find((r) => !String(r?.ID?.['@_schemeID'] ?? '').trim());
  const sellerVatId = textVal(vatReg?.ID);
  const fcReg = taxRegs.find((r) => String(r?.ID?.['@_schemeID'] ?? '').toUpperCase() === 'FC');
  const sellerTaxNumber = textVal(fcReg?.ID);

  const buyerTaxRegs = asArray(headerAgreement.BuyerTradeParty?.SpecifiedTaxRegistration);
  const buyerVatReg =
    buyerTaxRegs.find((r) => String(r?.ID?.['@_schemeID'] ?? '').toUpperCase() === 'VA') ??
    buyerTaxRegs.find((r) => !String(r?.ID?.['@_schemeID'] ?? '').trim());
  const buyerVatId = textVal(buyerVatReg?.ID);

  // Seller & Buyer postal country (EN 16931 BR-08..BR-11)
  const sellerPostalCountry =
    textVal(headerAgreement.SellerTradeParty?.PostalTradeAddress?.CountryID)?.toUpperCase() ?? null;
  const buyerPostalCountry =
    textVal(headerAgreement.BuyerTradeParty?.PostalTradeAddress?.CountryID)?.toUpperCase() ?? null;

  // Seller IBAN -> SHA-256 hash & BT-81 payment means code
  const paymentMeans = asArray(settlement.SpecifiedTradeSettlementPaymentMeans);
  const paymentMeansCode =
    paymentMeans.map((pm) => textVal(pm?.TypeCode)).find((v): v is string => Boolean(v)) ?? null;
  const rawIban = paymentMeans
    .map((pm) => textVal(pm?.PayeePartyCreditorFinancialAccount?.IBANID))
    .find((v): v is string => Boolean(v));
  const sellerIbanHash = rawIban ? sha256Iban(rawIban) : null;

  // Monetary summation (prefer TaxTotalAmount matching invoice currency; capture BT-112..BT-115)
  const summation = settlement.SpecifiedTradeSettlementHeaderMonetarySummation ?? {};
  const totalNetMinor = decimalToScaledBigInt(textVal(summation.TaxBasisTotalAmount) ?? '0', 2);
  const taxAmounts = asArray(summation.TaxTotalAmount);
  const docTaxAmount =
    taxAmounts.find((t) => String(t?.['@_currencyID'] ?? '').toUpperCase() === currency) ??
    taxAmounts[0];
  const totalVatMinor = decimalToScaledBigInt(textVal(docTaxAmount) ?? '0', 2);
  const totalGrossMinor = decimalToScaledBigInt(textVal(summation.GrandTotalAmount) ?? '0', 2);
  const prepaidMinor = decimalToScaledBigInt(textVal(summation.TotalPrepaidAmount) ?? '0', 2);
  const roundingMinor = decimalToScaledBigInt(textVal(summation.RoundingAmount) ?? '0', 2);
  const rawDuePayableStr = textVal(summation.DuePayableAmount);
  const duePayableMinor =
    rawDuePayableStr !== null
      ? decimalToScaledBigInt(rawDuePayableStr, 2)
      : null;

  // BG-23 VAT breakdown
  const vatBreakdown: CanonicalVatBreakdown[] = asArray(settlement.ApplicableTradeTax)
    .map((tax) => {
      const categoryCode = textVal(tax?.CategoryCode)?.toUpperCase() ?? '';
      if (!categoryCode) return null;
      return {
        categoryCode,
        ratePercent: textVal(tax?.RateApplicablePercent),
        taxableAmountMinor: decimalToScaledBigInt(textVal(tax?.BasisAmount) ?? '0', 2),
        taxAmountMinor: decimalToScaledBigInt(textVal(tax?.CalculatedAmount) ?? '0', 2),
        exemptionReason: textVal(tax?.ExemptionReason),
        exemptionReasonCode: textVal(tax?.ExemptionReasonCode),
      };
    })
    .filter((v): v is CanonicalVatBreakdown => v !== null);

  // BT-20 Payment terms & XRechnung BR-DE-18 Skonto
  const paymentTermDescriptions = asArray(settlement.SpecifiedTradePaymentTerms)
    .flatMap((pt) => asArray(pt?.Description))
    .map((d) => textVal(d))
    .filter((v): v is string => Boolean(v));
  const paymentTermsText =
    paymentTermDescriptions.length > 0 ? paymentTermDescriptions.join('\n') : null;
  const skontoTerms = parseBrDe18SkontoTerms(paymentTermsText, duePayableMinor ?? totalGrossMinor);

  // Lines
  const rawItems = asArray(tx.IncludedSupplyChainTradeLineItem);
  if (rawItems.length > MAX_INVOICE_LINE_ITEMS) {
    throw new Error(`INVOICE_LINE_LIMIT_EXCEEDED:max=${MAX_INVOICE_LINE_ITEMS}`);
  }
  const lines: CanonicalInvoiceLine[] = rawItems.map((item, idx) => {
    const invoiceLineId = textVal(item.AssociatedDocumentLineDocument?.LineID) ?? String(idx + 1);

    // Pass 1 Defect #4 Fix: strictly read BT-132; NEVER fall back to seller line ID (BT-126)
    const poLineRaw = textVal(item.SpecifiedLineTradeAgreement?.BuyerOrderReferencedDocument?.LineID);
    const poLineRef = parsePositiveInt32(poLineRaw);

    const qtyNode = item.SpecifiedLineTradeDelivery?.BilledQuantity;
    const uomCode =
      typeof qtyNode === 'object' && qtyNode !== null && '@_unitCode' in qtyNode
        ? String(qtyNode['@_unitCode'])
        : null;
    const qtyInvoicedMicro = decimalToScaledBigInt(textVal(qtyNode) ?? '0', 6);
    const netPriceNode = item.SpecifiedLineTradeAgreement?.NetPriceProductTradePrice;
    const rawUnitPriceMicro = decimalToScaledBigInt(textVal(netPriceNode?.ChargeAmount) ?? '0', 6);
    const unitPriceMicro = scaleBigIntByBaseQty(
      rawUnitPriceMicro,
      textVal(netPriceNode?.BasisQuantity)
    );
    const unitPriceMinor = roundMicroPriceToMinor(unitPriceMicro);
    let lineAllowancesMinor = 0n;
    let lineChargesMinor = 0n;
    for (const ac of asArray(item.SpecifiedLineTradeSettlement?.SpecifiedTradeAllowanceCharge)) {
      const amt = decimalToScaledBigInt(textVal(ac?.ActualAmount) ?? '0', 2);
      const isCharge = String(textVal(ac?.ChargeIndicator?.Indicator)).toLowerCase() === 'true';
      if (isCharge) lineChargesMinor += amt;
      else lineAllowancesMinor += amt;
    }
    const lineNetMinor = decimalToScaledBigInt(
      textVal(item.SpecifiedLineTradeSettlement?.SpecifiedTradeSettlementLineMonetarySummation?.LineTotalAmount) ??
        '0',
      2
    );
    const sku = textVal(item.SpecifiedTradeProduct?.SellerAssignedID);
    const description = sanitizeProse(textVal(item.SpecifiedTradeProduct?.Name));

    return {
      invoiceLineId,
      poLineRef,
      sku,
      description,
      uomCode,
      qtyInvoicedMicro,
      unitPriceMinor,
      unitPriceMicro,
      lineAllowancesMinor,
      lineChargesMinor,
      lineNetMinor,
    };
  });

  const lowerProfile = (profileUrn ?? '').toLowerCase();
  const sourceFormat: En16931SourceFormat = fromPdf
    ? lowerProfile.includes('factur-x')
      ? 'facturx_cii'
      : 'zugferd_cii'
    : 'xrechnung_cii';

  return {
    sourceFormat,
    profileUrn,
    invoiceNumber,
    invoiceTypeCode,
    precedingInvoiceNumber,
    issueDate,
    currency,
    buyerReference,
    poReferenceRaw,
    sellerVatId,
    sellerTaxNumber,
    buyerVatId,
    sellerIbanHash,
    paymentMeansCode,
    paymentTermsText,
    sellerPostalCountry,
    buyerPostalCountry,
    docAllowancesMinor,
    docChargesMinor,
    totalNetMinor,
    totalVatMinor,
    totalGrossMinor,
    prepaidMinor,
    roundingMinor,
    duePayableMinor,
    vatBreakdown,
    skontoTerms,
    rawXmlSha256,
    embeddedXmlSha256,
    lines,
  };
}

export async function parseEn16931Document(
  bytes: Uint8Array,
  mimeType: string
): Promise<CanonicalInvoice> {
  const rawXmlSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const isPdf =
    mimeType.toLowerCase().includes('pdf') ||
    (bytes.length >= 4 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46);

  let xmlText: string;
  if (isPdf) {
    const extracted = await extractXmlFromPdfA3Bounded(bytes);
    if (!extracted) {
      throw new Error('PDF_MISSING_EMBEDDED_EN16931_XML');
    }
    xmlText = extracted;
  } else {
    if (bytes.byteLength > MAX_UNCOMPRESSED_XML_BYTES) {
      throw new Error(`XML_SIZE_LIMIT_EXCEEDED:max=${MAX_UNCOMPRESSED_XML_BYTES}`);
    }
    xmlText = Buffer.from(bytes).toString('utf8');
  }

  if (Buffer.byteLength(xmlText, 'utf8') > MAX_UNCOMPRESSED_XML_BYTES) {
    throw new Error(`XML_SIZE_LIMIT_EXCEEDED:max=${MAX_UNCOMPRESSED_XML_BYTES}`);
  }

  // Defense-in-depth alongside fast-xml-parser processEntities: false
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('XML_ENTITY_DECLARATION_BLOCKED');
  }

  const embeddedXmlSha256 = crypto.createHash('sha256').update(xmlText, 'utf8').digest('hex');

  const parsed = xmlParser.parse(xmlText) as Record<string, any>;
  if (parsed.Invoice) return parseUbl21(parsed.Invoice, false, rawXmlSha256, embeddedXmlSha256);
  if (parsed.CreditNote) return parseUbl21(parsed.CreditNote, true, rawXmlSha256, embeddedXmlSha256);
  if (parsed.CrossIndustryInvoice) return parseCii(parsed.CrossIndustryInvoice, isPdf, rawXmlSha256, embeddedXmlSha256);

  throw new Error('UNSUPPORTED_EN16931_ROOT_ELEMENT');
}
