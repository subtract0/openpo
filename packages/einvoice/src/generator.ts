/**
 * Browser- & Node-safe deterministic EN 16931 CII XRechnung 3.0 XML generator.
 * Zero external dependencies, zero Node built-ins, zero IEEE-754 floating-point math.
 * Supports standard invoices (380), prepayments (BT-113 / BT-115), referenced credit notes (381 / BT-25),
 * optional PO binding (BT-13 / BT-132), and structured field-level EN 16931 diagnostics.
 */

export interface XRechnungPoFlipLineInput {
  poLineNumber?: number; // BT-132 (optional for non-PO invoices)
  sku?: string | null;
  description: string;
  uomCode?: string; // UN/ECE Rec 20 (default C62)
  qtyMicro: string | bigint; // 1_000_000 = 1 unit
  unitPriceMinor: string | bigint; // 100 = 1.00 currency unit
  vatRateBps?: number; // 1900 = 19.00%
}

export interface XRechnungPostalAddress {
  street?: string;
  city?: string;
  postalCode?: string;
  countryCode?: string; // ISO 3166-1 alpha-2, e.g. DE
}

export type OutgoingDocumentType = '380' | '381' | '384';

export type OutgoingTaxRegime = 'standard' | 'kleinunternehmer' | 'reverse_charge' | 'intra_community';

export const DEFAULT_KLEINUNTERNEHMER_REASON =
  'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.';

export const DEFAULT_REVERSE_CHARGE_REASON =
  'Steuerschuldnerschaft des Leistungsempfängers gemäß § 13b UStG (Reverse Charge).';

export const DEFAULT_INTRA_COMMUNITY_REASON =
  'Steuerfreie innergemeinschaftliche Lieferung gemäß § 4 Nr. 1b i. V. m. § 6a UStG (EU B2B).';

export interface XRechnungPoFlipInput {
  invoiceNumber: string; // BT-1
  documentType?: OutgoingDocumentType; // 380 = Invoice, 381 = Credit Note, 384 = Corrected Invoice (Rechnungskorrektur)
  taxRegime?: OutgoingTaxRegime; // standard (S/Z), kleinunternehmer (§ 19 UStG, Category E), reverse_charge (§ 13b UStG, Category AE)
  vatExemptionReason?: string; // Optional custom BT-120 exemption reason for kleinunternehmer / reverse_charge
  prepaidMinor?: string | bigint; // BT-113, in minor units of the invoice currency
  creditNoteFor?: string; // Shorthand: issue a type 381 credit note referencing this original invoice (BT-25)
  precedingInvoiceNumber?: string; // BT-25 preceding invoice reference (required for 381 & 384)
  issueDateIso?: string; // YYYY-MM-DD (defaults to today UTC)
  dueDateIso?: string; // YYYY-MM-DD (defaults to issueDate + paymentTermsDays)
  deliveryDateIso?: string; // YYYY-MM-DD (defaults to issueDate)
  paymentTermsDays?: number; // Default 30 (ensures BR-CO-25)
  skontoDays?: number; // Optional early-payment discount window in days (XRechnung BR-DE-18)
  skontoPercent?: number; // Optional early-payment discount % (e.g. 2 or 2.5, XRechnung BR-DE-18)
  poNumber?: string; // BT-13 (optional when buyerReference is provided)
  buyerName: string;
  buyerVatId?: string; // BT-48 buyer VAT ID (required for reverse_charge / BR-AE-02)
  buyerReference?: string; // BT-10 (Leitweg-ID, cost center, or PO fallback)
  buyerEmail?: string; // BT-49 electronic address
  buyerAddress?: XRechnungPostalAddress; // BG-8 (BR-10 / BR-11)
  sellerName: string;
  sellerVatId?: string; // BT-31 seller VAT ID (schemeID="VA", required when VAT > 0% or reverse_charge)
  sellerTaxNumber?: string; // BT-32 seller tax registration / Steuernummer (schemeID="FC", valid alternative for Kleinunternehmer per BR-DE-16)
  sellerIban: string;
  sellerEmail?: string; // BT-34 electronic address & BR-DE-2 contact email
  sellerContactName?: string; // BR-DE-2 contact name
  sellerContactPhone?: string; // BR-DE-2 contact phone
  sellerAddress?: XRechnungPostalAddress; // BG-5 (BR-08 / BR-09 / BR-DE-3 / BR-DE-4)
  currency: string;
  lines: XRechnungPoFlipLineInput[];
}

export interface XRechnungFieldIssue {
  field: string;
  code: string;
  btCode: string;
  rule: string;
  message: string;
  messageDe: string;
}

export interface XRechnungValidationResult {
  ok: boolean;
  issues: XRechnungFieldIssue[];
}

export class XRechnungValidationError extends Error {
  readonly issues: XRechnungFieldIssue[];

  constructor(code: string, issues: XRechnungFieldIssue[]) {
    super(code);
    this.name = 'XRechnungValidationError';
    this.issues = issues;
  }
}

