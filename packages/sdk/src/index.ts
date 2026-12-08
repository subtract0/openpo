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

// ── OpenBeleg / EN 16931 MIT-Licensed Offline Receipt Verifier & Stateless Public Client ──

export type OpenBelegBrand = 'openbeleg' | 'openpo';

export const OPENBELEG_OFFICIAL_JWKS: Record<OpenBelegBrand, string> = {
  openbeleg: 'https://openbeleg.de/.well-known/openbeleg-jwks.json',
  openpo: 'https://openpo.dev/.well-known/openbeleg-jwks.json',
};

const OPENBELEG_RECEIPT_DOMAIN_PREFIX = 'openbeleg.receipt.v1\n';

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
  documentation?: string;
  keys: OpenBelegPublicJwk[];
}

export interface OpenBelegVerificationReceipt {
  schema: 'openbeleg.receipt.v1';
  receiptId: string;
  issuedAt: string;
  brand: OpenBelegBrand;
  issuer: string;
  issuerName: string;
  jwksUrl: string;
  verifyUrl: string;
  criteriaUrl: string;
  verdict: string;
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
  signature: {
    alg: 'Ed25519';
    kid: string;
    payloadSha256: string;
    value: string;
  };
}

export interface OpenBelegReceiptVerificationResult {
  valid: boolean;
  reason?: string;
  kid?: string;
  issuer?: string;
  receiptId?: string;
  verdict?: string;
  invoiceNumber?: string;
}

