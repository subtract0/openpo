function formatMinorComma(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole.toString()},${frac}`;
}

export type DatevChartOfAccounts = 'SKR03' | 'SKR04';

export interface DatevExtfOptions {
  /** DATEV Beraternummer (4–7 digits, e.g. 1001). */
  consultantNumber?: number;
  /** DATEV Mandantennummer (1–5 digits, e.g. 1). */
  clientNumber?: number;
  /** Fiscal year start date YYYYMMDD (defaults to Jan 1 of earliest invoice year). */
  fiscalYearStart?: string;
  /** Chart of accounts: SKR03 (03) or SKR04 (04). */
  chartOfAccounts?: DatevChartOfAccounts;
  /** Expense account (Konto), defaults to 3400 (SKR03) or 5400 (SKR04). */
  expenseAccount?: string;
  /** Creditor account (Gegenkonto), defaults to 70000 (Sammelkreditor). */
  creditorAccount?: string;
  /** Optional batch label (Bezeichnung, max 30 chars). */
  batchLabel?: string;
  /** Deterministic timestamp override YYYYMMDDHHMMSS000 for testing. */
  generatedTimestamp?: string;
}

export interface DatevExtfVoucherRow {
  invoiceNumber: string;
  invoiceTypeCode: string; // 380, 381, 384
  issueDate: string; // YYYY-MM-DD
  currency: string;
  totalNetMinor: bigint;
  totalVatMinor: bigint;
  totalGrossMinor: bigint;
  poNumber?: string;
  vendorName: string;
  vendorVatId?: string;
  rawXmlSha256: string;
  /** Optional override for expense account per line. */
  expenseAccount?: string;
  /** Optional override for creditor account per line. */
  creditorAccount?: string;
  /** Optional EN 16931 BG-23 VAT category code (S, Z, E, AE = § 13b UStG, K = EU intra-community acquisition). */
  taxCategory?: string;
  /** Optional explicit DATEV BU-Schlüssel (e.g. "9" for 19% VSt, "8" for 7% VSt, "94" for § 13b, "19" for EU acquisition, "" for 0%). */
  buCode?: string;
  /** Optional early-payment cash discount (Skonto) in minor units populated into DATEV column 13. */
  skontoMinor?: bigint;
}

/**
 * Sanitizes free-text fields for DATEV EXTF CSV: strips quotes/semicolons/newlines,
 * blocks Excel/Calc formula injection, and maps unsupported characters to CP1252-safe text.
 */
function sanitizeDatevText(raw: string, maxLen: number): string {
  const cleaned = raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D\u201E"]/g, '')
    .replace(/[;\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safeFormula = /^[=+@-]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return safeFormula.slice(0, maxLen);
}

function quoteDatev(raw: string, maxLen: number): string {
  return `"${sanitizeDatevText(raw, maxLen)}"`;
}

function sanitizeAccount(raw: string | undefined, fallback: string): string {
  const digits = (raw ?? '').replace(/\D+/g, '');
  if (digits.length >= 4 && digits.length <= 9) return digits;
  return fallback;
}

function inferGermanBuCode(netMinor: bigint, vatMinor: bigint, taxCategory?: string): string {
  const cat = taxCategory?.trim().toUpperCase();
  // Standard DATEV SKR03/SKR04 BU-Schlüssel for cross-border / reverse-charge regimes:
  // AE (§ 13b UStG Reverse Charge with 19% VSt deduction) -> BU 94
  // K (innergemeinschaftlicher Erwerb § 1a UStG 19% with VSt deduction) -> BU 19
  // E / Z / G / O (Kleinunternehmer § 19 UStG or VAT-exempt) -> blank BU
  if (cat === 'AE') return '94';
  if (cat === 'K') return '19';
  if (cat === 'E' || cat === 'Z' || cat === 'G' || cat === 'O') return '';

  const absNet = netMinor < 0n ? -netMinor : netMinor;
  const absVat = vatMinor < 0n ? -vatMinor : vatMinor;
  if (absNet <= 0n || absVat === 0n) return '';
  // Basis points of VAT rate (rounded)
  const bps = Number((absVat * 10000n + absNet / 2n) / absNet);
  if (Math.abs(bps - 1900) <= 35) return '9'; // 19% Vorsteuer (standard DATEV BU 9)
  if (Math.abs(bps - 700) <= 35) return '8'; // 7% Vorsteuer (standard DATEV BU 8)
  return '';
}

function formatDatevTimestamp(date: Date): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}000`
  );
}

