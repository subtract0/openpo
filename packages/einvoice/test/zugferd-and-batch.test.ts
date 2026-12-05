import { describe, expect, it } from 'vitest';
import { buildXRechnungCiiXml, validateXRechnungInput } from '../src/generator';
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
});
