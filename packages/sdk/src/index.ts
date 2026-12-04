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

export interface SupplierPortalPoLine {
  line_number_bt132: number;
  sku: string | null;
  description: string;
  uom_code: string;
  qty_ordered_micro: string;
  unit_price_minor: string;
  line_net_minor: string;
  vat_rate_bps: number;
}

export interface SupplierPortalPo {
  protocol: 'openpo-supplier-v2';
  powered_by: string | null;
  buyer_name: string;
  vendor_name: string;
  po_number: string;
  currency: string;
  status: string;
  total_net_minor: string;
  issued_at: string;
  en16931_requirements: {
    bt13_order_reference: string;
    accepted_formats: string[];
    upload_endpoint: string;
  };
  lines: SupplierPortalPoLine[];
}

export interface SupplierInvoiceUploadResult {
  status: number;
  po_number?: string;
  invoice_number?: string;
  source_format?: string;
  outcome?: 'pass' | 'pass_within_tolerance' | 'fail';
  fast_track_payment_approved?: boolean;
  exceptions?: Array<{ gate: number; code: string; invoice_line_id: string | null }>;
  error?: string;
  detail?: string;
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

function normalizePortalEndpoint(portalUrl: string): URL {
  const url = new URL(portalUrl);
  url.search = '';
  url.hash = '';
  return url;
}

/**
 * Fetches structured machine-readable Purchase Order JSON from an OpenPO supplier portal URL.
 * Works with both API URLs (`/portal/o/<token>`) and white-label buyer URLs (`/o/<token>`).
 */
export async function fetchSupplierPo(
  portalUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<SupplierPortalPo> {
  const url = normalizePortalEndpoint(portalUrl);
  url.searchParams.set('format', 'json');
  const res = await fetchImpl(url.toString(), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`OPENPO_PORTAL_FETCH_FAILED:${res.status}`);
  }
  return (await res.json()) as SupplierPortalPo;
}

/**
 * Acknowledges an issued Purchase Order on the supplier portal API (`POST /portal/o/<token>/acknowledge`).
 */
export async function acknowledgeSupplierPo(
  apiPortalUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ acknowledged: boolean; poNumber: string; status: string }> {
  const base = normalizePortalEndpoint(apiPortalUrl).toString().replace(/\/+$/, '');
  const res = await fetchImpl(`${base}/acknowledge`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`OPENPO_PORTAL_ACK_FAILED:${res.status}`);
  }
  return (await res.json()) as { acknowledged: boolean; poNumber: string; status: string };
}

/**
 * Uploads an EN 16931 XRechnung XML or ZUGFeRD/Factur-X PDF/A-3 invoice to a supplier portal
 * and returns the deterministic 6-gate 3-way match decision.
 */
export async function submitSupplierInvoice(
  apiPortalUrl: string,
  params: {
    bytes: Uint8Array;
    filename: string;
    mimeType?: 'application/xml' | 'text/xml' | 'application/pdf';
  },
  fetchImpl: typeof fetch = fetch
): Promise<SupplierInvoiceUploadResult> {
  const base = normalizePortalEndpoint(apiPortalUrl).toString().replace(/\/+$/, '');
  const mime =
    params.mimeType ??
    (params.filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml');
  const form = new FormData();
  const safeCopy = new Uint8Array(params.bytes);
  form.append('invoice', new Blob([safeCopy], { type: mime }), params.filename);

  const res = await fetchImpl(`${base}/invoices`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as Omit<SupplierInvoiceUploadResult, 'status'>;
  return { status: res.status, ...body };
}
