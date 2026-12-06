import { NextResponse, type NextRequest } from 'next/server';
import {
  buildOpenBelegJwks,
  buildVerificationReportPdf,
  verifyVerificationReceipt,
  type OpenBelegVerificationReceipt,
  type VerificationReportCheckRow,
} from '@openpo/einvoice';
import { getReceiptSigningKeyPem } from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const WINDOW_MS = 5 * 60_000;
const MAX_REQ_PER_WINDOW = 30;
const buckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }
  const b = buckets.get(ip);
  if (!b || b.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (b.count >= MAX_REQ_PER_WINDOW) return false;
  b.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local';

  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { error: 'RATE_LIMIT_EXCEEDED' },
      { status: 429, headers: { 'cache-control': 'no-store' } }
    );
  }

  const keyPem = getReceiptSigningKeyPem();
  if (!keyPem) {
    return NextResponse.json(
      { error: 'SIGNING_KEY_NOT_CONFIGURED' },
      { status: 503, headers: { 'cache-control': 'no-store' } }
    );
  }

  try {
    const body = (await req.json()) as {
      receipt?: unknown;
      checks?: VerificationReportCheckRow[];
      locale?: 'de' | 'en';
    };

    const candidate = body && typeof body === 'object' && 'receipt' in body ? body.receipt : body;
    const jwks = buildOpenBelegJwks(keyPem);

    // Security invariant: never render an official Prüfbericht PDF for an unsigned or tampered receipt.
    const verified = verifyVerificationReceipt(candidate, jwks);
    if (!verified.valid) {
      return NextResponse.json(
        {
          error: 'INVALID_OR_TAMPERED_RECEIPT',
          reason: verified.reason ?? 'SIGNATURE_INVALID',
        },
        { status: 422, headers: { 'cache-control': 'no-store' } }
      );
    }

    const receipt = candidate as OpenBelegVerificationReceipt;
    const built = await buildVerificationReportPdf(receipt, {
      locale: body?.locale === 'en' ? 'en' : 'de',
      checks: Array.isArray(body?.checks) ? body.checks.slice(0, 32) : undefined,
    });

    return new NextResponse(Buffer.from(built.pdfBytes), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${built.filename}"`,
        'x-openbeleg-receipt-id': receipt.receiptId,
        'x-openbeleg-qr-url': built.qrUrl,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'INVALID_RECEIPT_PDF_REQUEST' },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }
}
