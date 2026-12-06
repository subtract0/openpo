import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { generateQrMatrix } from './qr';
import type { OpenBelegVerificationReceipt } from './receipt';

export interface VerificationReportCheckRow {
  code: string;
  title: string;
  status: string;
  detail?: string;
}

export interface VerificationReportPdfOptions {
  locale?: 'de' | 'en';
  checks?: VerificationReportCheckRow[];
}

export interface VerificationReportPdfResult {
  pdfBytes: Uint8Array;
  filename: string;
  qrUrl: string;
  embeddedReceiptFilename: string;
}

function toWinAnsiSafe(raw: string): string {
  return raw
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, '?');
}

function clipText(raw: string, font: PDFFont, size: number, maxWidth: number): string {
  const safe = toWinAnsiSafe(raw.trim()).replace(/\s+/g, ' ');
  if (!safe) return '';
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let out = safe;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}...`;
}

function wrapLines(
  raw: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines: number
): string[] {
  const safe = toWinAnsiSafe(raw.trim()).replace(/\s+/g, ' ');
  if (!safe) return [''];
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return [safe];
  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].filter(Boolean).join(' ');
      lines.push(clipText(rest, font, size, maxWidth));
      return lines;
    }
    if (current) {
      lines.push(current);
      current = font.widthOfTextAtSize(word, size) <= maxWidth ? word : clipText(word, font, size, maxWidth);
    } else {
      lines.push(clipText(word, font, size, maxWidth));
      current = '';
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

/**
 * Builds the compact, scannable verification URL encoded into the Prüfbericht QR code.
 */
export function buildVerificationQrUrl(receipt: OpenBelegVerificationReceipt): string {
  const hash = (receipt.document.embeddedXmlSha256 ?? receipt.document.fileSha256).slice(0, 16);
  const base =
    receipt.brand === 'openbeleg'
      ? 'https://verify.openbeleg.de/'
      : `${receipt.issuer.replace(/\/+$/, '')}/verify`;
  return `${base}?sha256=${encodeURIComponent(hash)}&receipt=${encodeURIComponent(receipt.receiptId)}`;
}

function drawQrCodeVector(
  page: PDFPage,
  text: string,
  boxX: number,
  boxY: number,
  boxSize: number
): void {
  const qr = generateQrMatrix(text);
  const quiet = 4;
  const totalModules = qr.size + quiet * 2;
  const moduleSize = boxSize / totalModules;

  // Crisp white background including ISO mandatory 4-module quiet zone
  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxSize,
    height: boxSize,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.84, 0.87, 0.85),
    borderWidth: 0.6,
  });

  const darkColor = rgb(0.04, 0.08, 0.06);
  // Slight 0.03pt overlap prevents PDF viewer subpixel hairline seams between adjacent dark modules
  const overlap = Math.min(0.04, moduleSize * 0.04);
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.modules[r][c]) continue;
      const x = boxX + (c + quiet) * moduleSize;
      // PDF y-axis grows upward, QR row 0 is at top
      const y = boxY + boxSize - (r + quiet + 1) * moduleSize;
      page.drawRectangle({
        x,
        y,
        width: moduleSize + overlap,
        height: moduleSize + overlap,
        color: darkColor,
      });
    }
  }
}

function resolveChecksForPdf(
  receipt: OpenBelegVerificationReceipt,
  provided?: VerificationReportCheckRow[]
): VerificationReportCheckRow[] {
  const signedMap = new Map<string, string>();
  const signedOrder: Array<{ code: string; status: string }> = [];
  for (const entry of receipt.checks.codes) {
    const idx = entry.lastIndexOf(':');
    const code = idx > 0 ? entry.slice(0, idx) : entry;
    const status = idx > 0 ? entry.slice(idx + 1) : 'pass';
    signedMap.set(code, status);
    signedOrder.push({ code, status });
  }

  const providedByCode = new Map<string, VerificationReportCheckRow>();
  if (Array.isArray(provided)) {
    for (const row of provided) {
      if (row && typeof row.code === 'string' && signedMap.has(row.code)) {
        providedByCode.set(row.code, row);
      }
    }
  }

  // Always drive rows strictly from the signed receipt.checks.codes so unverified statuses cannot be injected
  return signedOrder.map(({ code, status }) => {
    const match = providedByCode.get(code);
    return {
      code,
      status,
      title: match?.title ? String(match.title) : code,
      detail: match?.detail ? String(match.detail) : undefined,
    };
  });
}

function verdictStyle(verdict: OpenBelegVerificationReceipt['verdict'], de: boolean) {
  if (verdict === 'PASS') {
    return {
      label: de ? 'BESTANDEN (PASS)' : 'PASSED (PASS)',
      bg: rgb(0.88, 0.96, 0.91),
      border: rgb(0.11, 0.52, 0.35),
      fg: rgb(0.05, 0.32, 0.21),
    };
  }
  if (verdict === 'PASS_WITH_WARNINGS') {
    return {
      label: de ? 'PRÜFHINWEISE (WARN)' : 'WARNINGS (WARN)',
      bg: rgb(0.99, 0.95, 0.84),
      border: rgb(0.76, 0.54, 0.09),
      fg: rgb(0.49, 0.32, 0.04),
    };
  }
  if (verdict === 'HALT_FRAUD_RISK') {
    return {
      label: de ? 'STOPP: BETRUGSRISIKO' : 'HALT: FRAUD RISK',
      bg: rgb(0.99, 0.89, 0.89),
      border: rgb(0.78, 0.14, 0.14),
      fg: rgb(0.58, 0.08, 0.08),
    };
  }
  return {
    label: de ? 'ABGELEHNT (FAIL)' : 'FAILED (FAIL)',
    bg: rgb(0.99, 0.89, 0.89),
    border: rgb(0.78, 0.14, 0.14),
    fg: rgb(0.58, 0.08, 0.08),
  };
}

/**
 * Generates a printable 1-page A4 PDF verification report ("Beleg-Prüfbericht") with:
 * - Human-readable invoice & check summary
 * - Vector QR code linking directly to recipient verification (?sha256=...&receipt=...)
 * - Full Ed25519 cryptographic proof metadata (kid, payloadSha256, jwksUrl)
 * - Embedded machine-verifiable `openbeleg-receipt.json` PDF attachment
 */
export async function buildVerificationReportPdf(
  receipt: OpenBelegVerificationReceipt,
  options: VerificationReportPdfOptions = {}
): Promise<VerificationReportPdfResult> {
  const de = (options.locale ?? 'de') === 'de';
  const isOpenBeleg = receipt.brand === 'openbeleg';
  const brandUpper = isOpenBeleg ? 'OPENBELEG' : 'OPENPO';
  const brandName = isOpenBeleg ? 'OpenBeleg' : 'OpenPO';
  const qrUrl = buildVerificationQrUrl(receipt);
  const embeddedReceiptFilename = 'openbeleg-receipt.json';

  const pdf = await PDFDocument.create();
  pdf.setTitle(
    toWinAnsiSafe(
      `${brandName} ${de ? 'Prüfbericht' : 'Verification Report'} ${receipt.receiptId}`
    )
  );
  pdf.setAuthor(toWinAnsiSafe(receipt.issuerName));
  pdf.setSubject(
    toWinAnsiSafe(
      `EN 16931 / XRechnung / ZUGFeRD Ed25519 Verification Receipt ${receipt.receiptId}`
    )
  );
  pdf.setCreator(toWinAnsiSafe(`${brandName} (${receipt.issuer})`));
  pdf.setProducer('OpenPO / OpenBeleg @openpo/einvoice');

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const page = pdf.addPage([595.28, 841.89]);
  const marginX = 42;
  const contentW = 595.28 - marginX * 2;

  const emeraldDeep = rgb(0.05, 0.23, 0.18);
  const goldAccent = rgb(0.83, 0.65, 0.22);
  const inkDark = rgb(0.09, 0.11, 0.1);
  const inkMuted = rgb(0.35, 0.39, 0.37);
  const cardBg = rgb(0.975, 0.98, 0.978);
  const borderLight = rgb(0.84, 0.87, 0.85);

  // 1. Top Header Band
  const headerH = 92;
  const headerY = 841.89 - headerH;
  page.drawRectangle({ x: 0, y: headerY, width: 595.28, height: headerH, color: emeraldDeep });
  page.drawRectangle({ x: 0, y: headerY, width: 595.28, height: 3.5, color: goldAccent });

  page.drawText(
    toWinAnsiSafe(`${brandUpper} · ${de ? 'TECHNISCHER BELEG-PRÜFBERICHT' : 'TECHNICAL VERIFICATION REPORT'}`),
    { x: marginX, y: 841.89 - 30, size: 12.5, font: bold, color: rgb(1, 1, 1) }
  );
  page.drawText(
    toWinAnsiSafe(
      de
        ? 'Automatisierte EN-16931-/XRechnung-/ZUGFeRD-Eigenprüfung mit Ed25519-Prüfnachweis'
        : 'Automated EN 16931 / XRechnung / ZUGFeRD self-check with Ed25519 signed receipt'
    ),
    { x: marginX, y: 841.89 - 46, size: 8.5, font, color: rgb(0.84, 0.93, 0.89) }
  );
  page.drawText(
    toWinAnsiSafe(`Receipt ID: ${receipt.receiptId}   |   ${de ? 'Ausgestellt' : 'Issued'}: ${receipt.issuedAt}`),
    { x: marginX, y: 841.89 - 66, size: 8, font: mono, color: rgb(0.96, 0.88, 0.58) }
  );

  // Verdict Pill (top right inside header)
  const vStyle = verdictStyle(receipt.verdict, de);
  const pillText = toWinAnsiSafe(vStyle.label);
  const pillW = Math.max(122, bold.widthOfTextAtSize(pillText, 8.5) + 22);
  const pillX = 595.28 - marginX - pillW;
  const pillY = 841.89 - 42;
  page.drawRectangle({
    x: pillX,
    y: pillY,
    width: pillW,
    height: 22,
    color: vStyle.bg,
    borderColor: vStyle.border,
    borderWidth: 1,
  });
  page.drawText(pillText, {
    x: pillX + (pillW - bold.widthOfTextAtSize(pillText, 8.5)) / 2,
    y: pillY + 7.5,
    size: 8.5,
    font: bold,
    color: vStyle.fg,
  });

  // 2. Invoice Summary Card
  let cursorY = headerY - 18;
  const summaryH = 128;
  const summaryY = cursorY - summaryH;
  page.drawRectangle({
    x: marginX,
    y: summaryY,
    width: contentW,
    height: summaryH,
    color: cardBg,
    borderColor: borderLight,
    borderWidth: 0.8,
  });

  page.drawText(toWinAnsiSafe(de ? 'GEPRÜFTER BELEG' : 'INSPECTED DOCUMENT'), {
    x: marginX + 12,
    y: cursorY - 16,
    size: 8,
    font: bold,
    color: emeraldDeep,
  });

  const leftColX = marginX + 12;
  const leftValX = marginX + 112;
  const rightColX = marginX + 252;
  const rightValX = marginX + 332;
  const leftRows: Array<[string, string]> = [
    [de ? 'Rechnungsnr.:' : 'Invoice No.:', receipt.document.invoiceNumber],
    [de ? 'Belegart (BT-3):' : 'Doc Type (BT-3):', receipt.document.invoiceTypeCode],
    [de ? 'Belegdatum:' : 'Issue Date:', receipt.document.issueDate],
    [de ? 'Eingangsformat:' : 'Source Format:', receipt.document.sourceFormat],
    [de ? 'Brutto (BT-112):' : 'Gross (BT-112):', `${receipt.document.grossFormatted} ${receipt.document.currency}`],
    [de ? 'Zahlbetrag (BT-115):' : 'Due (BT-115):', `${receipt.document.duePayableFormatted} ${receipt.document.currency}`],
  ];

  let rowY = cursorY - 34;
  for (const [k, v] of leftRows) {
    page.drawText(toWinAnsiSafe(k), { x: leftColX, y: rowY, size: 8, font, color: inkMuted });
    page.drawText(clipText(v, bold, 8, 136), { x: leftValX, y: rowY, size: 8, font: bold, color: inkDark });
    rowY -= 15.5;
  }

  // Right column: Cryptographic fingerprints & standards
  const drawHashPair = (label: string, hash: string, topY: number) => {
    page.drawText(toWinAnsiSafe(label), { x: rightColX, y: topY, size: 7.5, font: bold, color: inkMuted });
    page.drawText(toWinAnsiSafe(hash.slice(0, 32)), { x: rightValX, y: topY, size: 7.2, font: mono, color: inkDark });
    if (hash.length > 32) {
      page.drawText(toWinAnsiSafe(hash.slice(32, 64)), { x: rightValX, y: topY - 9.5, size: 7.2, font: mono, color: inkDark });
    }
  };
  drawHashPair(de ? 'Datei SHA-256:' : 'File SHA-256:', receipt.document.fileSha256, cursorY - 34);
  drawHashPair(
    'XML SHA-256:',
    receipt.document.embeddedXmlSha256 ?? receipt.document.fileSha256,
    cursorY - 62
  );
  page.drawText(toWinAnsiSafe('IBAN SHA-256:'), { x: rightColX, y: cursorY - 90, size: 7.5, font: bold, color: inkMuted });
  page.drawText(
    toWinAnsiSafe(receipt.document.sellerIbanSha256Prefix ? `${receipt.document.sellerIbanSha256Prefix}...` : '-'),
    { x: rightValX, y: cursorY - 90, size: 7.5, font: mono, color: inkDark }
  );
  page.drawText(toWinAnsiSafe(de ? 'Prüfregeln:' : 'Standards:'), { x: rightColX, y: cursorY - 108, size: 7.5, font: bold, color: inkMuted });
  page.drawText(clipText(receipt.standards.join(' · '), font, 7.0, 174), {
    x: rightValX,
    y: cursorY - 108,
    size: 7.0,
    font,
    color: inkDark,
  });

  // 3. Individual Checks Section
  cursorY = summaryY - 18;
  const checkSummaryLine = de
    ? `EINZELPRÜFUNGEN (${receipt.checks.passed} bestanden · ${receipt.checks.warned} Hinweise · ${receipt.checks.failed} Fehler)`
    : `INDIVIDUAL CHECKS (${receipt.checks.passed} passed · ${receipt.checks.warned} warnings · ${receipt.checks.failed} failed)`;
  page.drawText(toWinAnsiSafe(checkSummaryLine), {
    x: marginX,
    y: cursorY,
    size: 8.5,
    font: bold,
    color: emeraldDeep,
  });
  cursorY -= 8;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: marginX + contentW, y: cursorY },
    thickness: 0.8,
    color: borderLight,
  });

  const rows = resolveChecksForPdf(receipt, options.checks);
  const allowTwoLines = rows.length <= 10;
  const maxVisibleRows = allowTwoLines ? 10 : 14;
  const visibleRows = rows.length > maxVisibleRows ? rows.slice(0, maxVisibleRows - 1) : rows;
  const hiddenCount = rows.length - visibleRows.length;

  cursorY -= 15;
  for (const row of visibleRows) {
    const st = row.status.toUpperCase();
    const statusColor =
      st === 'PASS'
        ? rgb(0.06, 0.45, 0.28)
        : st === 'WARN'
          ? rgb(0.68, 0.44, 0.04)
          : st === 'FAIL'
            ? rgb(0.72, 0.11, 0.11)
            : inkMuted;

    page.drawText(toWinAnsiSafe(`[${st}]`), {
      x: marginX,
      y: cursorY,
      size: 7.5,
      font: bold,
      color: statusColor,
    });
    page.drawText(clipText(row.code, mono, 7.1, 118), {
      x: marginX + 40,
      y: cursorY,
      size: 7.1,
      font: mono,
      color: inkMuted,
    });
    const desc = row.detail && row.detail !== row.title ? `${row.title}: ${row.detail}` : row.title;
    const descLines = wrapLines(desc, font, 7.5, contentW - 166, allowTwoLines ? 2 : 1);
    page.drawText(descLines[0], {
      x: marginX + 164,
      y: cursorY,
      size: 7.5,
      font,
      color: inkDark,
    });
    if (descLines[1]) {
      page.drawText(descLines[1], {
        x: marginX + 164,
        y: cursorY - 9.5,
        size: 7.4,
        font,
        color: inkMuted,
      });
    }

    const stepH = descLines.length > 1 ? 26 : 17.5;
    cursorY -= stepH;
    page.drawLine({
      start: { x: marginX, y: cursorY + 11 },
      end: { x: marginX + contentW, y: cursorY + 11 },
      thickness: 0.35,
      color: rgb(0.91, 0.93, 0.92),
    });
  }

  if (hiddenCount > 0) {
    page.drawText(
      toWinAnsiSafe(
        de
          ? `+ ${hiddenCount} weitere Einzelprüfungen vollständig im eingebetteten ${embeddedReceiptFilename} enthalten.`
          : `+ ${hiddenCount} additional checks included in embedded ${embeddedReceiptFilename}.`
      ),
      { x: marginX, y: cursorY, size: 7.5, font, color: inkMuted }
    );
  }

  // 4. Cryptographic Proof + Scannable Vector QR Block (fixed anchor above footer)
  const proofBoxY = 112;
  const proofBoxH = 152;
  page.drawRectangle({
    x: marginX,
    y: proofBoxY,
    width: contentW,
    height: proofBoxH,
    color: cardBg,
    borderColor: emeraldDeep,
    borderWidth: 1,
  });
  page.drawRectangle({
    x: marginX,
    y: proofBoxY + proofBoxH - 22,
    width: contentW,
    height: 22,
    color: emeraldDeep,
  });
  page.drawText(
    toWinAnsiSafe(
      de
        ? 'KRYPTOGRAFISCHER ED25519-PRÜFNACHWEIS & QR-GEGENPRÜFUNG'
        : 'CRYPTOGRAPHIC ED25519 RECEIPT & QR VERIFICATION'
    ),
    { x: marginX + 12, y: proofBoxY + proofBoxH - 14.5, size: 8, font: bold, color: rgb(1, 1, 1) }
  );

  // Vector QR code on right side of proof card (104 x 104 pt with 4-module white quiet zone)
  const qrSize = 102;
  const qrX = marginX + contentW - qrSize - 14;
  const qrY = proofBoxY + 21;
  drawQrCodeVector(page, qrUrl, qrX, qrY, qrSize);
  const qrCaption = toWinAnsiSafe(de ? 'Scannen zum Gegenprüfen' : 'Scan to verify online');
  page.drawText(qrCaption, {
    x: qrX + (qrSize - bold.widthOfTextAtSize(qrCaption, 6.8)) / 2,
    y: proofBoxY + 9,
    size: 6.8,
    font: bold,
    color: emeraldDeep,
  });

  // Cryptographic metadata on left side of proof card
  const metaMaxW = qrX - (marginX + 12) - 14;
  let metaY = proofBoxY + proofBoxH - 38;
  const metaLines: Array<[string, string, boolean]> = [
    ['Issuer:', `${receipt.issuer}  |  Key ID (kid): ${receipt.signature.kid}  |  Alg: ${receipt.signature.alg}`, true],
    ['Payload SHA-256:', receipt.signature.payloadSha256, true],
    ['JWKS (Public Key):', receipt.jwksUrl, true],
    [de ? 'Online-Prüfung:' : 'Verify URL:', qrUrl, true],
    [
      de ? 'PDF-Anhang:' : 'Embedded JSON:',
      de
        ? `${embeddedReceiptFilename} (direkt in diesem PDF eingebettet, offline verifizierbar)`
        : `${embeddedReceiptFilename} (embedded inside this PDF for offline verification)`,
      false,
    ],
  ];

  for (const [label, value, useMono] of metaLines) {
    page.drawText(toWinAnsiSafe(label), { x: marginX + 12, y: metaY, size: 7.2, font: bold, color: inkMuted });
    const valFont = useMono ? mono : font;
    page.drawText(clipText(value, valFont, 7.0, metaMaxW), {
      x: marginX + 12,
      y: metaY - 9.5,
      size: 7.0,
      font: valFont,
      color: inkDark,
    });
    metaY -= 22.5;
  }

  // 5. Legal Scope & § 5a UWG / eIDAS Notice Footer
  const footerTopY = 92;
  page.drawLine({
    start: { x: marginX, y: footerTopY + 8 },
    end: { x: marginX + contentW, y: footerTopY + 8 },
    thickness: 0.6,
    color: borderLight,
  });
  const legalLines = wrapLines(receipt.legalNotice, font, 7.2, contentW, 3);
  let ly = footerTopY - 3;
  for (const line of legalLines) {
    page.drawText(line, { x: marginX, y: ly, size: 7.2, font, color: inkMuted });
    ly -= 10;
  }
  page.drawText(
    toWinAnsiSafe(
      de
        ? `Offene Prüfkriterien: ${receipt.criteriaUrl}  |  Zustandslos im Arbeitsspeicher geprüft (keine Dateispeicherung; GoBD-Archivierung erfolgt beim Empfänger).`
        : `Open criteria: ${receipt.criteriaUrl}  |  Verified statelessly in memory (no server file storage; statutory archiving stays with the recipient).`
    ),
    { x: marginX, y: ly - 4, size: 6.9, font, color: inkMuted }
  );

  // Embed canonical signed receipt JSON directly inside the PDF for machine/offline verification
  const receiptJsonBytes = new TextEncoder().encode(JSON.stringify(receipt, null, 2));
  await pdf.attach(receiptJsonBytes, embeddedReceiptFilename, {
    mimeType: 'application/json',
    description: `${brandName} Ed25519 Signed Verification Receipt (${receipt.receiptId})`,
    creationDate: new Date(receipt.issuedAt),
    modificationDate: new Date(receipt.issuedAt),
  });

  const pdfBytes = await pdf.save();
  const safeId = receipt.receiptId.replace(/[^A-Za-z0-9._-]+/g, '_') || 'openbeleg';

  return {
    pdfBytes,
    filename: `${safeId}-pruefbericht.pdf`,
    qrUrl,
    embeddedReceiptFilename,
  };
}

/**
 * Extracts the embedded `openbeleg-receipt.json` attachment from an OpenBeleg / OpenPO
 * PDF verification report so recipients can verify a PDF Prüfbericht offline or via API.
 */
export async function extractEmbeddedReceiptFromPdf(
  pdfBytes: Uint8Array
): Promise<OpenBelegVerificationReceipt | null> {
  const MAX_RECEIPT_JSON_BYTES = 256 * 1024;
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const namesDict = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    if (!namesDict) return null;
    const efDict = namesDict.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
    if (!efDict) return null;
    const namesArr = efDict.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (!namesArr) return null;

    for (let i = 0; i + 1 < namesArr.size(); i += 2) {
      const keyObj = namesArr.lookup(i);
      const rawName =
        keyObj instanceof PDFString || keyObj instanceof PDFHexString ? keyObj.decodeText() : '';
      const fileSpec = namesArr.lookupMaybe(i + 1, PDFDict);
      if (!fileSpec) continue;

      const ufObj = fileSpec.lookup(PDFName.of('UF')) ?? fileSpec.lookup(PDFName.of('F'));
      const fileName =
        ufObj instanceof PDFString || ufObj instanceof PDFHexString ? ufObj.decodeText() : rawName;
      if (!fileName.toLowerCase().endsWith('.json')) continue;

      const ef = fileSpec.lookupMaybe(PDFName.of('EF'), PDFDict);
      if (!ef) continue;
      const stream = ef.lookup(PDFName.of('UF')) ?? ef.lookup(PDFName.of('F'));
      if (!(stream instanceof PDFRawStream)) continue;

      const decoded = decodePDFRawStream(stream).decode();
      if (decoded.byteLength === 0 || decoded.byteLength > MAX_RECEIPT_JSON_BYTES) continue;

      const parsed = JSON.parse(new TextDecoder('utf-8').decode(decoded)) as Partial<OpenBelegVerificationReceipt>;
      if (parsed && parsed.schema === 'openbeleg.receipt.v1' && parsed.signature) {
        return parsed as OpenBelegVerificationReceipt;
      }
    }
    return null;
  } catch {
    return null;
  }
}
