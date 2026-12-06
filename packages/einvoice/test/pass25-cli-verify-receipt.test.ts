import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  buildOpenBelegJwks,
  buildVerificationReportPdf,
  DEMO_EN16931_SAMPLES,
  inspectEn16931Invoice,
  signVerificationReceipt,
} from '../src/index';

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliEntry = path.join(pkgDir, 'dist', 'cli.js');

function runCli(args: string[]): { status: number; stdout: string; stderr: string } {
  const res = cp.spawnSync(process.execPath, [cliEntry, ...args], { encoding: 'utf8' });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

describe('Pass 25 — openpo-einvoice CLI verify-receipt (offline PDF & JSON verification)', () => {
  it('documents verify-receipt and --brand in --help', () => {
    const res = runCli(['--help']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('verify-receipt');
    expect(res.stdout).toContain('--brand openpo|openbeleg');
  });

  it('verifies both PDF Prüfbericht attachments and JSON receipts offline, and rejects tampered or untrusted runs', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openbeleg-cli-test-'));
    try {
      const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
      const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const jwks = buildOpenBelegJwks(privPem, 'https://openbeleg.de');

      const report = await inspectEn16931Invoice(
        new TextEncoder().encode(DEMO_EN16931_SAMPLES.cleanXrechnung.xml),
        'application/xml',
        { expectedIban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban }
      );
      const receipt = signVerificationReceipt(report, privPem, {
        brand: 'openbeleg',
        issuerBaseUrl: 'https://openbeleg.de',
        issuedAtIso: '2026-12-06T10:35:00.000Z',
      });
      const builtPdf = await buildVerificationReportPdf(receipt, {
        locale: 'de',
        checks: report.checks,
      });

      const jwksPath = path.join(tmpDir, 'jwks.json');
      const pubPath = path.join(tmpDir, 'pub.pem');
      const pdfPath = path.join(tmpDir, 'pruefbericht.pdf');
      const jsonPath = path.join(tmpDir, 'receipt.json');
      const tamperedPath = path.join(tmpDir, 'tampered.json');

      await fs.writeFile(jwksPath, JSON.stringify(jwks, null, 2), 'utf8');
      await fs.writeFile(pubPath, pubPem, 'utf8');
      await fs.writeFile(pdfPath, builtPdf.pdfBytes);
      await fs.writeFile(jsonPath, JSON.stringify(receipt, null, 2), 'utf8');
      await fs.writeFile(
        tamperedPath,
        JSON.stringify(
          { ...receipt, document: { ...receipt.document, duePayableFormatted: '0.01' } },
          null,
          2
        ),
        'utf8'
      );

      // 1. Offline verification of PDF Prüfbericht via --jwks
      const pdfRes = runCli(['verify-receipt', pdfPath, '--jwks', jwksPath]);
      expect(pdfRes.status).toBe(0);
      const pdfJson = JSON.parse(pdfRes.stdout) as Record<string, unknown>;
      expect(pdfJson.valid).toBe(true);
      expect(pdfJson.source).toBe('pdf_attachment');
      expect(pdfJson.receiptId).toBe(receipt.receiptId);

      // 2. Offline verification of JSON receipt via --key PEM
      const jsonRes = runCli(['verify-receipt', jsonPath, '--key', pubPath]);
      expect(jsonRes.status).toBe(0);
      const jsonParsed = JSON.parse(jsonRes.stdout) as Record<string, unknown>;
      expect(jsonParsed.valid).toBe(true);
      expect(jsonParsed.source).toBe('json');

      // 3. Tampered receipt must fail with exit code 2
      const tampRes = runCli(['verify-receipt', tamperedPath, '--jwks', jwksPath]);
      expect(tampRes.status).toBe(2);
      const tampParsed = JSON.parse(tampRes.stdout) as Record<string, unknown>;
      expect(tampParsed.valid).toBe(false);
      expect(tampParsed.reason).toBe('PAYLOAD_HASH_MISMATCH_TAMPERED');

      // 4. Missing trust anchor must refuse with exit code 1 (never blindly trust receipt.jwksUrl)
      const noTrustRes = runCli(['verify-receipt', jsonPath]);
      expect(noTrustRes.status).toBe(1);
      const noTrustParsed = JSON.parse(noTrustRes.stdout) as Record<string, unknown>;
      expect(noTrustParsed.valid).toBe(false);
      expect(noTrustParsed.reason).toBe('MISSING_TRUST_ANCHOR');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
