import { describe, expect, it } from 'vitest';
import {
  buildDemoZugferdPdfBytes,
  DEMO_EN16931_SAMPLES,
  DEMO_ZUGFERD_SAMPLE_META,
  inspectEn16931Invoice,
} from '@openpo/einvoice';
import { createPublicCheckerRouter } from '../src/routes/public-checker';

describe('Pass 11: Public EN 16931 & IBAN-Fraud Inspector', () => {
  it('passes a clean XRechnung 3.0 invoice with matching IBAN, PO, and BR-CO-10/13/15 math', async () => {
    const sample = DEMO_EN16931_SAMPLES.cleanXrechnung;
    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(sample.xml),
      sample.mimeType,
      {
        expectedIban: sample.expectedIban,
        expectedPoNumber: sample.expectedPoNumber,
        expectedNetEur: sample.expectedNetEur,
      }
    );

    expect(report.verdict).toBe('PASS');
    expect(report.fraudRisk).toBe(false);
    expect(report.sourceFormat).toBe('xrechnung_ubl');
    expect(report.totals.grossFormatted).toBe('2380.00');
    expect(report.gobdSummary.retentionYearsRequired).toBe(8);
    expect(report.checks.every((c) => c.status === 'pass')).toBe(true);
    // Ensure raw IBAN is never echoed anywhere in the serialized report
    expect(JSON.stringify(report)).not.toContain(sample.expectedIban);
  });

  it('halts a BEC IBAN-swap and price-inflation attack deterministically', async () => {
    const sample = DEMO_EN16931_SAMPLES.fraudIbanSwap;
    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(sample.xml),
      sample.mimeType,
      {
        expectedIban: sample.expectedIban,
        expectedPoNumber: sample.expectedPoNumber,
        expectedNetEur: sample.expectedNetEur,
      }
    );

    expect(report.verdict).toBe('HALT_FRAUD_RISK');
    expect(report.fraudRisk).toBe(true);
    const failedCodes = report.checks.filter((c) => c.status === 'fail').map((c) => c.code);
    expect(failedCodes).toContain('CRITICAL_IBAN_MISMATCH');
    expect(failedCodes).toContain('HEADER_NET_VARIANCE');
    expect(JSON.stringify(report)).not.toContain('DE02500105170137075030');
  });

  it('catches BR-CO-15 tampered gross math on CII/ZUGFeRD invoices', async () => {
    const sample = DEMO_EN16931_SAMPLES.mathTamperedCii;
    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(sample.xml),
      sample.mimeType,
      {
        expectedIban: sample.expectedIban,
        expectedPoNumber: sample.expectedPoNumber,
        expectedNetEur: sample.expectedNetEur,
      }
    );

    expect(report.verdict).toBe('FAIL_COMPLIANCE');
    expect(report.checks.find((c) => c.code === 'BR_CO_15_GROSS_MATH')?.status).toBe('fail');
  });

  it('serves POST /api/v1/public/inspect-einvoice via JSON & blocks XXE / oversized uploads', async () => {
    const app = createPublicCheckerRouter();

    const okRes = await app.request('http://localhost/api/v1/public/inspect-einvoice', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        xml: DEMO_EN16931_SAMPLES.fraudIbanSwap.xml,
        expectedIban: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedIban,
      }),
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { verdict: string; fraudRisk: boolean };
    expect(body.verdict).toBe('HALT_FRAUD_RISK');
    expect(body.fraudRisk).toBe(true);

    // XXE injection rejected with 422
    const xxeRes = await app.request('http://localhost/api/v1/public/inspect-einvoice', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        xml: '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><Invoice/>',
      }),
    });
    expect(xxeRes.status).toBe(422);

    // Oversized >2 MB payload rejected with 413
    const hugeRes = await app.request('http://localhost/api/v1/public/inspect-einvoice', {
      method: 'POST',
      headers: { 'content-type': 'application/xml' },
      body: 'A'.repeat(2 * 1024 * 1024 + 16),
    });
    expect(hugeRes.status).toBe(413);
  });

  it('builds and deterministically verifies a real ZUGFeRD 2.4 PDF/A-3 hybrid invoice', async () => {
    const pdfBytes = await buildDemoZugferdPdfBytes();
    // Must start with %PDF magic header
    expect(Buffer.from(pdfBytes.slice(0, 4)).toString('ascii')).toBe('%PDF');

    const report = await inspectEn16931Invoice(pdfBytes, 'application/pdf', {
      expectedIban: DEMO_ZUGFERD_SAMPLE_META.expectedIban,
      expectedPoNumber: DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber,
      expectedNetEur: DEMO_ZUGFERD_SAMPLE_META.expectedNetEur,
    });
    expect(report.verdict).toBe('PASS');
    expect(report.sourceFormat).toBe('facturx_cii');
    expect(report.totals.grossFormatted).toBe('2368.10');
    expect(report.poReferenceRaw).toBe('PO-2027-00077');
    expect(JSON.stringify(report)).not.toContain(DEMO_ZUGFERD_SAMPLE_META.expectedIban);
  });
});
