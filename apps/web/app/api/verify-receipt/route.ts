import { NextResponse, type NextRequest } from 'next/server';
import { buildOpenBelegJwks, verifyVerificationReceipt } from '@openpo/einvoice';
import { getReceiptSigningKeyPem } from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const keyPem = getReceiptSigningKeyPem();
  if (!keyPem) {
    return NextResponse.json(
      { valid: false, reason: 'SIGNING_KEY_NOT_CONFIGURED' },
      { status: 503, headers: { 'cache-control': 'no-store' } }
    );
  }

  try {
    const body = (await req.json()) as { receipt?: unknown } | Record<string, unknown>;
    const candidate =
      body && typeof body === 'object' && 'receipt' in body && body.receipt
        ? body.receipt
        : body;
    const jwks = buildOpenBelegJwks(keyPem);
    const result = verifyVerificationReceipt(candidate, jwks);
    return NextResponse.json(result, {
      status: result.valid ? 200 : 422,
      headers: { 'cache-control': 'no-store' },
    });
  } catch {
    return NextResponse.json(
      { valid: false, reason: 'INVALID_JSON_PAYLOAD' },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }
}
