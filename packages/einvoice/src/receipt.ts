import crypto from 'node:crypto';
import type { InvoiceInspectionReport } from './inspector';

export type VerificationBrand = 'openbeleg' | 'openpo';

export interface OpenBelegPublicJwk {
  kty: 'OKP';
  crv: 'Ed25519';
  alg: 'EdDSA';
  use: 'sig';
  kid: string;
  x: string;
}

export interface OpenBelegJwksDocument {
  issuer: string;
  documentation: string;
  keys: OpenBelegPublicJwk[];
}

export interface OpenBelegReceiptPayload {
  schema: 'openbeleg.receipt.v1';
  receiptId: string;
  issuedAt: string;
  brand: VerificationBrand;
  issuer: string;
  issuerName: string;
  jwksUrl: string;
  verifyUrl: string;
  criteriaUrl: string;
  verdict: InvoiceInspectionReport['verdict'];
  fraudRisk: boolean;
  standards: string[];
  document: {
    sourceFormat: string;
    invoiceNumber: string;
    invoiceTypeCode: string;
    issueDate: string;
    currency: string;
    grossFormatted: string;
    duePayableFormatted: string;
    fileSha256: string;
    embeddedXmlSha256: string | null;
    sellerIbanSha256Prefix: string | null;
  };
  checks: {
    passed: number;
    warned: number;
    failed: number;
    codes: string[];
  };
  legalNotice: string;
}

export interface OpenBelegVerificationReceipt extends OpenBelegReceiptPayload {
  signature: {
    alg: 'Ed25519';
    kid: string;
    payloadSha256: string;
    value: string;
  };
}

export interface ReceiptVerificationResult {
  valid: boolean;
  reason?: string;
  kid?: string;
  issuer?: string;
  receiptId?: string;
  verdict?: string;
  invoiceNumber?: string;
}

const SIGNING_DOMAIN_PREFIX = 'openbeleg.receipt.v1\n';

/** Normalize PEM strings stored with literal \n escapes in .env files. */
export function normalizePemKey(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  return trimmed.includes('\\n') ? trimmed.replace(/\\n/g, '\n') : trimmed;
}