export interface XRechnungPoFlipResult {
  xml: string;
  filename: string;
  invoiceTypeCode: OutgoingDocumentType;
  taxRegime: OutgoingTaxRegime;
  totals: {
    netMinor: bigint;
    vatMinor: bigint;
    grossMinor: bigint;
    prepaidMinor: bigint;
    duePayableMinor: bigint;
    netFormatted: string;
    vatFormatted: string;
    grossFormatted: string;
    prepaidFormatted: string;
    duePayableFormatted: string;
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

/**
 * Computes exact BigInt early-payment discount (Skonto) figures from a payable minor amount.
 */
export function computeSkontoAmounts(
  duePayableMinor: bigint,
  skontoPercent: number
): { discountMinor: bigint; payableWithSkontoMinor: bigint } {
  const bps = BigInt(Math.round(skontoPercent * 100));
  if (duePayableMinor <= 0n || bps <= 0n) {
    return { discountMinor: 0n, payableWithSkontoMinor: duePayableMinor };
  }
  const discountMinor = (duePayableMinor * bps + 5_000n) / 10_000n;
  return {
    discountMinor,
    payableWithSkontoMinor: duePayableMinor - discountMinor,
  };
}

/** Formats an XRechnung 3.0 BR-DE-18 compliant Skonto directive line. */
export function formatSkontoBrDe18(skontoDays: number, skontoPercent: number): string {
  const days = Math.trunc(skontoDays);
  const pct = (Math.round(skontoPercent * 100) / 100).toFixed(2);
  return `#SKONTO#TAGE=${days}#PROZENT=${pct}#`;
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

export function isValidIsoCalendarDate(isoDate: string): boolean {
  const cleaned = isoDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toCiiDate102(isoDate: string): string {
  const cleaned = isoDate.trim();
  if (!isValidIsoCalendarDate(cleaned)) {
    throw new Error(`INVALID_ISSUE_DATE_ISO:${isoDate}`);
  }
  return cleaned.replace(/-/g, '');
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function parseStrictBigIntString(raw: string | bigint | undefined): bigint | null {
  if (typeof raw === 'bigint') return raw;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  return BigInt(trimmed);
}

function validatePostalAddress(
  addr: XRechnungPostalAddress | undefined,
  prefix: 'sellerAddress' | 'buyerAddress',
  party: 'SELLER' | 'BUYER',
  issues: XRechnungFieldIssue[]
): void {
  const isSeller = party === 'SELLER';
  const rule = isSeller ? 'BR-08 / BR-DE-3' : 'BR-10 / BR-DE-8';
  const partyDe = isSeller ? 'Verkäufer' : 'Käufer';
  const partyEn = isSeller ? 'Seller' : 'Buyer';
  const country = addr?.countryCode?.trim().toUpperCase() ?? '';

  if (!addr?.street?.trim()) {
    issues.push({
      field: `${prefix}.street`,
      code: `MISSING_${party}_POSTAL_ADDRESS`,
      btCode: isSeller ? 'BT-35' : 'BT-50',
      rule,
      message: `${partyEn} street address is required.`,
      messageDe: `Straße des ${partyDe}s fehlt.`,
    });
  }
  if (!addr?.postalCode?.trim()) {
    issues.push({
      field: `${prefix}.postalCode`,
      code: `MISSING_${party}_POSTAL_ADDRESS`,
      btCode: isSeller ? 'BT-38' : 'BT-53',
      rule,
      message: `${partyEn} postal code is required.`,
      messageDe: `Postleitzahl des ${partyDe}s fehlt.`,
    });
  }
  if (!addr?.city?.trim()) {
    issues.push({
      field: `${prefix}.city`,
      code: `MISSING_${party}_POSTAL_ADDRESS`,
      btCode: isSeller ? 'BT-37' : 'BT-52',
      rule,
      message: `${partyEn} city is required.`,
      messageDe: `Ort des ${partyDe}s fehlt.`,
    });
  }
  if (!/^[A-Z]{2}$/.test(country)) {
    issues.push({
      field: `${prefix}.countryCode`,
      code: `MISSING_${party}_POSTAL_ADDRESS`,
      btCode: isSeller ? 'BT-40' : 'BT-55',
      rule: isSeller ? 'BR-09' : 'BR-11',
      message: `${partyEn} country code must be a 2-letter ISO code (e.g. DE).`,
      messageDe: `Ländercode des ${partyDe}s muss zweistellig sein (z. B. DE).`,
    });
  }
}

/**
 * Validates all required EN 16931 / XRechnung 3.0 input fields before XML generation
 * and maps every defect back to its exact input field path and business term.
 */
export function validateXRechnungInput(input: XRechnungPoFlipInput): XRechnungValidationResult {
  const issues: XRechnungFieldIssue[] = [];
  const invoiceNumber = input.invoiceNumber?.trim() ?? '';
  const poNumber = input.poNumber?.trim() ?? '';
  const buyerReference = input.buyerReference?.trim() ?? '';
  const currency = input.currency?.trim().toUpperCase() ?? '';
  const sellerIban = normalizeIbanCompact(input.sellerIban ?? '');
  const sellerVatId = (input.sellerVatId ?? '').replace(/\s+/g, '').toUpperCase();
  const sellerTaxNumber = (input.sellerTaxNumber ?? '').trim();
  const buyerVatId = (input.buyerVatId ?? '').replace(/\s+/g, '').toUpperCase();
  const taxRegime: OutgoingTaxRegime = input.taxRegime ?? 'standard';

  if (!['standard', 'kleinunternehmer', 'reverse_charge', 'intra_community'].includes(taxRegime)) {
    issues.push({
      field: 'taxRegime',
      code: 'UNSUPPORTED_TAX_REGIME',
      btCode: 'BT-118',
      rule: 'EN16931-VAT-CATEGORY',
      message:
        'Tax regime must be "standard", "kleinunternehmer" (§ 19 UStG), "reverse_charge" (§ 13b UStG), or "intra_community" (§ 4 Nr. 1b UStG).',
      messageDe:
        'Steuerregelung muss „standard“, „kleinunternehmer“ (§ 19 UStG), „reverse_charge“ (§ 13b UStG) oder „intra_community“ (§ 4 Nr. 1b UStG) sein.',
    });
  }

  if (!invoiceNumber) {
    issues.push({
      field: 'invoiceNumber',
      code: 'MISSING_INVOICE_NUMBER',
      btCode: 'BT-1',
      rule: 'BR-02',
      message: 'Invoice number (BT-1) is required.',
      messageDe: 'Rechnungsnummer (BT-1) fehlt.',
    });
  }

  if (!buyerReference && !poNumber) {
    issues.push({
      field: 'buyerReference',
      code: 'MISSING_BUYER_REFERENCE',
      btCode: 'BT-10',
      rule: 'BR-DE-15',
      message: 'Provide a buyer reference / Leitweg-ID (BT-10) or a purchase order number (BT-13).',
      messageDe: 'Käuferreferenz / Leitweg-ID (BT-10) oder Bestellnummer (BT-13) angeben.',
    });
  }

  if (!/^[A-Z]{3}$/.test(currency)) {
    issues.push({
      field: 'currency',
      code: 'INVALID_CURRENCY',
      btCode: 'BT-5',
      rule: 'BR-05',
      message: 'Currency must be a 3-letter ISO 4217 code (e.g. EUR).',
      messageDe: 'Währung muss ein dreistelliger ISO-Code sein (z. B. EUR).',
    });
  }

  if (input.issueDateIso !== undefined && !isValidIsoCalendarDate(input.issueDateIso)) {
    issues.push({
      field: 'issueDateIso',
      code: 'INVALID_ISSUE_DATE_ISO',
      btCode: 'BT-2',
      rule: 'BR-03',
      message: `Issue date "${input.issueDateIso}" is not a valid YYYY-MM-DD calendar date.`,
      messageDe: `Rechnungsdatum „${input.issueDateIso}“ ist kein gültiges Datum (JJJJ-MM-TT).`,
    });
  }
  if (input.dueDateIso !== undefined && !isValidIsoCalendarDate(input.dueDateIso)) {
    issues.push({
      field: 'dueDateIso',
      code: 'INVALID_DUE_DATE_ISO',
      btCode: 'BT-9',
      rule: 'BR-CO-25',
      message: `Due date "${input.dueDateIso}" is not a valid YYYY-MM-DD calendar date.`,
      messageDe: `Fälligkeitsdatum „${input.dueDateIso}“ ist kein gültiges Datum (JJJJ-MM-TT).`,
    });
  }
  if (input.deliveryDateIso !== undefined && !isValidIsoCalendarDate(input.deliveryDateIso)) {
    issues.push({
      field: 'deliveryDateIso',
      code: 'INVALID_DELIVERY_DATE_ISO',
      btCode: 'BT-72',
      rule: 'EN16931-DATE',
      message: `Delivery date "${input.deliveryDateIso}" is not a valid YYYY-MM-DD calendar date.`,
      messageDe: `Leistungsdatum „${input.deliveryDateIso}“ ist kein gültiges Datum (JJJJ-MM-TT).`,
    });
  }

  if (!input.sellerName?.trim()) {
    issues.push({
      field: 'sellerName',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-27',
      rule: 'BR-06',
      message: 'Seller legal name (BT-27) is required.',
      messageDe: 'Name des Verkäufers (BT-27) fehlt.',
    });
  }
  if (!input.buyerName?.trim()) {
    issues.push({
      field: 'buyerName',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-44',
      rule: 'BR-07',
      message: 'Buyer legal name (BT-44) is required.',
      messageDe: 'Name des Käufers (BT-44) fehlt.',
    });
  }
  if (!input.sellerContactName?.trim()) {
    issues.push({
      field: 'sellerContactName',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-41',
      rule: 'BR-DE-2',
      message: 'Seller contact person or department (BT-41) is required by XRechnung BR-DE-2.',
      messageDe: 'Ansprechpartner des Verkäufers (BT-41) ist nach XRechnung BR-DE-2 Pflicht.',
    });
  }
  if (!input.sellerContactPhone?.trim()) {
    issues.push({
      field: 'sellerContactPhone',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-42',
      rule: 'BR-DE-2',
      message: 'Seller contact phone (BT-42) is required by XRechnung BR-DE-2.',
      messageDe: 'Telefonnummer des Verkäufers (BT-42) ist nach XRechnung BR-DE-2 Pflicht.',
    });
  }
  if (!input.sellerEmail?.trim() || !input.sellerEmail.includes('@')) {
    issues.push({
      field: 'sellerEmail',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-34 / BT-43',
      rule: 'BR-DE-2 / PEPPOL-EN16931-R020',
      message: 'Seller electronic address / email (BT-34) is required.',
      messageDe: 'E-Mail-Adresse des Verkäufers (BT-34) fehlt oder ist ungültig.',
    });
  }
  if (!input.buyerEmail?.trim() || !input.buyerEmail.includes('@')) {
    issues.push({
      field: 'buyerEmail',
      code: 'MISSING_INVOICE_PARTY_OR_CONTACT',
      btCode: 'BT-49',
      rule: 'PEPPOL-EN16931-R010',
      message: 'Buyer electronic address / email (BT-49) is required.',
      messageDe: 'E-Mail-Adresse des Käufers (BT-49) fehlt oder ist ungültig.',
    });
  }

  validatePostalAddress(input.sellerAddress, 'sellerAddress', 'SELLER', issues);
  validatePostalAddress(input.buyerAddress, 'buyerAddress', 'BUYER', issues);

  if (!sellerIban || !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(sellerIban)) {
    issues.push({
      field: 'sellerIban',
      code: 'INVALID_SELLER_IBAN',
      btCode: 'BT-84',
      rule: 'BR-DE-19',
      message: 'Seller IBAN (BT-84) must be a valid IBAN without invalid characters.',
      messageDe: 'IBAN des Verkäufers (BT-84) fehlt oder hat ein ungültiges Format.',
    });
  }

  let totalNetMinor = 0n;
  const vatGroups = new Map<number, bigint>();
  let hasPositiveVat = false;

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    issues.push({
      field: 'lines',
      code: 'PO_FLIP_REQUIRES_AT_LEAST_ONE_LINE',
      btCode: 'BG-25',
      rule: 'BR-16',
      message: 'An invoice must contain at least one line item (BG-25).',
      messageDe: 'Eine Rechnung benötigt mindestens eine Rechnungsposition (BG-25).',
    });
  } else {
    input.lines.forEach((line, idx) => {
      const qtyMicro = parseStrictBigIntString(line.qtyMicro);
      const unitPriceMinor = parseStrictBigIntString(line.unitPriceMinor);
      if (qtyMicro === null || qtyMicro <= 0n) {
        issues.push({
          field: `lines[${idx}].qtyMicro`,
          code: `INVALID_LINE_QTY:line=${idx + 1}`,
          btCode: 'BT-129',
          rule: 'BR-22',
          message: `Line ${idx + 1}: billed quantity must be greater than zero.`,
          messageDe: `Position ${idx + 1}: Menge muss größer als 0 sein.`,
        });
      }
      if (unitPriceMinor === null || unitPriceMinor < 0n) {
        issues.push({
          field: `lines[${idx}].unitPriceMinor`,
          code: `INVALID_LINE_PRICE:line=${idx + 1}`,
          btCode: 'BT-146',
          rule: 'BR-27',
          message: `Line ${idx + 1}: unit net price cannot be negative.`,
          messageDe: `Position ${idx + 1}: Einzelpreis netto darf nicht negativ sein.`,
        });
      }
      if (!line.description?.trim()) {
        issues.push({
          field: `lines[${idx}].description`,
          code: `MISSING_LINE_DESCRIPTION:line=${idx + 1}`,
          btCode: 'BT-153',
          rule: 'BR-25',
          message: `Line ${idx + 1}: item name/description (BT-153) is required.`,
          messageDe: `Position ${idx + 1}: Leistungsbeschreibung (BT-153) fehlt.`,
        });
      }
      const defaultVatBps = taxRegime === 'standard' ? 1900 : 0;
      const vatBps = Math.round(line.vatRateBps ?? defaultVatBps);
      if (!Number.isFinite(vatBps) || vatBps < 0 || vatBps > 10000) {
        issues.push({
          field: `lines[${idx}].vatRateBps`,
          code: `INVALID_VAT_RATE:line=${idx + 1}`,
          btCode: 'BT-152',
          rule: 'BR-S-05',
          message: `Line ${idx + 1}: VAT rate must be between 0% and 100%.`,
          messageDe: `Position ${idx + 1}: Steuersatz muss zwischen 0 % und 100 % liegen.`,
        });
      } else if (taxRegime === 'kleinunternehmer' && vatBps !== 0) {
        issues.push({
          field: `lines[${idx}].vatRateBps`,
          code: `KLEINUNTERNEHMER_REQUIRES_ZERO_VAT:line=${idx + 1}`,
          btCode: 'BT-152',
          rule: 'BR-E-05',
          message: `Line ${idx + 1}: Kleinunternehmer (§ 19 UStG, Category E) requires 0% VAT on every line.`,
          messageDe: `Position ${idx + 1}: Bei Kleinunternehmer (§ 19 UStG, Kategorie E) muss der Steuersatz 0 % betragen.`,
        });
      } else if (taxRegime === 'reverse_charge' && vatBps !== 0) {
        issues.push({
          field: `lines[${idx}].vatRateBps`,
          code: `REVERSE_CHARGE_REQUIRES_ZERO_VAT:line=${idx + 1}`,
          btCode: 'BT-152',
          rule: 'BR-AE-05',
          message: `Line ${idx + 1}: Reverse Charge (§ 13b UStG, Category AE) requires 0% VAT on every line.`,
          messageDe: `Position ${idx + 1}: Bei Reverse Charge (§ 13b UStG, Kategorie AE) muss der Steuersatz 0 % betragen.`,
        });
      } else if (taxRegime === 'intra_community' && vatBps !== 0) {
        issues.push({
          field: `lines[${idx}].vatRateBps`,
          code: `INTRA_COMMUNITY_REQUIRES_ZERO_VAT:line=${idx + 1}`,
          btCode: 'BT-152',
          rule: 'BR-IC-05',
          message: `Line ${idx + 1}: Intra-Community Supply (§ 4 Nr. 1b UStG, Category K) requires 0% VAT on every line.`,
          messageDe: `Position ${idx + 1}: Bei innergemeinschaftlicher Lieferung (§ 4 Nr. 1b UStG, Kategorie K) muss der Steuersatz 0 % betragen.`,
        });
      } else if (vatBps > 0) {
        hasPositiveVat = true;
      }
      if (qtyMicro !== null && qtyMicro > 0n && unitPriceMinor !== null && unitPriceMinor >= 0n) {
        const lineNet = (qtyMicro * unitPriceMinor + 500_000n) / 1_000_000n;
        totalNetMinor += lineNet;
        const clampedBps = Math.max(0, Math.min(10000, vatBps));
        vatGroups.set(clampedBps, (vatGroups.get(clampedBps) ?? 0n) + lineNet);
      }
    });
  }

  if (taxRegime === 'kleinunternehmer') {
    if (!sellerVatId && !sellerTaxNumber) {
      issues.push({
        field: 'sellerTaxNumber',
        code: 'MISSING_SELLER_TAX_IDENTIFIER',
        btCode: 'BT-31 / BT-32',
        rule: 'BR-DE-16',
        message: 'Provide either seller tax number (BT-32, Steuernummer) or VAT ID (BT-31) for Kleinunternehmer (§ 19 UStG).',
        messageDe: 'Für Kleinunternehmer (§ 19 UStG) bitte Steuernummer (BT-32) oder USt-IdNr. (BT-31) angeben.',
      });
    }
  } else if (taxRegime === 'reverse_charge') {
    if (!sellerVatId) {
      issues.push({
        field: 'sellerVatId',
        code: 'MISSING_SELLER_VAT_ID',
        btCode: 'BT-31',
        rule: 'BR-AE-02',
        message: 'Seller VAT ID (BT-31) is required for Reverse Charge (Category AE).',
        messageDe: 'USt-IdNr. des Verkäufers (BT-31) ist bei Reverse Charge (§ 13b UStG) Pflicht.',
      });
    }
    if (!buyerVatId) {
      issues.push({
        field: 'buyerVatId',
        code: 'MISSING_BUYER_VAT_ID',
        btCode: 'BT-48',
        rule: 'BR-AE-02',
        message: 'Buyer VAT ID (BT-48, e.g. ATU12345678 or DE123456789) is required for Reverse Charge (Category AE).',
        messageDe: 'USt-IdNr. des Käufers (BT-48, z. B. ATU12345678 oder DE123456789) ist bei Reverse Charge Pflicht.',
      });
    }
  } else if (taxRegime === 'intra_community') {
    if (!sellerVatId) {
      issues.push({
        field: 'sellerVatId',
        code: 'MISSING_SELLER_VAT_ID',
        btCode: 'BT-31',
        rule: 'BR-IC-02',
        message: 'Seller VAT ID (BT-31) is required for Intra-Community Supply (Category K).',
        messageDe: 'USt-IdNr. des Verkäufers (BT-31) ist bei innergemeinschaftlicher Lieferung (Kategorie K) Pflicht.',
      });
    }
    if (!buyerVatId) {
      issues.push({
        field: 'buyerVatId',
        code: 'MISSING_BUYER_VAT_ID',
        btCode: 'BT-48',
        rule: 'BR-IC-02',
        message: 'Buyer EU VAT ID (BT-48, e.g. NL123456789B01 or FR12345678901) is required for Intra-Community Supply (Category K).',
        messageDe: 'EU-USt-IdNr. des Käufers (BT-48, z. B. NL123456789B01 oder ATU12345678) ist bei innergemeinschaftlicher Lieferung Pflicht.',
      });
    }
    const sellerCountry = input.sellerAddress?.countryCode?.trim().toUpperCase() ?? '';
    const buyerCountry = input.buyerAddress?.countryCode?.trim().toUpperCase() ?? '';
    if (/^[A-Z]{2}$/.test(sellerCountry) && /^[A-Z]{2}$/.test(buyerCountry) && sellerCountry === buyerCountry) {
      issues.push({
        field: 'buyerAddress.countryCode',
        code: 'INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU',
        btCode: 'BT-55 / BT-40',
        rule: 'BR-IC-02 / § 6a UStG',
        message: `Intra-Community Supply (Category K) requires a cross-border EU buyer country different from seller country (${sellerCountry}).`,
        messageDe: `Eine innergemeinschaftliche Lieferung (Kategorie K) erfordert ein anderes EU-Käuferland als das Verkäuferland (${sellerCountry}).`,
      });
    }
  } else if (hasPositiveVat && !sellerVatId) {
    issues.push({
      field: 'sellerVatId',
      code: 'MISSING_SELLER_VAT_ID',
      btCode: 'BT-31',
      rule: 'BR-CO-09 / BR-DE-16',
      message: 'Seller VAT ID (BT-31, e.g. DE298765432) is required when VAT > 0%.',
      messageDe: 'USt-IdNr. des Verkäufers (BT-31, z. B. DE298765432) ist bei Umsatzsteuer > 0 % erforderlich.',
    });
  }

  let totalVatMinor = 0n;
  for (const [bps, basisMinor] of vatGroups.entries()) {
    totalVatMinor += (basisMinor * BigInt(bps) + 5_000n) / 10_000n;
  }
  const totalGrossMinor = totalNetMinor + totalVatMinor;

  const rawPrepaid = input.prepaidMinor ?? 0n;
  const prepaidStr = String(rawPrepaid);
  if (!/^\d+$/.test(prepaidStr)) {
    issues.push({
      field: 'prepaidMinor',
      code: 'INVALID_PREPAID_AMOUNT',
      btCode: 'BT-113',
      rule: 'BR-CO-16',
      message: 'Prepaid amount (BT-113) must be a non-negative integer in minor units (cents).',
      messageDe: 'Anzahlung (BT-113) muss ein nicht-negativer Betrag in Cent sein.',
    });
  } else {
    const prepaidMinor = BigInt(prepaidStr);
    if (prepaidMinor > totalGrossMinor) {
      issues.push({
        field: 'prepaidMinor',
        code: 'UNSUPPORTED_OVERPAYMENT',
        btCode: 'BT-113 / BT-115',
        rule: 'BR-CO-16',
        message: `Prepaid amount (${formatMinorDecimal(prepaidMinor)}) exceeds gross total (${formatMinorDecimal(totalGrossMinor)}).`,
        messageDe: `Anzahlung (${formatMinorDecimal(prepaidMinor)}) übersteigt den Bruttobetrag (${formatMinorDecimal(totalGrossMinor)}).`,
      });
    }
  }

  const resolvedType: OutgoingDocumentType =
    input.documentType ?? (input.creditNoteFor !== undefined ? '381' : '380');
  if (!['380', '381', '384'].includes(resolvedType)) {
    issues.push({
      field: 'documentType',
      code: 'UNSUPPORTED_DOCUMENT_TYPE',
      btCode: 'BT-3',
      rule: 'BR-DE-17',
      message: 'Document type (BT-3) must be 380 (Invoice), 381 (Credit Note), or 384 (Corrected Invoice).',
      messageDe: 'Belegart (BT-3) muss 380 (Rechnung), 381 (Gutschrift) oder 384 (Rechnungskorrektur) sein.',
    });
  }

  const rawPreceding = input.precedingInvoiceNumber ?? input.creditNoteFor;
  const precedingRef = rawPreceding?.trim();
  const requiresPreceding = resolvedType === '381' || resolvedType === '384' || input.creditNoteFor !== undefined;
  if (requiresPreceding && (!precedingRef || precedingRef === invoiceNumber)) {
    issues.push({
      field: input.precedingInvoiceNumber !== undefined ? 'precedingInvoiceNumber' : 'creditNoteFor',
      code: 'INVALID_CREDIT_NOTE_REFERENCE',
      btCode: 'BT-25',
      rule: 'EN16931-BT-25',
      message: `Document type ${resolvedType} requires a different original invoice reference (BT-25).`,
      messageDe: `Belegart ${resolvedType} erfordert eine abweichende Bezugsrechnungsnummer (BT-25).`,
    });
  }
  if (resolvedType === '381' && /^\d+$/.test(prepaidStr) && BigInt(prepaidStr) !== 0n) {
    issues.push({
      field: 'prepaidMinor',
      code: 'UNSUPPORTED_CREDIT_NOTE_PREPAYMENT',
      btCode: 'BT-113',
      rule: 'OPENPO-CREDIT-NOTE',
      message: 'Credit notes (Type 381) cannot combine a non-zero prepayment amount.',
      messageDe: 'Gutschriften (Belegart 381) dürfen keine Anzahlung größer 0 enthalten.',
    });
  }

  const hasSkontoDays = input.skontoDays !== undefined;
  const hasSkontoPercent = input.skontoPercent !== undefined;
  if (hasSkontoDays || hasSkontoPercent) {
    const resolvedPaymentDays = Math.max(0, Math.min(365, Math.round(input.paymentTermsDays ?? 30)));
    if (
      !hasSkontoDays ||
      typeof input.skontoDays !== 'number' ||
      !Number.isInteger(input.skontoDays) ||
      input.skontoDays < 1 ||
      input.skontoDays > 365 ||
      (resolvedPaymentDays > 0 && input.skontoDays > resolvedPaymentDays)
    ) {
      issues.push({
        field: 'skontoDays',
        code: 'INVALID_SKONTO_DAYS',
        btCode: 'BT-20',
        rule: 'BR-DE-18',
        message: `Skonto window (days) must be a whole number between 1 and ${resolvedPaymentDays || 365}.`,
        messageDe: `Skontofrist (Tage) muss eine ganze Zahl zwischen 1 und ${resolvedPaymentDays || 365} sein.`,
      });
    }
    if (
      !hasSkontoPercent ||
      typeof input.skontoPercent !== 'number' ||
      !Number.isFinite(input.skontoPercent) ||
      Math.round(input.skontoPercent * 100) <= 0 ||
      input.skontoPercent > 50
    ) {
      issues.push({
        field: 'skontoPercent',
        code: 'INVALID_SKONTO_PERCENT',
        btCode: 'BT-20',
        rule: 'BR-DE-18',
        message: 'Skonto percentage must be greater than 0 and at most 50.00%.',
        messageDe: 'Skontosatz (%) muss größer als 0 und höchstens 50,00 % sein.',
      });
    }
  }

  return { ok: issues.length === 0, issues };
}

function buildPostalAddressXml(addr: XRechnungPostalAddress | undefined, party: string): string {
  const country = addr?.countryCode?.trim().toUpperCase() ?? '';
  if (!addr?.postalCode?.trim() || !addr.street?.trim() || !addr.city?.trim() || !/^[A-Z]{2}$/.test(country)) {
    throw new Error(`MISSING_${party}_POSTAL_ADDRESS`);
  }
  const postal = escapeXml(addr.postalCode.trim());
  const street = escapeXml(addr.street.trim());
  const city = escapeXml(addr.city.trim());
  return `<ram:PostalTradeAddress>
          <ram:PostcodeCode>${postal}</ram:PostcodeCode>
          <ram:LineOne>${street}</ram:LineOne>
          <ram:CityName>${city}</ram:CityName>
          <ram:CountryID>${country}</ram:CountryID>
        </ram:PostalTradeAddress>`;
}

/**
 * Generates an EN 16931 CII XRechnung 3.0 XML with exact BigInt arithmetic.
 * Includes mandatory EN 16931 / XRechnung 3.0 header blocks (BT-23 business process, BG-5/BG-8
 * seller & buyer postal addresses for BR-08..BR-11, BR-DE-2 seller contact, BT-34/BT-49
 * electronic addresses, BR-CO-25 payment due date, BT-113/BT-115 prepaid settlement, and
 * Type 381 credit notes with BT-25 original invoice references).
 */
export function buildXRechnungCiiXml(input: XRechnungPoFlipInput): XRechnungPoFlipResult {
  const validation = validateXRechnungInput(input);
  if (!validation.ok) {
    throw new XRechnungValidationError(validation.issues[0].code, validation.issues);
  }

  const invoiceNumber = input.invoiceNumber.trim();
  const poNumber = input.poNumber?.trim() ?? '';
  const taxRegime: OutgoingTaxRegime = input.taxRegime ?? 'standard';
  const sellerVatId = (input.sellerVatId ?? '').replace(/\s+/g, '').toUpperCase();
  const sellerTaxNumber = (input.sellerTaxNumber ?? '').trim();
  const buyerVatId = (input.buyerVatId ?? '').replace(/\s+/g, '').toUpperCase();
  const sellerIban = normalizeIbanCompact(input.sellerIban);
  const exemptionReason =
    taxRegime === 'kleinunternehmer'
      ? input.vatExemptionReason?.trim() || DEFAULT_KLEINUNTERNEHMER_REASON
      : taxRegime === 'reverse_charge'
        ? input.vatExemptionReason?.trim() || DEFAULT_REVERSE_CHARGE_REASON
        : taxRegime === 'intra_community'
          ? input.vatExemptionReason?.trim() || DEFAULT_INTRA_COMMUNITY_REASON
          : '';
  const exemptionReasonCode =
    taxRegime === 'reverse_charge'
      ? 'VATEX-EU-AE'
      : taxRegime === 'intra_community'
        ? 'VATEX-EU-IC'
        : '';
  const currency = input.currency.trim().toUpperCase() || 'EUR';
  const issueDateIso = input.issueDateIso ?? new Date().toISOString().slice(0, 10);
  const issueDate102 = toCiiDate102(issueDateIso);
  const paymentTermsDays = Math.max(0, Math.min(365, Math.round(input.paymentTermsDays ?? 30)));
  const dueDateIso = input.dueDateIso ?? addDaysIso(issueDateIso, paymentTermsDays);
  const dueDate102 = toCiiDate102(dueDateIso);
  const deliveryDateIso = input.deliveryDateIso ?? issueDateIso;
  const deliveryDate102 = toCiiDate102(deliveryDateIso);
  const buyerRef = (input.buyerReference?.trim() || poNumber).slice(0, 120);
  const sellerEmail = input.sellerEmail!.trim();
  const buyerEmail = input.buyerEmail!.trim();
  const sellerContactName = input.sellerContactName!.trim();
  const sellerContactPhone = input.sellerContactPhone!.trim();

  let totalNetMinor = 0n;
  const vatGroups = new Map<number, bigint>();

  const lineXmlBlocks = input.lines.map((line, idx) => {
    const qtyMicro = typeof line.qtyMicro === 'bigint' ? line.qtyMicro : BigInt(line.qtyMicro);
    const unitPriceMinor =
      typeof line.unitPriceMinor === 'bigint' ? line.unitPriceMinor : BigInt(line.unitPriceMinor);

    const lineNetMinor = (qtyMicro * unitPriceMinor + 500_000n) / 1_000_000n;
    const defaultVatBps = taxRegime === 'standard' ? 1900 : 0;
    const vatRateBps = Math.max(0, Math.min(10000, Math.round(line.vatRateBps ?? defaultVatBps)));
    const vatCategory =
      taxRegime === 'kleinunternehmer'
        ? 'E'
        : taxRegime === 'reverse_charge'
          ? 'AE'
          : taxRegime === 'intra_community'
            ? 'K'
            : vatRateBps === 0
              ? 'Z'
              : 'S';

    totalNetMinor += lineNetMinor;
    vatGroups.set(vatRateBps, (vatGroups.get(vatRateBps) ?? 0n) + lineNetMinor);

    const uomCode = escapeXml((line.uomCode?.trim() || 'C62').toUpperCase());
    const skuTag = line.sku?.trim()
      ? `\n        <ram:SellerAssignedID>${escapeXml(line.sku.trim())}</ram:SellerAssignedID>`
      : '';
    const linePoRefXml =
      typeof line.poLineNumber === 'number' && Number.isSafeInteger(line.poLineNumber) && line.poLineNumber >= 1
        ? `\n        <ram:BuyerOrderReferencedDocument><ram:LineID>${line.poLineNumber}</ram:LineID></ram:BuyerOrderReferencedDocument>`
        : '';

    return `    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>${idx + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>${skuTag}
        <ram:Name>${escapeXml(line.description.trim().slice(0, 240) || `Line ${idx + 1}`)}</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>${linePoRefXml}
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
      const cat =
        taxRegime === 'kleinunternehmer'
          ? 'E'
          : taxRegime === 'reverse_charge'
            ? 'AE'
            : taxRegime === 'intra_community'
              ? 'K'
              : bps === 0
                ? 'Z'
                : 'S';
      // Exact UN/CEFACT CII D16B TradeTaxType xsd:sequence:
      // CalculatedAmount -> TypeCode -> ExemptionReason -> BasisAmount -> CategoryCode -> ExemptionReasonCode -> RateApplicablePercent
      const exemptionReasonXml = exemptionReason
        ? `\n        <ram:ExemptionReason>${escapeXml(exemptionReason)}</ram:ExemptionReason>`
        : '';
      const exemptionCodeXml = exemptionReasonCode
        ? `\n        <ram:ExemptionReasonCode>${escapeXml(exemptionReasonCode)}</ram:ExemptionReasonCode>`
        : '';
      return `      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${formatMinorDecimal(taxMinor)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>${exemptionReasonXml}
        <ram:BasisAmount>${formatMinorDecimal(basisMinor)}</ram:BasisAmount>
        <ram:CategoryCode>${cat}</ram:CategoryCode>${exemptionCodeXml}
        <ram:RateApplicablePercent>${formatVatPercent(bps)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>`;
    })
    .join('\n');

  const totalGrossMinor = totalNetMinor + totalVatMinor;
  const prepaidMinor = BigInt(input.prepaidMinor ?? 0n);
  const duePayableMinor = totalGrossMinor - prepaidMinor;
  const precedingReference = (input.precedingInvoiceNumber ?? input.creditNoteFor)?.trim();
  const invoiceTypeCode: OutgoingDocumentType =
    input.documentType ?? (input.creditNoteFor !== undefined ? '381' : '380');
  const referenceXml = precedingReference
    ? `\n      <ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${escapeXml(precedingReference)}</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>`
    : '';
  const headerPoXml = poNumber
    ? `\n      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${escapeXml(poNumber)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>`
    : '';

  const netFormatted = formatMinorDecimal(totalNetMinor);
  const vatFormatted = formatMinorDecimal(totalVatMinor);
  const grossFormatted = formatMinorDecimal(totalGrossMinor);
  const prepaidFormatted = formatMinorDecimal(prepaidMinor);
  const duePayableFormatted = formatMinorDecimal(duePayableMinor);

  const sellerTaxRegistrationsXml = [
    sellerTaxNumber
      ? `\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${escapeXml(sellerTaxNumber)}</ram:ID></ram:SpecifiedTaxRegistration>`
      : '',
    sellerVatId
      ? `\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${escapeXml(sellerVatId)}</ram:ID></ram:SpecifiedTaxRegistration>`
      : '',
  ].join('');
  const buyerVatRegistrationXml = buyerVatId
    ? `\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${escapeXml(buyerVatId)}</ram:ID></ram:SpecifiedTaxRegistration>`
    : '';

  const paymentTermsDescription =
    input.skontoDays !== undefined && input.skontoPercent !== undefined
      ? `${formatSkontoBrDe18(input.skontoDays, input.skontoPercent)}\nNet ${paymentTermsDays} days`
      : `Net ${paymentTermsDays} days`;

  const sellerAddressXml = buildPostalAddressXml(input.sellerAddress, 'SELLER');
  const buyerAddressXml = buildPostalAddressXml(input.buyerAddress, 'BUYER');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter>
      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>
    </ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${escapeXml(invoiceNumber)}</ram:ID>
    <ram:TypeCode>${invoiceTypeCode}</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">${issueDate102}</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lineXmlBlocks.join('\n')}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>${escapeXml(buyerRef)}</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>${escapeXml(input.sellerName.trim() || 'Supplier')}</ram:Name>
        <ram:DefinedTradeContact>
          <ram:PersonName>${escapeXml(sellerContactName)}</ram:PersonName>
          <ram:TelephoneUniversalCommunication><ram:CompleteNumber>${escapeXml(sellerContactPhone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication><ram:URIID>${escapeXml(sellerEmail)}</ram:URIID></ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        ${sellerAddressXml}
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${escapeXml(sellerEmail)}</ram:URIID></ram:URIUniversalCommunication>${sellerTaxRegistrationsXml}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>${escapeXml(input.buyerName.trim() || 'Buyer')}</ram:Name>
        ${buyerAddressXml}
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">${escapeXml(buyerEmail)}</ram:URIID></ram:URIUniversalCommunication>${buyerVatRegistrationXml}
      </ram:BuyerTradeParty>${headerPoXml}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent>
        <ram:OccurrenceDateTime><udt:DateTimeString format="102">${deliveryDate102}</udt:DateTimeString></ram:OccurrenceDateTime>
      </ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${escapeXml(currency)}</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${escapeXml(sellerIban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
${taxSummaryXml}
      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>${escapeXml(paymentTermsDescription)}</ram:Description>
        <ram:DueDateDateTime><udt:DateTimeString format="102">${dueDate102}</udt:DateTimeString></ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${netFormatted}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${netFormatted}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${escapeXml(currency)}">${vatFormatted}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${grossFormatted}</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>${prepaidFormatted}</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>${duePayableFormatted}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>${referenceXml}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const safeFileSlug = invoiceNumber.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64) || 'invoice';
  return {
    xml,
    filename: `${safeFileSlug}-xrechnung-3.0.xml`,
    invoiceTypeCode,
    taxRegime,
    totals: {
      netMinor: totalNetMinor,
      vatMinor: totalVatMinor,
      grossMinor: totalGrossMinor,
      prepaidMinor,
      duePayableMinor,
      netFormatted,
      vatFormatted,
      grossFormatted,
      prepaidFormatted,
      duePayableFormatted,
    },
  };
}
