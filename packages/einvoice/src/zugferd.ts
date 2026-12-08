import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  buildXRechnungCiiXml,
  computeSkontoAmounts,
  DEFAULT_INTRA_COMMUNITY_REASON,
  DEFAULT_KLEINUNTERNEHMER_REASON,
  DEFAULT_REVERSE_CHARGE_REASON,
  formatMicroQty,
  formatMinorDecimal,
  type OutgoingDocumentType,
  type XRechnungPoFlipInput,
  type XRechnungPoFlipResult,
} from './generator';

export interface ZugferdHybridPdfOptions {
  locale?: 'de' | 'en';
  /** Stamps the round golden "Made with OpenPO / OpenBeleg · EN 16931 Checked" mark + SHA-256 verify block (default true for free tier; false for white-label). */
  includeOpenPoMark?: boolean;
  /** Selects the seal brand stamped on the PDF ('openpo' default; 'openbeleg' for openbeleg.de). */
  brand?: 'openpo' | 'openbeleg';
}

export interface ZugferdHybridPdfResult {
  pdfBytes: Uint8Array;
  filename: string;
  xml: string;
  xmlSha256: string;
  invoiceTypeCode: OutgoingDocumentType;
  pageCount: number;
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

function wrapTextLines(
  raw: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines = 2
): string[] {
  const safe = toWinAnsiSafe(raw.trim()).replace(/\s+/g, ' ');
  if (!safe) return [''];
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return [safe];

  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';

  const clipToWidth = (text: string, suffix = ''): string => {
    let out = text;
    while (out.length > 1 && font.widthOfTextAtSize(out + suffix, size) > maxWidth) {
      out = out.slice(0, -1);
    }
    return out.trimEnd() + suffix;
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].filter(Boolean).join(' ');
      lines.push(clipToWidth(rest, '...'));
      return lines;
    }
    if (current) {
      lines.push(current);
      current = font.widthOfTextAtSize(word, size) <= maxWidth ? word : clipToWidth(word);
    } else {
      lines.push(clipToWidth(word));
      current = '';
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

/**
 * Draws a crisp vector round golden "Made with OpenPO" technical verification emblem
 * onto the PDF footer with zero external image assets.
 */
function drawGoldenOpenPoSeal(
  page: PDFPage,
  cx: number,
  cy: number,
  font: PDFFont,
  bold: PDFFont,
  de: boolean,
  xmlSha256: string,
  brand: 'openpo' | 'openbeleg' = 'openpo'
): void {
  const isOpenBeleg = brand === 'openbeleg';
  const brandTitle = isOpenBeleg ? 'OpenBeleg' : 'OpenPO';
  const brandUpper = isOpenBeleg ? 'OPENBELEG' : 'OPENPO';
  const brandFontSize = isOpenBeleg ? 6.2 : 8.0;
  const domain = isOpenBeleg ? 'openbeleg.de' : 'openpo.dev';
  const criteriaPath = isOpenBeleg ? 'kriterien' : 'trust';
  const goldDark = rgb(0.62, 0.46, 0.1);
  const goldMid = rgb(0.83, 0.67, 0.22);
  const goldLight = rgb(0.96, 0.88, 0.58);
  const emerald = rgb(0.05, 0.25, 0.19);
  const white = rgb(0.99, 0.99, 0.98);
  const muted = rgb(0.35, 0.42, 0.39);

  // Scalloped starburst dots around outer perimeter (Nintendo-style round golden silhouette)
  const teeth = 24;
  for (let i = 0; i < teeth; i++) {
    const angle = (i / teeth) * Math.PI * 2;
    page.drawCircle({
      x: cx + Math.cos(angle) * 28.5,
      y: cy + Math.sin(angle) * 28.5,
      size: 4.1,
      color: goldMid,
      borderColor: goldDark,
      borderWidth: 0.4,
    });
  }

  // Concentric metallic gold rings + emerald core
  page.drawCircle({ x: cx, y: cy, size: 28, color: goldLight, borderColor: goldDark, borderWidth: 1.2 });
  page.drawCircle({ x: cx, y: cy, size: 24.5, color: goldMid, borderColor: goldDark, borderWidth: 0.6 });
  page.drawCircle({ x: cx, y: cy, size: 21, color: emerald, borderColor: goldLight, borderWidth: 0.9 });

  const drawCentered = (text: string, yOff: number, size: number, f: PDFFont, color: ReturnType<typeof rgb>) => {
    const w = f.widthOfTextAtSize(text, size);
    page.drawText(text, { x: cx - w / 2, y: cy + yOff, size, font: f, color });
  };

  drawCentered('MADE WITH', 9.5, 4.7, bold, goldLight);
  drawCentered(brandUpper, 1.2, brandFontSize, bold, white);
  drawCentered('EN 16931', -6.8, 5.2, bold, goldLight);
  drawCentered('XR 3.0 / ZF', -13.2, 4.3, font, white);

  // Transparent SHA-256 verification caption to the left of the seal (UWG-compliant self-check notice)
  const textRight = cx - 38;
  const line1 = de
    ? `Made with ${brandTitle} · EN 16931 / ZUGFeRD-XML geprüft`
    : `Made with ${brandTitle} · EN 16931 / ZUGFeRD XML checked`;
  const line2 = `XML SHA-256: ${xmlSha256.slice(0, 16)}...  |  ${domain}/verify`;
  const line3 = de
    ? `Automatisierte Eigenprüfung (${domain}/${criteriaPath}) · kein amtliches Drittzertifikat`
    : `Automated self-check (${domain}/${criteriaPath}) · not an external third-party certificate`;

  const w1 = bold.widthOfTextAtSize(toWinAnsiSafe(line1), 7.8);
  const w2 = font.widthOfTextAtSize(toWinAnsiSafe(line2), 7.2);
  const w3 = font.widthOfTextAtSize(toWinAnsiSafe(line3), 6.4);

  page.drawText(toWinAnsiSafe(line1), { x: textRight - w1, y: cy + 8, size: 7.8, font: bold, color: emerald });
  page.drawText(toWinAnsiSafe(line2), { x: textRight - w2, y: cy - 2, size: 7.2, font, color: goldDark });
  page.drawText(toWinAnsiSafe(line3), { x: textRight - w3, y: cy - 11.5, size: 6.4, font, color: muted });
}

/**
 * Generates a readable A4 ZUGFeRD / Factur-X Hybrid PDF with the deterministic
 * EN 16931 CII XML embedded as `factur-x.xml`. Uses exact BigInt totals from buildXRechnungCiiXml.
 */
export async function buildZugferdHybridPdf(
  input: XRechnungPoFlipInput,
  options: ZugferdHybridPdfOptions = {}
): Promise<ZugferdHybridPdfResult> {
  const de = (options.locale ?? 'de') === 'de';
  const includeOpenPoMark = options.includeOpenPoMark ?? true;
  const brand = options.brand ?? 'openpo';
  const built = buildXRechnungCiiXml(input);
  const xmlBuf = Buffer.from(built.xml, 'utf8');
  const xmlSha256 = crypto.createHash('sha256').update(xmlBuf).digest('hex');
  const currency = input.currency.trim().toUpperCase() || 'EUR';
  const issueDate = input.issueDateIso ?? new Date().toISOString().slice(0, 10);
  const paymentDays = Math.max(0, Math.min(365, Math.round(input.paymentTermsDays ?? 30)));
  const precedingRef = (input.precedingInvoiceNumber ?? input.creditNoteFor)?.trim();

  const pdf = await PDFDocument.create();
  pdf.setTitle(toWinAnsiSafe(`${docTitle(built.invoiceTypeCode, de)} ${input.invoiceNumber.trim()}`));
  pdf.setAuthor(toWinAnsiSafe(input.sellerName.trim()));
  pdf.setSubject(toWinAnsiSafe('EN 16931 / ZUGFeRD Hybrid E-Invoice (factur-x.xml embedded)'));
  pdf.setCreator(brand === 'openbeleg' ? 'OpenBeleg (openbeleg.de · EN 16931)' : 'OpenPO (@openpo/einvoice)');

  const pages: PDFPage[] = [];
  let page = pdf.addPage([595.28, 841.89]); // A4 portrait
  pages.push(page);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.08, 0.14, 0.12);
  const muted = rgb(0.35, 0.42, 0.39);
  const accent = rgb(0.0, 0.42, 0.32);
  const rule = rgb(0.84, 0.88, 0.86);

  let y = 790;
  const left = 48;
  const right = 547;

  const drawLineTableHeader = (target: PDFPage, startY: number): number => {
    target.drawText(de ? 'Pos' : 'Line', { x: left, y: startY, size: 8.5, font: bold, color: muted });
    target.drawText(de ? 'Beschreibung' : 'Description', { x: left + 30, y: startY, size: 8.5, font: bold, color: muted });
    target.drawText(de ? 'Menge' : 'Qty', { x: 325, y: startY, size: 8.5, font: bold, color: muted });
    target.drawText(de ? 'Einzel' : 'Unit', { x: 385, y: startY, size: 8.5, font: bold, color: muted });
    target.drawText(de ? 'USt' : 'VAT', { x: 445, y: startY, size: 8.5, font: bold, color: muted });
    target.drawText(de ? 'Netto' : 'Net', { x: 492, y: startY, size: 8.5, font: bold, color: muted });
    const ruleY = startY - 8;
    target.drawLine({ start: { x: left, y: ruleY }, end: { x: right, y: ruleY }, thickness: 0.75, color: rule });
    return ruleY - 14;
  };

  const addContinuationPage = (includeTableHeader: boolean): void => {
    page = pdf.addPage([595.28, 841.89]);
    pages.push(page);
    const contTitle = `${docTitle(built.invoiceTypeCode, de)} #${input.invoiceNumber.trim()} (${de ? 'Fortsetzung' : 'continued'})`;
    page.drawText(toWinAnsiSafe(contTitle), { x: left, y: 796, size: 11, font: bold, color: accent });
    const dateTag = toWinAnsiSafe(`${de ? 'Datum' : 'Date'}: ${issueDate}`);
    page.drawText(dateTag, {
      x: right - font.widthOfTextAtSize(dateTag, 8.5),
      y: 797,
      size: 8.5,
      font,
      color: muted,
    });
    page.drawLine({ start: { x: left, y: 786 }, end: { x: right, y: 786 }, thickness: 0.75, color: rule });
    y = includeTableHeader ? drawLineTableHeader(page, 768) : 764;
  };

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
  page.drawText(toWinAnsiSafe(de ? 'VERKÄUFER / ABSENDER' : 'SELLER'), { x: left, y, size: 8, font: bold, color: muted });
  page.drawText(toWinAnsiSafe(de ? 'KÄUFER / EMPFÄNGER' : 'BUYER'), { x: colMid, y, size: 8, font: bold, color: muted });
  y -= 14;

  const sellerLines = [
    input.sellerName.trim(),
    input.sellerAddress?.street?.trim() ?? '',
    `${input.sellerAddress?.postalCode?.trim() ?? ''} ${input.sellerAddress?.city?.trim() ?? ''} (${input.sellerAddress?.countryCode?.trim().toUpperCase() ?? ''})`,
    input.sellerVatId?.trim() ? `${de ? 'USt-IdNr.' : 'VAT ID'}: ${input.sellerVatId.trim()}` : '',
    input.sellerTaxNumber?.trim()
      ? `${de ? 'Steuernr. (BT-32)' : 'Tax No. (BT-32)'}: ${input.sellerTaxNumber.trim()}`
      : '',
    `${de ? 'Kontakt' : 'Contact'}: ${input.sellerContactName?.trim() ?? ''} | ${input.sellerContactPhone?.trim() ?? ''}`,
    input.sellerEmail?.trim() ?? '',
  ].filter(Boolean);

  const buyerLines = [
    input.buyerName.trim(),
    input.buyerAddress?.street?.trim() ?? '',
    `${input.buyerAddress?.postalCode?.trim() ?? ''} ${input.buyerAddress?.city?.trim() ?? ''} (${input.buyerAddress?.countryCode?.trim().toUpperCase() ?? ''})`,
    input.buyerVatId?.trim()
      ? `${de ? 'USt-IdNr. (BT-48)' : 'VAT ID (BT-48)'}: ${input.buyerVatId.trim()}`
      : '',
    input.buyerEmail?.trim() ?? '',
    input.buyerReference?.trim() ? `${de ? 'Käuferreferenz (BT-10)' : 'Buyer Ref (BT-10)'}: ${input.buyerReference.trim()}` : '',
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
  y = drawLineTableHeader(page, y);

  const descMaxWidth = 236;
  const lineBottomFloor = 72;
  for (let i = 0; i < input.lines.length; i++) {
    const line = input.lines[i];
    const descLines = wrapTextLines(line.description, font, 9, descMaxWidth, 2);
    const rowHeight = descLines.length > 1 ? 26 : 15;
    if (y - rowHeight < lineBottomFloor) {
      addContinuationPage(true);
    }

    const qtyMicro = typeof line.qtyMicro === 'bigint' ? line.qtyMicro : BigInt(line.qtyMicro);
    const priceMinor = typeof line.unitPriceMinor === 'bigint' ? line.unitPriceMinor : BigInt(line.unitPriceMinor);
    const lineNetMinor = (qtyMicro * priceMinor + 500_000n) / 1_000_000n;
    const defaultVatBps = built.taxRegime === 'standard' ? 1900 : 0;
    const vatPct = ((line.vatRateBps ?? defaultVatBps) / 100).toFixed(0);

    page.drawText(String(i + 1), { x: left, y, size: 9, font, color: ink });
    page.drawText(descLines[0], { x: left + 30, y, size: 9, font, color: ink });
    if (descLines[1]) {
      page.drawText(descLines[1], { x: left + 30, y: y - 11, size: 8.5, font, color: muted });
    }
    page.drawText(toWinAnsiSafe(`${formatMicroQty(qtyMicro)} ${line.uomCode ?? 'C62'}`), { x: 325, y, size: 9, font, color: ink });
    page.drawText(formatMinorDecimal(priceMinor), { x: 385, y, size: 9, font, color: ink });
    page.drawText(`${vatPct}%`, { x: 445, y, size: 9, font, color: ink });
    page.drawText(formatMinorDecimal(lineNetMinor), { x: 492, y, size: 9, font: bold, color: ink });
    y -= rowHeight;
  }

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

  const hasSkonto = input.skontoDays !== undefined && input.skontoPercent !== undefined;
  const taxNoticeText =
    built.taxRegime === 'kleinunternehmer'
      ? `${de ? 'Steuerhinweis (Kat. E / BT-120)' : 'Tax Exemption (Cat. E / BT-120)'}: ${input.vatExemptionReason?.trim() || DEFAULT_KLEINUNTERNEHMER_REASON}`
      : built.taxRegime === 'reverse_charge'
        ? `${de ? 'Steuerhinweis (Kat. AE / VATEX-EU-AE)' : 'Reverse Charge (Cat. AE / VATEX-EU-AE)'}: ${input.vatExemptionReason?.trim() || DEFAULT_REVERSE_CHARGE_REASON}`
        : built.taxRegime === 'intra_community'
          ? `${de ? 'Steuerhinweis (Kat. K / VATEX-EU-IC)' : 'Intra-Community Supply (Cat. K / VATEX-EU-IC)'}: ${input.vatExemptionReason?.trim() || DEFAULT_INTRA_COMMUNITY_REASON}`
          : '';
  const hasTaxNotice = taxNoticeText.length > 0;
  const totalsBlockHeight = 28 + (summaryRows.length - 1) * 15 + 20;
  const paymentAndSealFloor =
    140 + (hasSkonto ? 16 : 0) + (hasTaxNotice ? 22 : 0);
  if (y - totalsBlockHeight < paymentAndSealFloor) {
    addContinuationPage(false);
  }

  y -= 10;
  page.drawLine({ start: { x: 320, y }, end: { x: right, y }, thickness: 1, color: rule });
  y -= 18;

  for (const [label, value, highlight] of summaryRows) {
    const f = highlight ? bold : font;
    const sz = highlight ? 11 : 9.5;
    page.drawText(toWinAnsiSafe(label), { x: 325, y, size: sz, font: f, color: highlight ? accent : ink });
    const valW = f.widthOfTextAtSize(toWinAnsiSafe(value), sz);
    page.drawText(toWinAnsiSafe(value), { x: right - valW, y, size: sz, font: f, color: highlight ? accent : ink });
    y -= highlight ? 20 : 15;
  }

  // Payment instructions, statutory tax exemption/reverse-charge notice & optional Skonto block
  const extraFooterLines = (hasSkonto ? 14 : 0) + (hasTaxNotice ? 18 : 0);
  const payY = Math.max(Math.min(y - 16, 170 + extraFooterLines), 118 + extraFooterLines);
  page.drawLine({ start: { x: left, y: payY + 12 }, end: { x: right, y: payY + 12 }, thickness: 0.75, color: rule });
  page.drawText(
    toWinAnsiSafe(
      `${de ? 'Zahlungsziel' : 'Payment terms'}: ${paymentDays} ${de ? 'Tage netto' : 'days net'} | IBAN: ${input.sellerIban.replace(/\s+/g, '').toUpperCase()}`
    ),
    { x: left, y: payY, size: 9, font: bold, color: ink }
  );
  let nextPayLineY = payY - 14;
  if (hasSkonto) {
    const skontoPctFormatted = (Math.round(input.skontoPercent! * 100) / 100).toFixed(2);
    const { discountMinor, payableWithSkontoMinor } = computeSkontoAmounts(
      built.totals.duePayableMinor,
      input.skontoPercent!
    );
    const skontoLine = de
      ? `Skonto (BR-DE-18): ${skontoPctFormatted.replace('.', ',')} % bei Zahlung innerhalb von ${Math.trunc(input.skontoDays!)} Tagen (-${formatMinorDecimal(discountMinor)} ${currency} -> ${formatMinorDecimal(payableWithSkontoMinor)} ${currency})`
      : `Early-payment discount (BR-DE-18): ${skontoPctFormatted}% within ${Math.trunc(input.skontoDays!)} days (-${formatMinorDecimal(discountMinor)} ${currency} -> ${formatMinorDecimal(payableWithSkontoMinor)} ${currency})`;
    page.drawText(toWinAnsiSafe(skontoLine), {
      x: left,
      y: nextPayLineY,
      size: 8.5,
      font,
      color: accent,
    });
    nextPayLineY -= 14;
  }
  if (hasTaxNotice) {
    const noticeLines = wrapTextLines(taxNoticeText, font, 8.2, right - left, 2);
    noticeLines.forEach((nl, idx) => {
      page.drawText(nl, {
        x: left,
        y: nextPayLineY - idx * 10.5,
        size: 8.2,
        font: idx === 0 ? bold : font,
        color: accent,
      });
    });
  }

  // Golden "Made with OpenPO / OpenBeleg" seal in bottom-right footer of the final page
  if (includeOpenPoMark) {
    drawGoldenOpenPoSeal(page, right - 32, 62, font, bold, de, xmlSha256, brand);
  } else {
    page.drawText(
      toWinAnsiSafe(`EN 16931 CII XML embedded (factur-x.xml) | SHA-256: ${xmlSha256.slice(0, 16)}...`),
      { x: left, y: 54, size: 7.5, font, color: muted }
    );
  }

  // Stamp clean page numbers across multi-page PDFs (clear of right-aligned seal caption)
  if (pages.length > 1) {
    pages.forEach((p, idx) => {
      const label = de ? `Seite ${idx + 1} / ${pages.length}` : `Page ${idx + 1} / ${pages.length}`;
      p.drawText(toWinAnsiSafe(label), { x: left, y: 32, size: 8, font, color: muted });
    });
  }

  await pdf.attach(xmlBuf, 'factur-x.xml', {
    mimeType: 'text/xml',
    description: 'EN 16931 / ZUGFeRD CII Invoice XML',
    creationDate: new Date(`${issueDate}T08:00:00Z`),
    modificationDate: new Date(`${issueDate}T08:00:00Z`),
  });

  const pdfBytes = await pdf.save();
  const safeSlug = input.invoiceNumber.trim().replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64) || 'invoice';

  return {
    pdfBytes,
    filename: `${safeSlug}-zugferd.pdf`,
    xml: built.xml,
    xmlSha256,
    invoiceTypeCode: built.invoiceTypeCode,
    pageCount: pages.length,
    totals: built.totals,
  };
}
