import crypto from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';

export interface SpendLeaseClaims {
  iss: 'openpo-spend-lease';
  jti: string;
  sub: string; // workspaceId
  po_id: string;
  po_number: string;
  vendor_vat_id: string;
  max_amount_minor: string;
  currency: string;
  iat: number;
  exp: number;
}

export function generateEd25519KeypairPem(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKey, privateKey };
}

/**
 * Pass 1 Fix #1: Strictly tenant-scoped single-use Ed25519 Spend Lease minter.
 * Binds an issued PO, approved vendor VAT ID, currency, and hard minor-unit cap into an EdDSA JWT.
 */
export async function mintSpendLeaseForPo(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    poId: string;
    privateKeyPem: string;
    ttlSeconds?: number;
  }
) {
  const ttlSeconds = Math.min(Math.max(params.ttlSeconds ?? 900, 60), 3600);

  return db.transaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(schema.purchaseOrders)
      .where(
        and(
          eq(schema.purchaseOrders.id, params.poId),
          eq(schema.purchaseOrders.workspaceId, params.workspaceId)
        )
      )
      .for('update');

    if (!po) throw new Error(`FORBIDDEN_OR_NOT_FOUND:purchaseOrders:${params.poId}`);
    if (po.status === 'cancelled' || po.status === 'closed') {
      throw new Error(`PO_NOT_LEASEABLE:${po.status}`);
    }

    const [existing] = await tx
      .select()
      .from(schema.spendLeases)
      .where(eq(schema.spendLeases.poId, po.id))
      .limit(1);
    if (existing) {
      throw new Error(`SPEND_LEASE_ALREADY_EXISTS:${existing.status}`);
    }

    const [vendor] = await tx
      .select()
      .from(schema.vendors)
      .where(
        and(eq(schema.vendors.id, po.vendorId), eq(schema.vendors.workspaceId, params.workspaceId))
      )
      .limit(1);

    if (!vendor) throw new Error('VENDOR_NOT_FOUND');
    const vendorVatId = vendor.vatId ?? `VENDOR:${vendor.id}`;
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + ttlSeconds;
    const jti = crypto.randomUUID();

    const claims: SpendLeaseClaims = {
      iss: 'openpo-spend-lease',
      jti,
      sub: params.workspaceId,
      po_id: po.id,
      po_number: po.poNumber,
      vendor_vat_id: vendorVatId,
      max_amount_minor: po.encumberedRemainingMinor.toString(),
      currency: po.currency.trim(),
      iat: nowSec,
      exp: expSec,
    };

    const headerB64 = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString(
      'base64url'
    );
    const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sigB64 = crypto
      .sign(null, Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'), params.privateKeyPem)
      .toString('base64url');
    const token = `${headerB64}.${payloadB64}.${sigB64}`;

    const [lease] = await tx
      .insert(schema.spendLeases)
      .values({
        workspaceId: params.workspaceId,
        poId: po.id,
        vendorVatId,
        maxAmountMinor: po.encumberedRemainingMinor,
        currency: po.currency.trim(),
        jwtJti: jti,
        status: 'active',
        expiresAt: new Date(expSec * 1000),
      })
      .returning();

    return { token, lease };
  });
}

export function verifySpendLeaseSignature(token: string, publicKeyPem: string): SpendLeaseClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('MALFORMED_SPEND_LEASE_TOKEN');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
  };
  if (header.alg !== 'EdDSA') throw new Error(`UNSUPPORTED_LEASE_ALG:${header.alg ?? 'none'}`);

  const valid = crypto.verify(
    null,
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKeyPem,
    Buffer.from(sigB64, 'base64url')
  );
  if (!valid) throw new Error('INVALID_SPEND_LEASE_SIGNATURE');

  const claims = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8')
  ) as SpendLeaseClaims;
  if (claims.iss !== 'openpo-spend-lease') throw new Error('INVALID_SPEND_LEASE_ISSUER');
  if (Math.floor(Date.now() / 1000) >= claims.exp) throw new Error('SPEND_LEASE_EXPIRED');

  return claims;
}

/**
 * Atomically redeems a single-use Ed25519 spend lease. Prevents replay, wrong-vendor use, and over-limit charges.
 */
export async function redeemSpendLease(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    token: string;
    publicKeyPem: string;
    vendorVatId: string;
    amountMinor: bigint;
    currency: string;
  }
) {
  const claims = verifySpendLeaseSignature(params.token, params.publicKeyPem);
  if (claims.sub !== params.workspaceId) throw new Error('SPEND_LEASE_WORKSPACE_MISMATCH');
  if (claims.vendor_vat_id !== params.vendorVatId) throw new Error('SPEND_LEASE_VENDOR_MISMATCH');
  if (claims.currency.trim().toUpperCase() !== params.currency.trim().toUpperCase()) {
    throw new Error('SPEND_LEASE_CURRENCY_MISMATCH');
  }
  if (params.amountMinor <= 0n || params.amountMinor > BigInt(claims.max_amount_minor)) {
    throw new Error(
      `SPEND_LEASE_AMOUNT_EXCEEDED:${params.amountMinor}>${claims.max_amount_minor}`
    );
  }

  const [redeemed] = await db
    .update(schema.spendLeases)
    .set({ status: 'redeemed', redeemedAt: new Date() })
    .where(
      and(
        eq(schema.spendLeases.jwtJti, claims.jti),
        eq(schema.spendLeases.workspaceId, params.workspaceId),
        eq(schema.spendLeases.status, 'active'),
        gt(schema.spendLeases.expiresAt, new Date())
      )
    )
    .returning();

  if (!redeemed) {
    throw new Error('SPEND_LEASE_ALREADY_REDEEMED_OR_REVOKED');
  }
  return { lease: redeemed, claims };
}