function normalizePem(raw: string): string {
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

function toEd25519KeyAndKid(
  keyInput: string | OpenBelegPublicJwk
): { keyObj: crypto.KeyObject; kid: string } {
  if (typeof keyInput === 'string') {
    const pem = normalizePem(keyInput);
    const pubKey = pem.includes('PRIVATE KEY')
      ? crypto.createPublicKey(crypto.createPrivateKey(pem))
      : crypto.createPublicKey(pem);
    const exported = pubKey.export({ format: 'jwk' }) as { kty?: string; crv?: string; x?: string };
    if (exported.kty !== 'OKP' || exported.crv !== 'Ed25519' || !exported.x) {
      throw new Error('INVALID_ED25519_KEY');
    }
    const kid = crypto
      .createHash('sha256')
      .update(`ed25519:${exported.x}`)
      .digest('hex')
      .slice(0, 16);
    return { keyObj: pubKey, kid };
  }
  const keyObj = crypto.createPublicKey({
    key: { kty: keyInput.kty, crv: keyInput.crv, x: keyInput.x },
    format: 'jwk',
  });
  return { keyObj, kid: keyInput.kid };
}

/**
 * MIT-licensed offline Ed25519 verifier for `openbeleg.receipt.v1` receipts.
 * Accepts a PEM public key, a single OKP Ed25519 JWK, or a full OpenBeleg JWKS document.
 * Zero AGPLv3 dependencies.
 */
export function verifyOpenBelegReceipt(
  candidate: unknown,
  publicKeyPemOrJwk: string | OpenBelegPublicJwk | OpenBelegJwksDocument
): OpenBelegReceiptVerificationResult {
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
  let expectedKid: string;
  try {
    if (typeof publicKeyPemOrJwk === 'string') {
      const resolved = toEd25519KeyAndKid(publicKeyPemOrJwk);
      pubKeyObj = resolved.keyObj;
      expectedKid = resolved.kid;
    } else if ('keys' in publicKeyPemOrJwk) {
      if (!Array.isArray(publicKeyPemOrJwk.keys) || publicKeyPemOrJwk.keys.length === 0) {
        return { valid: false, reason: 'EMPTY_JWKS' };
      }
      const matched =
        publicKeyPemOrJwk.keys.find((k) => k.kid === obj.signature?.kid) ??
        publicKeyPemOrJwk.keys[0];
      if (!matched) return { valid: false, reason: 'EMPTY_JWKS' };
      const resolved = toEd25519KeyAndKid(matched);
      pubKeyObj = resolved.keyObj;
      expectedKid = resolved.kid;
    } else {
      const resolved = toEd25519KeyAndKid(publicKeyPemOrJwk);
      pubKeyObj = resolved.keyObj;
      expectedKid = resolved.kid;
    }
  } catch {
    return { valid: false, reason: 'INVALID_VERIFICATION_KEY' };
  }

  if (expectedKid && obj.signature.kid !== expectedKid) {
    return { valid: false, reason: 'UNKNOWN_KEY_ID', kid: obj.signature.kid };
  }

  const { signature, ...payloadRest } = obj as OpenBelegVerificationReceipt;
  const canonical = JSON.stringify(canonicalSort(payloadRest));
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
      Buffer.from(`${OPENBELEG_RECEIPT_DOMAIN_PREFIX}${canonical}`, 'utf8'),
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

/**
 * Fetches the official pinned OpenBeleg / OpenPO Ed25519 JWKS document (or an explicit HTTPS JWKS URL).
 * Never follows arbitrary unpinned URLs embedded inside untrusted receipts.
 */
export async function fetchOpenBelegJwks(
  brandOrHttpsUrl: OpenBelegBrand | string = 'openbeleg',
  fetchImpl: typeof fetch = fetch
): Promise<OpenBelegJwksDocument> {
  const url =
    brandOrHttpsUrl === 'openbeleg' || brandOrHttpsUrl === 'openpo'
      ? OPENBELEG_OFFICIAL_JWKS[brandOrHttpsUrl]
      : brandOrHttpsUrl;
  if (!/^https:\/\//i.test(url)) {
    throw new Error('OPENBELEG_JWKS_REQUIRES_HTTPS');
  }
  const res = await fetchImpl(url, {
    headers: { accept: 'application/jwk-set+json, application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`OPENBELEG_JWKS_FETCH_FAILED:${res.status}`);
  }
  return (await res.json()) as OpenBelegJwksDocument;
}

export interface PublicInspectParams {
  xml?: string;
  sampleId?: string;
  bytes?: Uint8Array;
  filename?: string;
  mimeType?: 'application/xml' | 'text/xml' | 'application/pdf';
  expectedIban?: string;
  expectedPoNumber?: string;
  expectedNetEur?: string;
  expectedGrossEur?: string;
}

export interface PublicInspectResponse {
  verdict: string;
  fraudRisk: boolean;
  sourceFormat: string;
  invoiceNumber: string;
  totals: Record<string, unknown>;
  checks: Array<{ code: string; title: string; status: string; detail: string }>;
  receipt?: OpenBelegVerificationReceipt;
  [key: string]: unknown;
}

/**
 * Calls the keyless, zero-storage EN 16931 inspection endpoint (`POST /api/inspect-einvoice`)
 * on OpenBeleg (`https://openbeleg.de`) or OpenPO (`https://openpo.dev`).
 */
export async function inspectEinvoicePublic(
  params: PublicInspectParams,
  options: {
    brand?: OpenBelegBrand;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<PublicInspectResponse> {
  const base = (
    options.baseUrl ?? (options.brand === 'openpo' ? 'https://openpo.dev' : 'https://openbeleg.de')
  ).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  let res: Response;
  if (params.bytes) {
    const filename = params.filename ?? 'invoice.xml';
    const mime =
      params.mimeType ??
      (filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(params.bytes)], { type: mime }), filename);
    if (params.expectedIban) form.append('expectedIban', params.expectedIban);
    if (params.expectedPoNumber) form.append('expectedPoNumber', params.expectedPoNumber);
    if (params.expectedNetEur) form.append('expectedNetEur', params.expectedNetEur);
    if (params.expectedGrossEur) form.append('expectedGrossEur', params.expectedGrossEur);
    res = await fetchImpl(`${base}/api/inspect-einvoice`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
  } else {
    res = await fetchImpl(`${base}/api/inspect-einvoice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        xml: params.xml,
        sampleId: params.sampleId,
        expectedIban: params.expectedIban,
        expectedPoNumber: params.expectedPoNumber,
        expectedNetEur: params.expectedNetEur,
        expectedGrossEur: params.expectedGrossEur,
      }),
      signal: AbortSignal.timeout(30_000),
    });
  }

  if (!res.ok) {
    throw new Error(`OPENBELEG_INSPECT_FAILED:${res.status}`);
  }
  return (await res.json()) as PublicInspectResponse;
}

export interface PublicThreeWayVerifyParams {
  xml?: string;
  bytes?: Uint8Array;
  mimeType?: 'application/xml' | 'application/pdf';
  approvedVendor?: {
    status?: 'approved' | 'blocked' | 'pending';
    vatId?: string;
    iban?: string;
  };
  order?: {
    poNumber: string;
    currency?: string;
    lines?: Array<{
      lineNumber: number;
      sku?: string;
      description?: string;
      qtyOrderedMicro: string;
      unitPriceMinor: string;
      qtyReceivedMicro?: string;
    }>;
  };
  toleranceBps?: number;
}

export interface PublicThreeWayVerifyResponse {
  ruleSetVersion: string;
  decision: 'APPROVE_FOR_PAYMENT' | 'HOLD_FOR_REVIEW' | 'HALT_FRAUD_RISK' | 'REJECT_COMPLIANCE';
  payableMinor: string;
  payableFormatted: string;
  currency: string;
  findings: Array<{
    gate: number;
    code: string;
    severity: 'pass' | 'warn' | 'fail';
    field: string;
    message: string;
    messageDe: string;
  }>;
  [key: string]: unknown;
}

/**
 * Calls the keyless, stateless 6-gate 3-way PO/goods-receipt/IBAN verification API
 * (`POST /api/v1/public/verify-three-way`) with zero database or API key required.
 */
export async function verifyThreeWayPublic(
  params: PublicThreeWayVerifyParams,
  options: {
    brand?: OpenBelegBrand;
    apiBaseUrl?: string;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<PublicThreeWayVerifyResponse> {
  const apiBase = (
    options.apiBaseUrl ??
    (options.brand === 'openpo' ? 'https://api.openpo.dev' : 'https://api.openbeleg.de')
  ).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  const payload: Record<string, unknown> = {
    approvedVendor: params.approvedVendor,
    order: params.order,
    toleranceBps: params.toleranceBps,
  };
  if (params.bytes) {
    payload.fileBase64 = Buffer.from(params.bytes).toString('base64');
    if (params.mimeType) payload.mimeType = params.mimeType;
  } else if (params.xml) {
    payload.xml = params.xml;
  } else {
    throw new Error('MISSING_XML_OR_BYTES');
  }

  const res = await fetchImpl(`${apiBase}/api/v1/public/verify-three-way`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`OPENBELEG_THREE_WAY_FAILED:${res.status}`);
  }
  return (await res.json()) as PublicThreeWayVerifyResponse;
}

export type PublicGenerateTaxRegime =
  | 'standard'
  | 'kleinunternehmer'
  | 'reverse_charge'
  | 'intra_community';

export interface PublicGeneratePostalAddress {
  street: string;
  postalCode: string;
  city: string;
  countryCode: string;
}

export interface PublicGenerateLineInput {
  poLineNumber?: number;
  sku?: string;
  description: string;
  uomCode?: string;
  qtyMicro: string;
  unitPriceMinor: string;
  vatRateBps?: number;
}

export interface PublicGenerateEinvoiceParams {
  invoiceNumber: string;
  documentType?: '380' | '381' | '384';
  taxRegime?: PublicGenerateTaxRegime;
  vatExemptionReason?: string;
  currency?: string;
  issueDateIso?: string;
  dueDateIso?: string;
  deliveryDateIso?: string;
  paymentTermsDays?: number;
  skontoDays?: number;
  skontoPercent?: number;
  prepaidMinor?: string;
  precedingInvoiceNumber?: string;
  poNumber?: string;
  buyerReference?: string;
  buyerName: string;
  buyerVatId?: string;
  buyerEmail?: string;
  buyerAddress: PublicGeneratePostalAddress;
  sellerName: string;
  sellerVatId?: string;
  sellerTaxNumber?: string;
  sellerIban: string;
  sellerEmail?: string;
  sellerContactName?: string;
  sellerContactPhone?: string;
  sellerAddress: PublicGeneratePostalAddress;
  lines: PublicGenerateLineInput[];
  format?: 'xml' | 'zugferd_pdf';
  locale?: 'de' | 'en';
  brand?: OpenBelegBrand;
}

export interface PublicGenerateValidationIssue {
  field: string;
  code: string;
  btCode?: string;
  rule?: string;
  message: string;
  messageDe?: string;
}

export class OpenBelegValidationError extends Error {
  readonly status: number;
  readonly issues: PublicGenerateValidationIssue[];

  constructor(issues: PublicGenerateValidationIssue[], status = 422) {
    super(`OPENBELEG_VALIDATION_FAILED:${issues.map((i) => i.code).join(',')}`);
    this.name = 'OpenBelegValidationError';
    this.status = status;
    this.issues = issues;
  }
}

export interface PublicGenerateXmlResponse {
  ok: true;
  format: 'xml';
  brand: OpenBelegBrand;
  taxRegime: PublicGenerateTaxRegime;
  filename: string;
  invoiceTypeCode: string;
  xml: string;
  xmlSha256: string;
  totals: Record<string, string>;
  inspection: PublicInspectResponse;
  receipt?: OpenBelegVerificationReceipt;
  jwksUrl?: string;
}

export interface PublicGeneratePdfResponse {
  ok: true;
  format: 'zugferd_pdf';
  filename: string;
  pdfBytes: Uint8Array;
  xmlSha256: string | null;
  pageCount: number | null;
}

/**
 * Generates an EN 16931 / XRechnung 3.0.2 CII XML (with Ed25519 receipt) or a ZUGFeRD Hybrid PDF
 * via the keyless stateless public endpoint (`POST /api/generate-xrechnung`).
 * Supports all 4 tax regimes: `standard`, `kleinunternehmer`, `reverse_charge`, and `intra_community`.
 */
export async function generateEinvoicePublic(
  params: PublicGenerateEinvoiceParams & { format: 'zugferd_pdf' },
  options?: { brand?: OpenBelegBrand; baseUrl?: string; fetchImpl?: typeof fetch }
): Promise<PublicGeneratePdfResponse>;
export async function generateEinvoicePublic(
  params: PublicGenerateEinvoiceParams & { format?: 'xml' },
  options?: { brand?: OpenBelegBrand; baseUrl?: string; fetchImpl?: typeof fetch }
): Promise<PublicGenerateXmlResponse>;
export async function generateEinvoicePublic(
  params: PublicGenerateEinvoiceParams,
  options: {
    brand?: OpenBelegBrand;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<PublicGenerateXmlResponse | PublicGeneratePdfResponse> {
  const brand: OpenBelegBrand = params.brand ?? options.brand ?? 'openbeleg';
  const base = (
    options.baseUrl ?? (brand === 'openpo' ? 'https://openpo.dev' : 'https://openbeleg.de')
  ).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const format = params.format ?? 'xml';

  const res = await fetchImpl(`${base}/api/generate-xrechnung`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: format === 'zugferd_pdf' ? 'application/pdf, application/json' : 'application/json',
    },
    body: JSON.stringify({ ...params, brand, format }),
    signal: AbortSignal.timeout(30_000),
  });

  if (res.status === 422) {
    const errBody = (await res.json().catch(() => ({}))) as {
      issues?: PublicGenerateValidationIssue[];
    };
    throw new OpenBelegValidationError(Array.isArray(errBody.issues) ? errBody.issues : [], 422);
  }
  if (!res.ok) {
    throw new Error(`OPENBELEG_GENERATE_FAILED:${res.status}`);
  }

  if (format === 'zugferd_pdf') {
    const pdfBytes = new Uint8Array(await res.arrayBuffer());
    const disp = res.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disp);
    const pageRaw = res.headers.get('x-openpo-page-count');
    const pageNum = pageRaw ? Number.parseInt(pageRaw, 10) : Number.NaN;
    return {
      ok: true,
      format: 'zugferd_pdf',
      filename: match?.[1] ?? `${params.invoiceNumber}-zugferd.pdf`,
      pdfBytes,
      xmlSha256: res.headers.get('x-openpo-xml-sha256'),
      pageCount: Number.isFinite(pageNum) ? pageNum : null,
    };
  }

  const body = (await res.json()) as Omit<PublicGenerateXmlResponse, 'format'>;
  return { ...body, format: 'xml' };
}
