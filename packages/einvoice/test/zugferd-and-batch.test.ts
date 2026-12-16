import { describe, expect, it } from 'vitest';
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFPage,
  PDFRawStream,
  PDFString,
  StandardFonts,
} from 'pdf-lib';
import {
  buildXRechnungCiiXml,
  computeSkontoAmounts,
  formatSkontoBrDe18,
  validateXRechnungInput,
} from '../src/generator';
import { buildZugferdHybridPdf } from '../src/zugferd';
import { inspectEn16931Invoice } from '../src/inspector';
import { verifyInvoiceLocally } from '../src/verifier';
import { renderBatchHtmlReport, verifyInvoiceBatchLocally } from '../src/batch';

const sampleBase = {
  invoiceNumber: 'MUSTER-2027-019',
  issueDateIso: '2027-01-18',
  poNumber: 'PO-2027-019',
  buyerReference: 'PO-2027-019',
  sellerName: 'Müller & Söhne GmbH & Co. KG',
  sellerVatId: 'DE298765432',
  sellerIban: 'DE89370400440532013000',
  sellerContactName: 'Buchhaltung',
  sellerContactPhone: '+49 30 000000',
  sellerEmail: 'rechnung@example.test',
  sellerAddress: { street: 'Musterweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
  buyerName: 'Nordlicht Handel GmbH',
  buyerEmail: 'einkauf@example.test',
  buyerAddress: { street: 'Friedrichstr. 100', postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
  currency: 'EUR',
  lines: [
    {
      poLineNumber: 1,
      sku: 'SRV-01',
      description: 'Wartung & Montage — Schlussrechnung',
      qtyMicro: '1000000',
      unitPriceMinor: '10000',
      vatRateBps: 1900,
    },
  ],
};

// Read actual page text, independent of the digest in metadata, URLs or the XML attachment.
function pageText(page: PDFPage): string[] {
  const streams = page.node.Contents();
  if (!(streams instanceof PDFArray)) throw new Error('Expected page content streams');
  return streams.asArray().flatMap((_, index) => {
    const raw = streams.lookup(index, PDFRawStream);
    const content = Buffer.from(decodePDFRawStream(raw).decode()).toString('latin1');
    return Array.from(content.matchAll(/<([a-f0-9]+)> Tj/gi), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
  });
}

function pageLinks(page: PDFPage): string[] {
  const links = page.node.Annots();
  if (!links) return [];
  return links.asArray().map((_, index) => {
    const action = links.lookup(index, PDFDict).lookup(PDFName.of('A'), PDFDict);
    return action.lookup(PDFName.of('URI'), PDFString).decodeText();
  });
}

describe('ZUGFeRD invoice imprint', () => {
  it.each([
    { brand: 'openbeleg', locale: 'de', host: 'openbeleg.de', path: 'kriterien', query: '' },
    { brand: 'openpo', locale: 'en', host: 'openpo.dev', path: 'trust', query: '?lang=en' },
  ] as const)('prints the full embedded digest as one text run for $brand', async ({ brand, locale, host, path, query }) => {
    const pdf = await buildZugferdHybridPdf(sampleBase, { brand, locale });
    const [page] = (await PDFDocument.load(pdf.pdfBytes)).getPages();
    const report = await inspectEn16931Invoice(pdf.pdfBytes, 'application/pdf');
    const text = pageText(page);
    expect(text.filter((line) => /^[0-9a-f]{64}$/.test(line))).toEqual([report.embeddedXmlSha256]);
    expect(text.join(' ')).not.toContain('Made with');
    expect(pageLinks(page)).toEqual([
      `https://${host}/verify${query}#sha256=${report.embeddedXmlSha256}`,
      `https://${host}/${path}${query}`,
    ]);
  });

  it('keeps both lines of a long tax notice inside the payment rule above the seal', async () => {
    const reason =
      'Umsatzsteuerbefreit gemäß § 19 UStG. Dies ist ein Test der mehrzeiligen Hinweise im Fußbereich der ' +
      'Rechnung mit besonders langer Beschreibung über zwei vollständige Textzeilen.';
    const pdf = await buildZugferdHybridPdf({
      ...sampleBase,
      sellerVatId: undefined,
      sellerTaxNumber: '12/345/67890',
      taxRegime: 'kleinunternehmer',
      vatExemptionReason: reason,
      lines: [{ ...sampleBase.lines[0], vatRateBps: 0 }],
    });
    const doc = await PDFDocument.load(pdf.pdfBytes);
    const text = pageText(doc.getPage(0));
    const label = 'Steuerhinweis (Kat. E / BT-120):';
    const start = text.findIndex((line) => line.startsWith(label));
    const lines = text.slice(start, start + 2);
    expect(lines.join(' ')).toBe(`${label} ${reason}`);
    for (const [index, line] of lines.entries()) {
      const face = await doc.embedFont(index === 0 ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
      const width = Array.from(line).reduce((sum, char) => sum + face.widthOfTextAtSize(char, 8.2), 0);
      expect(width).toBeLessThanOrEqual(547 - 48);
    }
  });

  it('keeps the complete checksum without branding or links in white-label PDFs', async () => {
    const pdf = await buildZugferdHybridPdf(sampleBase, { includeOpenPoMark: false });
    const [page] = (await PDFDocument.load(pdf.pdfBytes)).getPages();
    const text = pageText(page);
    expect(text).toContain(pdf.xmlSha256);
    expect(text.join(' ')).not.toMatch(/OpenPO|OpenBeleg/i);
    expect(pageLinks(page)).toEqual([]);
  });
});


describe('Pass 18: Type 384 Rechnungskorrektur, ZUGFeRD Hybrid PDF & Batch Verifier', () => {
  it('generates and round-trips Type 384 corrected invoice with mandatory BT-25 reference', async () => {
    const missingRef = validateXRechnungInput({ ...sampleBase, invoiceNumber: 'KORR-001', documentType: '384' });
    expect(missingRef.ok).toBe(false);
    expect(missingRef.issues.some((i) => i.btCode === 'BT-25')).toBe(true);

    const built = buildXRechnungCiiXml({
      ...sampleBase,
      invoiceNumber: 'KORR-001',
      documentType: '384',
      precedingInvoiceNumber: 'MUSTER-2027-019',
    });
    expect(built.invoiceTypeCode).toBe('384');
    expect(built.xml).toContain('<ram:TypeCode>384</ram:TypeCode>');
    expect(built.xml).toContain('<ram:IssuerAssignedID>MUSTER-2027-019</ram:IssuerAssignedID>');

    const verified = await verifyInvoiceLocally(Buffer.from(built.xml), 'application/xml', {
      approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
    });
    expect(verified.decision).toBe('HOLD_FOR_REVIEW');
    expect(verified.payableMinor).toBe('0');
    expect(verified.findings.some((f) => f.code === 'CORRECTED_INVOICE_RECONCILIATION_REQUIRED')).toBe(true);
  });

  it('builds a readable ZUGFeRD Hybrid PDF with embedded factur-x.xml that round-trips cleanly', async () => {
    const hybrid = await buildZugferdHybridPdf({ ...sampleBase, prepaidMinor: '10000' }, { locale: 'de' });
    expect(Buffer.from(hybrid.pdfBytes.slice(0, 4)).toString('ascii')).toBe('%PDF');
    expect(hybrid.filename).toBe('MUSTER-2027-019-zugferd.pdf');
    expect(hybrid.xmlSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(hybrid.totals.duePayableFormatted).toBe('19.00');

    // White-label toggle produces smaller PDF without OpenPO seal while preserving exact XML SHA-256
    const whiteLabel = await buildZugferdHybridPdf(
      { ...sampleBase, prepaidMinor: '10000' },
      { locale: 'de', includeOpenPoMark: false }
    );
    expect(whiteLabel.xmlSha256).toBe(hybrid.xmlSha256);
    expect(whiteLabel.pdfBytes.byteLength).toBeLessThan(hybrid.pdfBytes.byteLength);

    const report = await inspectEn16931Invoice(hybrid.pdfBytes, 'application/pdf', {
      expectedIban: 'DE89370400440532013000',
      expectedPoNumber: 'PO-2027-019',
      expectedNetEur: '100.00',
    });
    expect(report.verdict).toBe('PASS');
    expect(report.embeddedXmlSha256).toBe(hybrid.xmlSha256);
    expect(report.totals.prepaidFormatted).toBe('100.00');
    expect(report.totals.duePayableFormatted).toBe('19.00');
    expect(report.lines[0].description).toBe('Wartung & Montage — Schlussrechnung');
  });

  it('wraps long German descriptions cleanly in ZUGFeRD PDF without losing umlauts or XML fidelity', async () => {
    const longDesc =
      'Jährliche Sicherheitsprüfung, Ölwechsel, Dichtungsprüfung & Abnahmeprotokoll für Produktionsanlage Süd gemäß Wartungsvertrag';
    const hybrid = await buildZugferdHybridPdf(
      {
        ...sampleBase,
        lines: [{ ...sampleBase.lines[0], description: longDesc }],
      },
      { locale: 'de' }
    );
    const report = await inspectEn16931Invoice(hybrid.pdfBytes, 'application/pdf', {
      expectedIban: 'DE89370400440532013000',
    });
    expect(report.verdict).toBe('PASS');
    expect(report.embeddedXmlSha256).toBe(hybrid.xmlSha256);
    expect(report.lines[0].description).toBe(longDesc);
  });

  it('verifies a mixed folder batch locally and renders a safe HTML audit report', async () => {
    const okPdf = await buildZugferdHybridPdf({ ...sampleBase, prepaidMinor: '10000' });
    const fraudXml = buildXRechnungCiiXml({
      ...sampleBase,
      invoiceNumber: 'FRAUD-001',
      sellerIban: 'DE02500105170137075030',
    });
    const corrXml = buildXRechnungCiiXml({
      ...sampleBase,
      invoiceNumber: 'KORR-001',
      documentType: '384',
      precedingInvoiceNumber: 'MUSTER-2027-019',
    });

    const batch = await verifyInvoiceBatchLocally(
      [
        { filename: okPdf.filename, bytes: okPdf.pdfBytes, mimeType: 'application/pdf' },
        { filename: fraudXml.filename, bytes: Buffer.from(fraudXml.xml), mimeType: 'application/xml' },
        { filename: corrXml.filename, bytes: Buffer.from(corrXml.xml), mimeType: 'application/xml' },
      ],
      {
        vendorsByVatId: {
          DE298765432: { status: 'approved', vatId: 'DE298765432', iban: 'DE89370400440532013000' },
        },
        ordersByPoNumber: {
          'PO-2027-019': {
            poNumber: 'PO-2027-019',
            currency: 'EUR',
            lines: [
              {
                lineNumber: 1,
                sku: 'SRV-01',
                qtyOrderedMicro: '1000000',
                qtyReceivedMicro: '1000000',
                unitPriceMinor: '10000',
              },
            ],
          },
        },
      }
    );

    expect(batch.totals.fileCount).toBe(3);
    expect(batch.totals.approvedCount).toBe(1);
    expect(batch.totals.fraudCount).toBe(1);
    expect(batch.totals.holdCount).toBe(1);
    expect(batch.totals.approvedPayableByCurrency.EUR.formatted).toBe('19.00');

    const html = renderBatchHtmlReport(batch, 'de');
    expect(html).toContain('Lokaler Rechnungsprüfbericht');
    expect(html).toContain('19.00 EUR');
    expect(html).toContain('CRITICAL_IBAN_MISMATCH');
    expect(html).not.toContain('DE89370400440532013000');
  });

  it('paginates multi-line ZUGFeRD Hybrid PDFs across multiple A4 pages without truncating lines', async () => {
    const manyLines = Array.from({ length: 24 }, (_, idx) => ({
      poLineNumber: idx + 1,
      sku: `POS-${String(idx + 1).padStart(2, '0')}`,
      description: `Wartungspaket Position ${idx + 1} — Prüfung, Dichtung & Abnahme`,
      uomCode: idx % 2 === 0 ? 'HUR' : 'C62',
      qtyMicro: '2000000',
      unitPriceMinor: '5000', // 50.00 x 2 = 100.00 net per line -> 2400.00 net / 2856.00 gross
      vatRateBps: 1900,
    }));

    const hybrid = await buildZugferdHybridPdf(
      {
        ...sampleBase,
        invoiceNumber: 'MULTI-2027-024',
        paymentTermsDays: 30,
        skontoDays: 10,
        skontoPercent: 2,
        lines: manyLines,
      },
      { locale: 'de' }
    );

    expect(hybrid.pageCount).toBeGreaterThanOrEqual(2);
    const loadedPdf = await PDFDocument.load(hybrid.pdfBytes);
    expect(loadedPdf.getPageCount()).toBe(hybrid.pageCount);
    const pages = loadedPdf.getPages();
    expect(pages.slice(0, -1).flatMap(pageText)).not.toContain(hybrid.xmlSha256);
    expect(pages.slice(0, -1).flatMap(pageLinks)).toEqual([]);
    expect(pageText(pages[pages.length - 1])).toContain(hybrid.xmlSha256);
    expect(Buffer.from(hybrid.pdfBytes).toString('latin1')).not.toContain('weitere Positionen');

    const report = await inspectEn16931Invoice(hybrid.pdfBytes, 'application/pdf', {
      expectedIban: 'DE89370400440532013000',
      expectedPoNumber: 'PO-2027-019',
      expectedNetEur: '2400.00',
    });
    expect(report.verdict).toBe('PASS');
    expect(report.lineCount).toBe(24);
    expect(report.totals.grossFormatted).toBe('2856.00');
    expect(report.embeddedXmlSha256).toBe(hybrid.xmlSha256);
  });

  it('validates and emits XRechnung 3.0 BR-DE-18 Skonto directives with exact BigInt discount math', () => {
    const missingPct = validateXRechnungInput({ ...sampleBase, skontoDays: 10 });
    expect(missingPct.ok).toBe(false);
    expect(missingPct.issues.some((i) => i.rule === 'BR-DE-18' && i.field === 'skontoPercent')).toBe(true);

    const tooLong = validateXRechnungInput({
      ...sampleBase,
      paymentTermsDays: 14,
      skontoDays: 20,
      skontoPercent: 2,
    });
    expect(tooLong.ok).toBe(false);
    expect(tooLong.issues.some((i) => i.code === 'INVALID_SKONTO_DAYS')).toBe(true);

    expect(formatSkontoBrDe18(10, 2)).toBe('#SKONTO#TAGE=10#PROZENT=2.00#');
    expect(computeSkontoAmounts(11900n, 2)).toEqual({
      discountMinor: 238n,
      payableWithSkontoMinor: 11662n,
    });

    const built = buildXRechnungCiiXml({
      ...sampleBase,
      paymentTermsDays: 30,
      skontoDays: 10,
      skontoPercent: 2.5,
    });
    expect(built.xml).toContain('<ram:Description>#SKONTO#TAGE=10#PROZENT=2.50#\nNet 30 days</ram:Description>');
  });
});
