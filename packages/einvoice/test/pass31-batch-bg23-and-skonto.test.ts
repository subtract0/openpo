import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  buildXRechnungCiiXml,
  renderBatchHtmlReport,
  verifyInvoiceBatchLocally,
  verifyInvoiceLocally,
} from '../src/index';

const execFileAsync = promisify(execFile);

const DE_ADDR = {
  street: 'Atelierstr. 8',
  postalCode: '10115',
  city: 'Berlin',
  countryCode: 'DE',
};

const AT_ADDR = {
  street: 'Ringstr. 14',
  postalCode: '1010',
  city: 'Wien',
  countryCode: 'AT',
};

describe('Pass 31: BG-23 Compliance Parity & BR-DE-18 Skonto in 3-Way Verifier, Batch Audit & CLI', () => {
  it('enforces BR-E-10 & BR-AE-02 in verifyInvoiceLocally and matches Kleinunternehmer via BT-32', async () => {
    const kuOk = buildXRechnungCiiXml({
      invoiceNumber: 'KU-V-01',
      buyerReference: 'REF-KU-01',
      taxRegime: 'kleinunternehmer',
      skontoDays: 10,
      skontoPercent: 2,
      sellerName: 'Studio Beispiel Design',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'studio@example.test',
      sellerContactName: 'Alex Beispiel',
      sellerContactPhone: '+49 30 000001',
      sellerAddress: DE_ADDR,
      buyerName: 'Nordlicht GmbH',
      buyerEmail: 'ap@example.test',
      buyerAddress: DE_ADDR,
      currency: 'EUR',
      lines: [{ description: 'Design (§ 19 UStG)', qtyMicro: '5000000', unitPriceMinor: '9500', vatRateBps: 0 }],
    });

    const okRes = await verifyInvoiceLocally(Buffer.from(kuOk.xml, 'utf8'), 'application/xml', {
      approvedVendor: { status: 'approved', vatId: '12/345/67890', iban: 'DE89370400440532013000' },
    });
    expect(okRes.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(okRes.payableFormatted).toBe('475.00');
    expect(okRes.invoice.sellerVatId).toBeNull();
    expect(okRes.invoice.sellerTaxNumber).toBe('12/345/67890');
    expect(okRes.invoice.vatBreakdown[0]?.categoryCode).toBe('E');
    expect(okRes.invoice.skontoTerms[0]?.payableWithSkontoFormatted).toBe('465.50');
    expect(okRes.findings.some((f) => f.code === 'VAT_EXEMPTION_AND_REGIME' && f.severity === 'pass')).toBe(true);
    expect(okRes.findings.some((f) => f.code === 'BR_DE_18_SKONTO' && f.severity === 'pass')).toBe(true);
    expect(okRes.findings.some((f) => f.code === 'VENDOR_VAT_VERIFIED' && f.severity === 'pass')).toBe(true);

    // Tamper Kleinunternehmer XML: remove BT-120 exemption reason -> MUST REJECT_COMPLIANCE with payable 0.00
    const kuMissingBt120 = kuOk.xml.replace(/<ram:ExemptionReason>[^<]*<\/ram:ExemptionReason>/g, '');
    const badKu = await verifyInvoiceLocally(Buffer.from(kuMissingBt120, 'utf8'), 'application/xml');
    expect(badKu.decision).toBe('REJECT_COMPLIANCE');
    expect(badKu.payableMinor).toBe('0');
    expect(badKu.findings.some((f) => f.code === 'VAT_EXEMPTION_AND_REGIME' && f.severity === 'fail' && f.message.includes('BR-E-10'))).toBe(true);

    // Reverse Charge valid vs missing buyer VAT ID (BR-AE-02)
    const rcOk = buildXRechnungCiiXml({
      invoiceNumber: 'RC-V-01',
      buyerReference: 'PO-EU-01',
      taxRegime: 'reverse_charge',
      sellerName: 'Müller & Söhne GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'rechnung@example.test',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 000000',
      sellerAddress: DE_ADDR,
      buyerName: 'Alpenwerk Handel GmbH',
      buyerVatId: 'ATU12345678',
      buyerEmail: 'ap@alpenwerk.example',
      buyerAddress: AT_ADDR,
      currency: 'EUR',
      lines: [{ description: 'EU Beratung', qtyMicro: '1000000', unitPriceMinor: '120000', vatRateBps: 0 }],
    });

    const rcOkRes = await verifyInvoiceLocally(Buffer.from(rcOk.xml, 'utf8'), 'application/xml');
    expect(rcOkRes.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(rcOkRes.invoice.buyerVatId).toBe('ATU12345678');

    const rcMissingBuyer = rcOk.xml.replace(
      /<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">ATU12345678<\/ram:ID><\/ram:SpecifiedTaxRegistration>/,
      ''
    );
    const badRc = await verifyInvoiceLocally(Buffer.from(rcMissingBuyer, 'utf8'), 'application/xml');
    expect(badRc.decision).toBe('REJECT_COMPLIANCE');
    expect(badRc.payableMinor).toBe('0');
    expect(badRc.findings.some((f) => f.code === 'VAT_EXEMPTION_AND_REGIME' && f.severity === 'fail' && f.message.includes('BR-AE-02'))).toBe(true);
  });

  it('renders brand-aware OpenBeleg HTML batch reports with Kat. E/AE, BT-32/BT-48, Skonto & CLI parity', async () => {
    const kuOk = buildXRechnungCiiXml({
      invoiceNumber: 'KU-BATCH-01',
      buyerReference: 'REF-B-01',
      taxRegime: 'kleinunternehmer',
      skontoDays: 10,
      skontoPercent: 2,
      sellerName: 'Studio Beispiel',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'studio@example.test',
      sellerContactName: 'Alex Beispiel',
      sellerContactPhone: '+49 30 000001',
      sellerAddress: DE_ADDR,
      buyerName: 'Nordlicht GmbH',
      buyerEmail: 'ap@example.test',
      buyerAddress: DE_ADDR,
      currency: 'EUR',
      lines: [{ description: 'Konzept', qtyMicro: '5000000', unitPriceMinor: '9500', vatRateBps: 0 }],
    });

    const rcOk = buildXRechnungCiiXml({
      invoiceNumber: 'RC-BATCH-02',
      buyerReference: 'PO-EU-02',
      taxRegime: 'reverse_charge',
      sellerName: 'Müller & Söhne GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'rechnung@example.test',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 000000',
      sellerAddress: DE_ADDR,
      buyerName: 'Alpenwerk Handel GmbH',
      buyerVatId: 'ATU12345678',
      buyerEmail: 'ap@alpenwerk.example',
      buyerAddress: AT_ADDR,
      currency: 'EUR',
      lines: [{ description: 'EU Beratung', qtyMicro: '1000000', unitPriceMinor: '120000', vatRateBps: 0 }],
    });

    const rcBroken = rcOk.xml.replace(
      /<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">ATU12345678<\/ram:ID><\/ram:SpecifiedTaxRegistration>/,
      ''
    );

    const batch = await verifyInvoiceBatchLocally(
      [
        { filename: '01-ku.xml', bytes: Buffer.from(kuOk.xml, 'utf8'), mimeType: 'application/xml' },
        { filename: '02-rc-ok.xml', bytes: Buffer.from(rcOk.xml, 'utf8'), mimeType: 'application/xml' },
        { filename: '03-rc-broken.xml', bytes: Buffer.from(rcBroken, 'utf8'), mimeType: 'application/xml' },
      ],
      {
        vendorsByVatId: {
          '12/345/67890': { status: 'approved', vatId: '12/345/67890', iban: 'DE89370400440532013000' },
          DE298765432: { status: 'approved', vatId: 'DE298765432', iban: 'DE89370400440532013000' },
        },
      }
    );

    expect(batch.totals.approvedCount).toBe(2);
    expect(batch.totals.complianceFailCount).toBe(1);
    expect(batch.totals.approvedPayableByCurrency.EUR.formatted).toBe('1675.00'); // 475 + 1200

    const html = renderBatchHtmlReport(batch, 'de', 'openbeleg');
    expect(html).toContain('<title>OpenBeleg · Lokaler Rechnungsprüfbericht</title>');
    expect(html).not.toContain('<title>OpenPO');
    expect(html).toContain('BT-32 12/345/67890');
    expect(html).toContain('BT-48 ATU12345678');
    expect(html).toContain('Kat. E');
    expect(html).toContain('Kat. AE · VATEX-EU-AE');
    expect(html).toContain('Skonto 2.00%/10d → 465.50 EUR');
    expect(html).toContain('BR-AE-02');
    expect(html).toContain('§ 5a UWG');

    // End-to-end CLI verify-batch --brand openbeleg check
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'openpo-p31-batch-'));
    try {
      await writeFile(path.join(tmpDir, '01-ku.xml'), kuOk.xml, 'utf8');
      await writeFile(path.join(tmpDir, '02-rc-broken.xml'), rcBroken, 'utf8');
      const outHtml = path.join(tmpDir, 'report.html');
      const cliJs = path.resolve(__dirname, '../dist/cli.js');
      let exitCode = 0;
      try {
        await execFileAsync('node', [cliJs, 'verify-batch', tmpDir, '--html', outHtml, '--brand', 'openbeleg']);
      } catch (err: unknown) {
        exitCode = (err as { code?: number }).code ?? 1;
      }
      expect(exitCode).toBe(2); // Compliance failure triggers non-zero exit code 2
      const rendered = await readFile(outHtml, 'utf8');
      expect(rendered).toContain('<title>OpenBeleg · Lokaler Rechnungsprüfbericht</title>');
      expect(rendered).toContain('Skonto 2.00%/10d → 465.50 EUR');
      expect(rendered).toContain('BR-AE-02');
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
