import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  buildXRechnungCiiXml,
  formatMicroQty,
  formatMinorDecimal,
  type OutgoingDocumentType,
  type XRechnungPoFlipInput,
  type XRechnungPoFlipResult,
} from './generator';

export interface ZugferdHybridPdfOptions {
  locale?: 'de' | 'en';
}

export interface ZugferdHybridPdfResult {
  pdfBytes: Uint8Array;
  filename: string;
  xml: string;
  invoiceTypeCode: OutgoingDocumentType;
  totals: XRechnungPoFlipResult['totals'];
}

/**
 * Replaces characters outside standard WinAnsiEncoding (used by PDF Helvetica)
 * so PDF generation never throws on exotic Unicode symbols while keeping German umlauts and €.
 */
function toWinAnsiSafe(raw: string): string {
  return raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, '?');
}

function docTitle(typeCode: OutgoingDocumentType, de: boolean): string {
  if (typeCode === '381') return de ? 'GUTSCHRIFT' : 'CREDIT NOTE';
  if (typeCode === '384') return de ? 'RECHNUNGSKORREKTUR' : 'CORRECTED INVOICE';
  return de ? 'RECHNUNG' : 'INVOICE';
}

/**
 * Generates a readable A4 ZUGFeRD 2.4 / Factur-X Hybrid PDF with the deterministic
 * EN 16931 CII XML embedded as `factur-x.xml`. Uses exact BigInt totals from buildXRechnungCiiXml.
 */
