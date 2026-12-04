import crypto from 'node:crypto';

export const SDK_PROTOCOL = 'openpo-v2' as const;

export interface SpendLeaseJwtClaims {
  iss: 'openpo-spend-lease';
  jti: string;
  sub: string;
  po_id: string;
  po_number: string;
  vendor_vat_id: string;
  max_amount_minor: string;
  currency: string;
  iat: number;
  exp: number;
}

/**
 * MIT-licensed offline Ed25519 Spend Lease verifier for vendor/gateway integrations.
 * Zero AGPLv3 dependencies.
 */
export function verifyOpenPoSpendLease(
  token: string,
  publicKeyPem: string
): SpendLeaseJwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('MALFORMED_SPEND_LEASE_TOKEN');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
  };
  if (header.alg !== 'EdDSA') throw new Error(`UNSUPPORTED_ALG:${header.alg ?? 'none'}`);
  const ok = crypto.verify(
    null,
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKeyPem,
    Buffer.from(sigB64, 'base64url')
  );
  if (!ok) throw new Error('INVALID_SPEND_LEASE_SIGNATURE');
  const claims = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8')
  ) as SpendLeaseJwtClaims;
  if (claims.iss !== 'openpo-spend-lease') throw new Error('INVALID_SPEND_LEASE_ISSUER');
  if (Math.floor(Date.now() / 1000) >= claims.exp) throw new Error('SPEND_LEASE_EXPIRED');
  return claims;
}