/**
 * Encodes a UTF-8 string into Windows-1252 (CP1252) bytes as expected by DATEV EXTF v700.
 * Preserves German umlauts (äöüÄÖÜß), € (0x80), and replaces unmappable Unicode with '?'.
 */
export function encodeWindows1252(text: string): Uint8Array {
  const CP1252_EXTRA: Record<number, number> = {
    0x20ac: 0x80, // €
    0x201a: 0x82,
    0x0192: 0x83,
    0x201e: 0x84,
    0x2026: 0x85,
    0x2020: 0x86,
    0x2021: 0x87,
    0x02c6: 0x88,
    0x2030: 0x89,
    0x0160: 0x8a,
    0x2039: 0x8b,
    0x0152: 0x8c,
    0x017d: 0x8e,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95,
    0x2013: 0x96,
    0x2014: 0x97,
    0x02dc: 0x98,
    0x2122: 0x99,
    0x0161: 0x9a,
    0x203a: 0x9b,
    0x0153: 0x9c,
    0x017e: 0x9e,
    0x0178: 0x9f,
  };
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) {
      out[i] = code;
    } else if (CP1252_EXTRA[code] !== undefined) {
      out[i] = CP1252_EXTRA[code];
    } else {
      out[i] = 0x3f; // '?'
    }
  }
  return out;
}

const DATEV_COLUMNS = [
  'Umsatz (ohne Soll/Haben-Kz)',
  'Soll/Haben-Kz',
  'WKZ Umsatz',
  'Kurs',
  'Basis-Umsatz',
  'WKZ Basis-Umsatz',
  'Konto',
  'Gegenkonto (ohne BU-Schlüssel)',
  'BU-Schlüssel',
  'Belegdatum',
  'Belegfeld 1',
  'Belegfeld 2',
  'Skonto',
  'Buchungstext',
  'Postensperre',
  'Diverse Adressnummer',
  'Geschäftspartnerbank',
  'Sachverhalt',
  'Zinssperre',
  'Beleglink',
];

/**
 * Generates an opt-in DATEV EXTF v700 (Formatversion 13, Buchungsstapel Kategorie 21) file.
 * Pure BigInt currency formatting, CP1252-compatible text, CRLF line endings.
 * Advisory note: always run a DATEV test import with your tax advisor's exact SKR mapping before live booking.
 */
