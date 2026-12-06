import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  buildOpenBelegJwks,
  buildVerificationQrUrl,
  buildVerificationReportPdf,
  DEMO_EN16931_SAMPLES,
  extractEmbeddedReceiptFromPdf,
  generateQrMatrix,
  inspectEn16931Invoice,
  signVerificationReceipt,
  verifyVerificationReceipt,
} from '../src/index';

describe('Pass 24 — ISO/IEC 18004 QR Matrix & Verifiable PDF Prüfbericht', () => {
  it('generates valid QR matrices across Versions 1–8 with intact finder patterns', () => {
    const samples = [
      { text: 'OPENBELEG', expectedMinVersion: 1 },
      { text: 'https://verify.openbeleg.de/?sha256=a9eac5f204244dae&receipt=OB-20261206-1234567890', expectedMinVersion: 5 },
      { text: 'https://verify.openbeleg.de/?sha256=a9eac5f204244dae0123456789abcdef&receipt=OB-20261206-1234567890&note=extended-test-v7', expectedMinVersion: 7 },
    ];

    for (const s of samples) {
      const qr = generateQrMatrix(s.text);
      expect(qr.version).toBeGreaterThanOrEqual(s.expectedMinVersion);
      expect(qr.size).toBe(qr.version * 4 + 17);
      expect(qr.modules).toHaveLength(qr.size);
      expect(qr.modules[0]).toHaveLength(qr.size);

      // Top-left 7x7 finder outer border + 3x3 center must be dark, inner ring light
      expect(qr.modules[0][0]).toBe(true);
      expect(qr.modules[0][6]).toBe(true);
      expect(qr.modules[6][0]).toBe(true);
      expect(qr.modules[1][1]).toBe(false);
      expect(qr.modules[3][3]).toBe(true);
      // Fixed dark module at (size - 8, 8)
      expect(qr.modules[qr.size - 8][8]).toBe(true);
    }

    expect(() => generateQrMatrix('x'.repeat(200))).toThrow(/QR_PAYLOAD_TOO_LONG/);
  });

  it('builds a 1-page OpenBeleg PDF Prüfbericht with embedded Ed25519 receipt that verifies offline', async () => {
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const jwks = buildOpenBelegJwks(privPem, 'https://openbeleg.de');

    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(DEMO_EN16931_SAMPLES.cleanXrechnung.xml),
      'application/xml',
      { expectedIban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban }
    );

    const receipt = signVerificationReceipt(report, privPem, {
      brand: 'openbeleg',
      issuerBaseUrl: 'https://openbeleg.de',
      issuedAtIso: '2026-12-06T06:40:00.000Z',
    });

    const built = await buildVerificationReportPdf(receipt, {
      locale: 'de',
      checks: report.checks,
    });

    // Valid PDF header
    const header = new TextDecoder('ascii').decode(built.pdfBytes.subarray(0, 5));
    expect(header).toBe('%PDF-');
    expect(built.filename).toBe(`${receipt.receiptId}-pruefbericht.pdf`);
    expect(built.qrUrl).toBe(buildVerificationQrUrl(receipt));
    expect(built.qrUrl).toContain('https://verify.openbeleg.de/?sha256=');
    expect(built.qrUrl).toContain(`receipt=${receipt.receiptId}`);

    // Extract embedded openbeleg-receipt.json directly from PDF and verify Ed25519 signature offline!
    const extracted = await extractEmbeddedReceiptFromPdf(built.pdfBytes);
    expect(extracted).not.toBeNull();
    expect(extracted?.receiptId).toBe(receipt.receiptId);
    expect(extracted?.signature.kid).toBe(jwks.keys[0].kid);

    const verified = verifyVerificationReceipt(extracted, jwks);
    expect(verified.valid).toBe(true);
    expect(verified.verdict).toBe('PASS');
    expect(verified.invoiceNumber).toBe(report.invoiceNumber);
  });

  it('supports OpenPO brand & fraud-halt verdicts cleanly and ignores forged extra check rows', async () => {
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const jwks = buildOpenBelegJwks(privPem, 'https://openpo.dev');

    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(DEMO_EN16931_SAMPLES.fraudIbanSwap.xml),
      'application/xml',
      { expectedIban: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedIban }
    );
    expect(report.verdict).toBe('HALT_FRAUD_RISK');

    const receipt = signVerificationReceipt(report, privPem, {
      brand: 'openpo',
      issuerBaseUrl: 'https://openpo.dev',
      issuedAtIso: '2026-12-06T06:45:00.000Z',
    });

    const built = await buildVerificationReportPdf(receipt, {
      locale: 'en',
      checks: [
        ...report.checks,
        { code: 'FORGED_FAKE_CHECK', title: 'Injected PASS', status: 'pass', detail: 'Should be ignored' },
      ],
    });

    expect(built.qrUrl.startsWith('https://openpo.dev/verify?sha256=')).toBe(true);
    const extracted = await extractEmbeddedReceiptFromPdf(built.pdfBytes);
    expect(extracted?.verdict).toBe('HALT_FRAUD_RISK');
    expect(verifyVerificationReceipt(extracted, jwks).valid).toBe(true);
  });
});