function canonicalSort(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalSort(item));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalSort(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalizeReceiptPayload(payload: OpenBelegReceiptPayload): string {
  return JSON.stringify(canonicalSort(payload));
}

function toPublicKeyObject(keyInput: string | OpenBelegPublicJwk): crypto.KeyObject {
  if (typeof keyInput === 'string') {
    const pem = normalizePemKey(keyInput);
    if (pem.includes('PRIVATE KEY')) {
      return crypto.createPublicKey(crypto.createPrivateKey(pem));
    }
    return crypto.createPublicKey(pem);
  }
  return crypto.createPublicKey({
    key: {
      kty: keyInput.kty,
      crv: keyInput.crv,
      x: keyInput.x,
    },
    format: 'jwk',
  });
}

export function deriveEd25519PublicJwk(privateOrPublicKeyPem: string): OpenBelegPublicJwk {
  const pubKey = toPublicKeyObject(privateOrPublicKeyPem);
  const exported = pubKey.export({ format: 'jwk' }) as { kty?: string; crv?: string; x?: string };
  if (exported.kty !== 'OKP' || exported.crv !== 'Ed25519' || !exported.x) {
    throw new Error('INVALID_ED25519_KEY');
  }
  const kid = crypto
    .createHash('sha256')
    .update(`ed25519:${exported.x}`)
    .digest('hex')
    .slice(0, 16);

  return {
    kty: 'OKP',
    crv: 'Ed25519',
    alg: 'EdDSA',
    use: 'sig',
    kid,
    x: exported.x,
  };
}

export function buildOpenBelegJwks(
  privateOrPublicKeyPem: string,
  issuerBaseUrl = 'https://openbeleg.de'
): OpenBelegJwksDocument {
  const base = issuerBaseUrl.replace(/\/+$/, '');
  const jwk = deriveEd25519PublicJwk(privateOrPublicKeyPem);
  return {
    issuer: base,
    documentation: `${base}/trust`,
    keys: [jwk],
  };
}

export function signVerificationReceipt(
  report: InvoiceInspectionReport,
  privateKeyPem: string,
  options: {
    brand?: VerificationBrand;
    issuerBaseUrl?: string;
    issuedAtIso?: string;
  } = {}
): OpenBelegVerificationReceipt {
  const brand: VerificationBrand = options.brand ?? 'openbeleg';
  const base = (
    options.issuerBaseUrl ?? (brand === 'openbeleg' ? 'https://openbeleg.de' : 'https://openpo.dev')
  ).replace(/\/+$/, '');
  const issuedAt = options.issuedAtIso ?? new Date().toISOString();
  const dateCompact = issuedAt.slice(0, 10).replace(/-/g, '');
  const idDigest = crypto
    .createHash('sha256')
    .update(`${report.rawXmlSha256}:${report.invoiceNumber}:${issuedAt}:${crypto.randomBytes(6).toString('hex')}`)
    .digest('hex')
    .slice(0, 10)
    .toUpperCase();
  const receiptId = `${brand === 'openbeleg' ? 'OB' : 'OP'}-${dateCompact}-${idDigest}`;

  const passed = report.checks.filter((c) => c.status === 'pass').length;
  const warned = report.checks.filter((c) => c.status === 'warn').length;
  const failed = report.checks.filter((c) => c.status === 'fail').length;

  const payload: OpenBelegReceiptPayload = {
    schema: 'openbeleg.receipt.v1',
    receiptId,
    issuedAt,
    brand,
    issuer: base,
    issuerName:
      brand === 'openbeleg'
        ? 'OpenBeleg · Offene technische Prüfstelle für E-Rechnungen (EN 16931)'
        : 'OpenPO · Offene technische E-Rechnungsprüfung (EN 16931)',
    jwksUrl: `${base}/.well-known/openbeleg-jwks.json`,
    verifyUrl: `${base}/verify`,
    criteriaUrl: brand === 'openbeleg' ? `${base}/kriterien` : `${base}/trust`,
    verdict: report.verdict,
    fraudRisk: report.fraudRisk,
    standards: ['EN 16931-1', 'XRechnung 3.0.2', 'ZUGFeRD 2.4/2.5'],
    document: {
      sourceFormat: report.sourceFormat,
      invoiceNumber: report.invoiceNumber,
      invoiceTypeCode: report.invoiceTypeCode,
      issueDate: report.issueDate,
      currency: report.currency,
      grossFormatted: report.totals.grossFormatted,
      duePayableFormatted: report.totals.duePayableFormatted ?? report.totals.grossFormatted,
      fileSha256: report.rawXmlSha256,
      embeddedXmlSha256: report.embeddedXmlSha256 ?? null,
      sellerIbanSha256Prefix: report.sellerIbanSha256Prefix ?? null,
    },
    checks: {
      passed,
      warned,
      failed,
      codes: report.checks.map((c) => `${c.code}:${c.status}`),
    },
    legalNotice:
      'Automatisierte technische Eigenprüfung nach offenen EN-16931-Kriterien — kein amtliches oder akkreditiertes eIDAS-/DAkkS-Drittzertifikat.',
  };

  const canonical = canonicalizeReceiptPayload(payload);
  const payloadSha256 = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
  const privKey = crypto.createPrivateKey(normalizePemKey(privateKeyPem));
  const jwk = deriveEd25519PublicJwk(privateKeyPem);
  const sigBytes = crypto.sign(
    null,
    Buffer.from(`${SIGNING_DOMAIN_PREFIX}${canonical}`, 'utf8'),
    privKey
  );

  return {
    ...payload,
    signature: {
      alg: 'Ed25519',
      kid: jwk.kid,
      payloadSha256,
      value: sigBytes.toString('base64url'),
    },
  };
}

export function verifyVerificationReceipt(
  candidate: unknown,
  publicKeyPemOrJwk: string | OpenBelegPublicJwk | OpenBelegJwksDocument
): ReceiptVerificationResult {
  if (!candidate || typeof candidate !== 'object') {
    return { valid: false, reason: 'INVALID_RECEIPT_OBJECT' };
  }
  const obj = candidate as Partial<OpenBelegVerificationReceipt>;
  if (obj.schema !== 'openbeleg.receipt.v1') {
    return { valid: false, reason: 'UNSUPPORTED_RECEIPT_SCHEMA' };
  }
  if (
    !obj.signature ||
    obj.signature.alg !== 'Ed25519' ||
    typeof obj.signature.value !== 'string' ||
    typeof obj.signature.kid !== 'string' ||
    typeof obj.signature.payloadSha256 !== 'string'
  ) {
    return { valid: false, reason: 'MISSING_OR_MALFORMED_SIGNATURE' };
  }

  let pubKeyObj: crypto.KeyObject;
  let expectedKid: string | null = null;
  try {
    if (typeof publicKeyPemOrJwk === 'string') {
      const jwk = deriveEd25519PublicJwk(publicKeyPemOrJwk);
      expectedKid = jwk.kid;
      pubKeyObj = toPublicKeyObject(jwk);
    } else if ('keys' in publicKeyPemOrJwk) {
      if (!Array.isArray(publicKeyPemOrJwk.keys) || publicKeyPemOrJwk.keys.length === 0) {
        return { valid: false, reason: 'EMPTY_JWKS' };
      }
      const matched =
        publicKeyPemOrJwk.keys.find((k) => k.kid === obj.signature?.kid) ??
        publicKeyPemOrJwk.keys[0];
      if (!matched) return { valid: false, reason: 'EMPTY_JWKS' };
      expectedKid = matched.kid;
      pubKeyObj = toPublicKeyObject(matched);
    } else {
      expectedKid = publicKeyPemOrJwk.kid;
      pubKeyObj = toPublicKeyObject(publicKeyPemOrJwk);
    }
  } catch {
    return { valid: false, reason: 'INVALID_VERIFICATION_KEY' };
  }

  if (expectedKid && obj.signature.kid !== expectedKid) {
    return { valid: false, reason: 'UNKNOWN_KEY_ID', kid: obj.signature.kid };
  }

  const { signature, ...payloadRest } = obj as OpenBelegVerificationReceipt;
  const canonical = canonicalizeReceiptPayload(payloadRest);
  const recomputedSha256 = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
  if (recomputedSha256 !== signature.payloadSha256) {
    return {
      valid: false,
      reason: 'PAYLOAD_HASH_MISMATCH_TAMPERED',
      kid: signature.kid,
      receiptId: obj.receiptId,
    };
  }

  try {
    const sigBuf = Buffer.from(signature.value, 'base64url');
    const ok = crypto.verify(
      null,
      Buffer.from(`${SIGNING_DOMAIN_PREFIX}${canonical}`, 'utf8'),
      pubKeyObj,
      sigBuf
    );
    if (!ok) {
      return {
        valid: false,
        reason: 'ED25519_SIGNATURE_INVALID',
        kid: signature.kid,
        receiptId: obj.receiptId,
      };
    }
  } catch {
    return { valid: false, reason: 'SIGNATURE_DECODE_FAILED', kid: signature.kid };
  }

  return {
    valid: true,
    kid: signature.kid,
    issuer: obj.issuer,
    receiptId: obj.receiptId,
    verdict: obj.verdict,
    invoiceNumber: obj.document?.invoiceNumber,
  };
}