export function buildDatevExtfV700Buchungsstapel(
  rows: DatevExtfVoucherRow[],
  options: DatevExtfOptions = {}
): string {
  const chart: DatevChartOfAccounts = options.chartOfAccounts === 'SKR04' ? 'SKR04' : 'SKR03';
  const skrCode = chart === 'SKR04' ? '04' : '03';
  const defaultExpense = sanitizeAccount(options.expenseAccount, chart === 'SKR04' ? '5400' : '3400');
  const defaultCreditor = sanitizeAccount(options.creditorAccount, '70000');
  const consultantNr = Math.max(1001, Math.min(9999999, Math.trunc(options.consultantNumber ?? 1001)));
  const clientNr = Math.max(1, Math.min(99999, Math.trunc(options.clientNumber ?? 1)));
  const timestamp = options.generatedTimestamp ?? formatDatevTimestamp(new Date());

  const isoDates = rows
    .map((r) => r.issueDate.replace(/-/g, ''))
    .filter((d) => /^\d{8}$/.test(d))
    .sort();
  const todayCompact = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const dateFrom = isoDates[0] ?? todayCompact;
  const dateTo = isoDates[isoDates.length - 1] ?? dateFrom;
  const wjBeginn =
    options.fiscalYearStart && /^\d{8}$/.test(options.fiscalYearStart)
      ? options.fiscalYearStart
      : `${dateFrom.slice(0, 4)}0101`;
  const currency = (rows[0]?.currency ?? 'EUR').trim().toUpperCase().slice(0, 3) || 'EUR';
  const label = options.batchLabel ?? `OpenPO ${chart}`;

  // Official DATEV EXTF v700 31-field header row (Line 1)
  const headerFields = [
    '"EXTF"', // 1: Kennzeichen
    '700', // 2: Versionsnummer
    '21', // 3: Datenkategorie (Buchungsstapel)
    '"Buchungsstapel"', // 4: Formatname
    '13', // 5: Formatversion
    timestamp, // 6: Erzeugt am (YYYYMMDDHHMMSSfff)
    '', // 7: Importiert
    '"OP"', // 8: Herkunft
    '"OpenPO"', // 9: Exportiert von
    '', // 10: Importiert von
    String(consultantNr), // 11: Beraternummer
    String(clientNr), // 12: Mandantennummer
    wjBeginn, // 13: WJ-Beginn
    '4', // 14: Sachkontenlänge
    dateFrom, // 15: Datum von
    dateTo, // 16: Datum bis
    quoteDatev(label, 30), // 17: Bezeichnung
    '""', // 18: Diktatkürzel
    '1', // 19: Buchungstyp (1 = FiBu)
    '0', // 20: Rechnungslegungszweck
    '0', // 21: Festschreibung (0 = offen für Testimport/Prüfung)
    quoteDatev(currency, 3), // 22: WKZ
    '', // 23: reserviert
    '', // 24: Derivatskennzeichen
    '', // 25: reserviert
    '', // 26: reserviert
    `"${skrCode}"`, // 27: SKR ("03" or "04")
    '', // 28: Branchenlösung-ID
    '', // 29: reserviert
    '', // 30: reserviert
    '"OpenPO EN16931"', // 31: Anwendungsinformation
  ];

  const line1 = headerFields.join(';');
  const line2 = DATEV_COLUMNS.join(';');

  const dataLines = rows.map((row) => {
    const isCreditNote = row.invoiceTypeCode === '381';
    const grossMag = row.totalGrossMinor < 0n ? -row.totalGrossMinor : row.totalGrossMinor;
    const [, mm = '01', dd = '01'] = row.issueDate.split('-');
    const belegDatum = `${dd.padStart(2, '0')}${mm.padStart(2, '0')}`;
    const konto = sanitizeAccount(row.expenseAccount, defaultExpense);
    const gegenkonto = sanitizeAccount(row.creditorAccount, defaultCreditor);
    const bu =
      row.buCode !== undefined
        ? row.buCode
        : inferGermanBuCode(row.totalNetMinor, row.totalVatMinor, row.taxCategory);
    const skontoCell =
      row.skontoMinor !== undefined && row.skontoMinor > 0n ? formatMinorComma(row.skontoMinor) : '';
    const vatSuffix = row.vendorVatId ? ` (${row.vendorVatId})` : '';
    const text = `${row.vendorName}${vatSuffix}`;
    const belegLink = `BEDI "openpo-sha256:${row.rawXmlSha256.slice(0, 24)}"`;

    return [
      formatMinorComma(grossMag), // 1: Umsatz
      isCreditNote ? '"H"' : '"S"', // 2: Soll/Haben-Kz (Aufwandskonto Soll bei Eingangsrechnung, Haben bei Gutschrift)
      quoteDatev(row.currency || currency, 3), // 3: WKZ Umsatz
      '', // 4: Kurs
      '', // 5: Basis-Umsatz
      '', // 6: WKZ Basis-Umsatz
      konto, // 7: Konto
      gegenkonto, // 8: Gegenkonto
      bu, // 9: BU-Schlüssel
      belegDatum, // 10: Belegdatum (DDMM)
      quoteDatev(row.invoiceNumber, 36), // 11: Belegfeld 1
      quoteDatev(row.poNumber ?? '', 12), // 12: Belegfeld 2
      skontoCell, // 13: Skonto
      quoteDatev(text, 60), // 14: Buchungstext
      '', // 15: Postensperre
      '', // 16: Diverse Adressnummer
      '', // 17: Geschäftspartnerbank
      '', // 18: Sachverhalt
      '', // 19: Zinssperre
      quoteDatev(belegLink, 210), // 20: Beleglink
    ].join(';');
  });

  return `${[line1, line2, ...dataLines].join('\r\n')}\r\n`;
}
