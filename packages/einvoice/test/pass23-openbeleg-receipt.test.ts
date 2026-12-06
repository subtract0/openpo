import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  buildOpenBelegJwks,
  buildZugferdHybridPdf,
  DEMO_EN16931_SAMPLES,
  inspectEn16931Invoice,
  parseEn16931Document,
  signVerificationReceipt,
  verifyVerificationReceipt,
} from '../src/index';

describe('Pass 23 — OpenBeleg Ed25519 Verification Receipts & Branded ZUGFeRD Seal', () => {
  it('signs a deterministic Ed25519 receipt, verifies offline against JWKS, and detects 1-char tampering', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(DEMO_EN16931_SAMPLES.cleanXrechnung.xml),
      'application/xml',
      { expectedIban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban }
    );
    expect(report.verdict).toBe('PASS');

    const jwks = buildOpenBelegJwks(privPem, 'https://openbeleg.de');
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({ kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA', use: 'sig' });

    const receipt = signVerificationReceipt(report, privPem, {
      brand: 'openbeleg',
      issuerBaseUrl: 'https://openbeleg.de',
      issuedAtIso: '2026-12-06T03:00:00.000Z',
    });

    expect(receipt.schema).toBe('openbeleg.receipt.v1');
    expect(receipt.receiptId.startsWith('OB-20261206-')).toBe(true);
    expect(receipt.issuer).toBe('https://openbeleg.de');
    expect(receipt.jwksUrl).toBe('https://openbeleg.de/.well-known/openbeleg-jwks.json');
    expect(receipt.signature.kid).toBe(jwks.keys[0].kid);
    expect(receipt.legalNotice).toContain('kein amtliches');

    // Verify offline via public PEM, JWK, and full JWKS document
    expect(verifyVerificationReceipt(receipt, pubPem).valid).toBe(true);
    expect(verifyVerificationReceipt(receipt, jwks.keys[0]).valid).toBe(true);
    expect(verifyVerificationReceipt(receipt, jwks).valid).toBe(true);

    // Tampering with even 1 cent must fail immediately
    const tamperedAmount = {
      ...receipt,
      document: { ...receipt.document, duePayableFormatted: '9999.00' },
    };
    const resTampered = verifyVerificationReceipt(tamperedAmount, jwks);
    expect(resTampered.valid).toBe(false);
    expect(resTampered.reason).toBe('PAYLOAD_HASH_MISMATCH_TAMPERED');

    // Signing with a different Ed25519 key must fail verification
    const other = crypto.generateKeyPairSync('ed25519');
    const otherPubPem = other.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const resWrongKey = verifyVerificationReceipt(receipt, otherPubPem);
    expect(resWrongKey.valid).toBe(false);
    expect(resWrongKey.reason).toBe('UNKNOWN_KEY_ID');
  });

  it('stamps OpenBeleg brand mark onto ZUGFeRD hybrid PDF and round-trips cleanly', async () => {
    const built = await buildZugferdHybridPdf(
      {
        invoiceNumber: 'OB-TEST-01',
        issueDateIso: '2026-12-06',
        currency: 'EUR',
        sellerName: 'Müller Elektrotechnik GmbH',
        sellerVatId: 'DE298765432',
        sellerIban: 'DE89370400440532013000',
        sellerContactName: 'Sabine Hartmann',
        sellerContactPhone: '+49 40 55501920',
        sellerEmail: 'ar@example.test',
        sellerAddress: { street: 'Hafenstr. 1', postalCode: '20457', city: 'Hamburg', countryCode: 'DE' },
        buyerName: 'Rheinwerk Bau AG',
        buyerEmail: 'ap@example.test',
        buyerAddress: { street: 'Ring 10', postalCode: '50679', city: 'Köln', countryCode: 'DE' },
        buyerReference: 'KST-100',
        lines: [{ description: 'Wartung', qtyMicro: 1_000_000n, unitPriceMinor: 10000n, vatRateBps: 1900 }],
      },
      { locale: 'de', brand: 'openbeleg' }
    );

    const parsed = await parseEn16931Document(built.pdfBytes, built.filename);
    expect(parsed.embeddedXmlSha256).toBe(built.xmlSha256);
    expect(parsed.duePayableMinor).toBe(11900n);
  });
});