export async function buildZugferdHybridPdf(
  input: XRechnungPoFlipInput,
  options: ZugferdHybridPdfOptions = {}
): Promise<ZugferdHybridPdfResult> {
  const de = (options.locale ?? 'de') === 'de';
  const built = buildXRechnungCiiXml(input);
  const currency = input.currency.trim().toUpperCase() || 'EUR';
  const issueDate = input.issueDateIso ?? new Date().toISOString().slice(0, 10);
  const paymentDays = Math.max(0, Math.min(365, Math.round(input.paymentTermsDays ?? 30)));
  const precedingRef = (input.precedingInvoiceNumber ?? input.creditNoteFor)?.trim();

  const pdf = await PDFDocument.create();
  pdf.setTitle(toWinAnsiSafe(`${docTitle(built.invoiceTypeCode, de)} ${input.invoiceNumber.trim()}`));
  pdf.setAuthor(toWinAnsiSafe(input.sellerName.trim()));
  pdf.setSubject(toWinAnsiSafe('EN 16931 / ZUGFeRD Hybrid E-Invoice (factur-x.xml embedded)'));
  pdf.setCreator('OpenPO (@openpo/einvoice)');

  const page = pdf.addPage([595.28, 841.89]); // A4 portrait
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.08, 0.14, 0.12);
  const muted = rgb(0.35, 0.42, 0.39);
  const accent = rgb(0.0, 0.42, 0.32);
  const rule = rgb(0.84, 0.88, 0.86);

  let y = 790;
  const left = 48;
  const right = 547;

  // Header
  page.drawText(toWinAnsiSafe(docTitle(built.invoiceTypeCode, de)), {
    x: left,
    y,
    size: 20,
    font: bold,
    color: accent,
  });
  page.drawText(toWinAnsiSafe(`#${input.invoiceNumber.trim()}`), {
    x: right - bold.widthOfTextAtSize(toWinAnsiSafe(`#${input.invoiceNumber.trim()}`), 14),
    y: y + 3,
    size: 14,
    font: bold,
    color: ink,
  });
  y -= 18;
  page.drawText(
    toWinAnsiSafe(
      `BT-3 ${built.invoiceTypeCode} | EN 16931 CII XML embedded (factur-x.xml) | ${de ? 'Datum' : 'Date'}: ${issueDate}`
    ),
    { x: left, y, size: 8.5, font, color: muted }
  );

  y -= 14;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: rule });
  y -= 22;

  // Seller & Buyer columns
  const colMid = 310;
  page.drawText(de ? 'VERKAEUFER / ABSENDER' : 'SELLER', { x: left, y, size: 8, font: bold, color: muted });
  page.drawText(de ? 'KAEUFER / EMPFAENGER' : 'BUYER', { x: colMid, y, size: 8, font: bold, color: muted });
  y -= 14;

  const sellerLines = [
    input.sellerName.trim(),
    input.sellerAddress?.street?.trim() ?? '',
    `${input.sellerAddress?.postalCode?.trim() ?? ''} ${input.sellerAddress?.city?.trim() ?? ''} (${input.sellerAddress?.countryCode?.trim().toUpperCase() ?? ''})`,
    input.sellerVatId?.trim() ? `${de ? 'USt-IdNr.' : 'VAT ID'}: ${input.sellerVatId.trim()}` : '',
    `${de ? 'Kontakt' : 'Contact'}: ${input.sellerContactName?.trim() ?? ''} | ${input.sellerContactPhone?.trim() ?? ''}`,
    input.sellerEmail?.trim() ?? '',
  ].filter(Boolean);

  const buyerLines = [
    input.buyerName.trim(),
    input.buyerAddress?.street?.trim() ?? '',
    `${input.buyerAddress?.postalCode?.trim() ?? ''} ${input.buyerAddress?.city?.trim() ?? ''} (${input.buyerAddress?.countryCode?.trim().toUpperCase() ?? ''})`,
    input.buyerEmail?.trim() ?? '',
    input.buyerReference?.trim() ? `${de ? 'Kaeuferreferenz (BT-10)' : 'Buyer Ref (BT-10)'}: ${input.buyerReference.trim()}` : '',
    input.poNumber?.trim() ? `${de ? 'Bestellnummer (BT-13)' : 'PO Number (BT-13)'}: ${input.poNumber.trim()}` : '',
    precedingRef ? `${de ? 'Bezugsrechnung (BT-25)' : 'Preceding Invoice (BT-25)'}: ${precedingRef}` : '',
  ].filter(Boolean);

  const maxPartyLines = Math.max(sellerLines.length, buyerLines.length);
  for (let i = 0; i < maxPartyLines; i++) {
    if (sellerLines[i]) {
      page.drawText(toWinAnsiSafe(sellerLines[i]).slice(0, 48), {
        x: left,
        y,
        size: i === 0 ? 10.5 : 9,
        font: i === 0 ? bold : font,
        color: ink,
      });
    }
    if (buyerLines[i]) {
      page.drawText(toWinAnsiSafe(buyerLines[i]).slice(0, 46), {
        x: colMid,
        y,
        size: i === 0 ? 10.5 : 9,
        font: i === 0 ? bold : font,
        color: ink,
      });
    }
    y -= 13;
  }

  y -= 12;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: rule });
  y -= 18;

  // Line items header
  page.drawText(de ? 'Pos' : 'Line', { x: left, y, size: 8.5, font: bold, color: muted });
  page.drawText(de ? 'Beschreibung' : 'Description', { x: left + 30, y, size: 8.5, font: bold, color: muted });
  page.drawText(de ? 'Menge' : 'Qty', { x: 325, y, size: 8.5, font: bold, color: muted });
  page.drawText(de ? 'Einzel' : 'Unit', { x: 385, y, size: 8.5, font: bold, color: muted });
  page.drawText(de ? 'USt' : 'VAT', { x: 445, y, size: 8.5, font: bold, color: muted });
  page.drawText(de ? 'Netto' : 'Net', { x: 492, y, size: 8.5, font: bold, color: muted });
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.75, color: rule });
  y -= 14;

  const visibleLines = input.lines.slice(0, 22);
  for (let i = 0; i < visibleLines.length; i++) {
    const line = visibleLines[i];
    const qtyMicro = typeof line.qtyMicro === 'bigint' ? line.qtyMicro : BigInt(line.qtyMicro);
    const priceMinor = typeof line.unitPriceMinor === 'bigint' ? line.unitPriceMinor : BigInt(line.unitPriceMinor);
    const lineNetMinor = (qtyMicro * priceMinor + 500_000n) / 1_000_000n;
    const vatPct = ((line.vatRateBps ?? 1900) / 100).toFixed(0);

    page.drawText(String(i + 1), { x: left, y, size: 9, font, color: ink });
    page.drawText(toWinAnsiSafe(line.description.trim()).slice(0, 44), { x: left + 30, y, size: 9, font, color: ink });
    page.drawText(toWinAnsiSafe(`${formatMicroQty(qtyMicro)} ${line.uomCode ?? 'C62'}`), { x: 325, y, size: 9, font, color: ink });
    page.drawText(formatMinorDecimal(priceMinor), { x: 385, y, size: 9, font, color: ink });
    page.drawText(`${vatPct}%`, { x: 445, y, size: 9, font, color: ink });
    page.drawText(formatMinorDecimal(lineNetMinor), { x: 492, y, size: 9, font: bold, color: ink });
    y -= 15;
  }

  if (input.lines.length > visibleLines.length) {
    page.drawText(
      toWinAnsiSafe(`+ ${input.lines.length - visibleLines.length} ${de ? 'weitere Positionen in factur-x.xml' : 'more lines in factur-x.xml'}`),
      { x: left + 30, y, size: 8.5, font, color: muted }
    );
    y -= 15;
  }

  y -= 10;
  page.drawLine({ start: { x: 320, y }, end: { x: right, y }, thickness: 1, color: rule });
  y -= 18;

  const summaryRows: Array<[string, string, boolean]> = [
    [de ? 'Summe Netto (BT-109)' : 'Net Total (BT-109)', `${built.totals.netFormatted} ${currency}`, false],
    [de ? 'Umsatzsteuer (BT-110)' : 'VAT Total (BT-110)', `${built.totals.vatFormatted} ${currency}`, false],
    [de ? 'Bruttobetrag (BT-112)' : 'Gross Total (BT-112)', `${built.totals.grossFormatted} ${currency}`, false],
  ];
  if (built.totals.prepaidMinor > 0n) {
    summaryRows.push([
      de ? 'Abzgl. Anzahlung (BT-113)' : 'Less Prepaid (BT-113)',
      `-${built.totals.prepaidFormatted} ${currency}`,
      false,
    ]);
  }
  summaryRows.push([
    de ? 'Zahlbetrag (BT-115)' : 'Amount Due (BT-115)',
    `${built.totals.duePayableFormatted} ${currency}`,
    true,
  ]);

  for (const [label, value, highlight] of summaryRows) {
    const f = highlight ? bold : font;
    const sz = highlight ? 11 : 9.5;
    page.drawText(toWinAnsiSafe(label), { x: 325, y, size: sz, font: f, color: highlight ? accent : ink });
    const valW = f.widthOfTextAtSize(toWinAnsiSafe(value), sz);
    page.drawText(toWinAnsiSafe(value), { x: right - valW, y, size: sz, font: f, color: highlight ? accent : ink });
    y -= highlight ? 20 : 15;
  }

  // Payment instructions footer
  y = Math.max(y - 16, 90);
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.75, color: rule });
  y -= 16;
  page.drawText(
    toWinAnsiSafe(
      `${de ? 'Zahlungsziel' : 'Payment terms'}: ${paymentDays} ${de ? 'Tage netto' : 'days net'} | IBAN: ${input.sellerIban.replace(/\s+/g, '').toUpperCase()}`
    ),
    { x: left, y, size: 9, font: bold, color: ink }
  );
  y -= 13;
  page.drawText(
    toWinAnsiSafe(
      de
        ? 'Strukturierte E-Rechnung nach EN 16931 (CII) eingebettet als factur-x.xml — erzeugt mit OpenPO (openpo.dev).'
        : 'Structured EN 16931 CII e-invoice embedded as factur-x.xml — generated with OpenPO (openpo.dev).'
    ),
    { x: left, y, size: 8, font, color: muted }
  );

  await pdf.attach(Buffer.from(built.xml, 'utf8'), 'factur-x.xml', {
    mimeType: 'text/xml',
    description: 'EN 16931 / ZUGFeRD 2.4 CII Invoice XML',
    creationDate: new Date(`${issueDate}T08:00:00Z`),
    modificationDate: new Date(`${issueDate}T08:00:00Z`),
  });

  const pdfBytes = await pdf.save();
  const safeSlug = input.invoiceNumber.trim().replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64) || 'invoice';

  return {
    pdfBytes,
    filename: `${safeSlug}-zugferd.pdf`,
    xml: built.xml,
    invoiceTypeCode: built.invoiceTypeCode,
    totals: built.totals,
  };
}
