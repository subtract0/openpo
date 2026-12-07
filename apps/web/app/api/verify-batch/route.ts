import { NextResponse, type NextRequest } from 'next/server';
import {
  renderBatchHtmlReport,
  verifyInvoiceBatchLocally,
  type LocalBatchInvoiceInput,
  type LocalBatchVerifyContext,
} from '@openpo/einvoice';
import { detectBrandFromHost, getHeaderHost } from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_FILES = 15;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const WINDOW_MS = 5 * 60_000;
const MAX_REQ_PER_WINDOW = 15;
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

  try {
    const form = await req.formData();
    const rawFiles = form.getAll('files').filter((f): f is File => typeof f !== 'string');
    if (rawFiles.length === 0) {
      return NextResponse.json({ error: 'MISSING_FILES' }, { status: 400 });
    }
    if (rawFiles.length > MAX_FILES) {
      return NextResponse.json({ error: 'TOO_MANY_FILES', maxFiles: MAX_FILES }, { status: 400 });
    }

    let totalBytes = 0;
    const inputs: LocalBatchInvoiceInput[] = [];
    for (const file of rawFiles) {
      if (file.size === 0 || file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: 'FILE_SIZE_OUT_OF_RANGE', filename: file.name, maxBytes: MAX_FILE_BYTES },
          { status: 413 }
        );
      }
      totalBytes += file.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return NextResponse.json(
          { error: 'BATCH_SIZE_LIMIT_EXCEEDED', maxTotalBytes: MAX_TOTAL_BYTES },
          { status: 413 }
        );
      }
      inputs.push({
        filename: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml'),
      });
    }

    const expectedIban = String(form.get('expectedIban') ?? '').trim();
    const expectedVatId = String(form.get('expectedVatId') ?? '').trim();
    const expectedPoNumber = String(form.get('expectedPoNumber') ?? '').trim();
    const lang = String(form.get('lang') ?? 'de') === 'en' ? 'en' : 'de';

    const context: LocalBatchVerifyContext = {};
    if (expectedIban || expectedVatId) {
      context.defaultVendor = {
        status: 'approved',
        iban: expectedIban || undefined,
        vatId: expectedVatId || undefined,
      };
    }
    if (expectedPoNumber) {
      context.ordersByPoNumber = {
        [expectedPoNumber]: { poNumber: expectedPoNumber },
      };
    }

    const brand = detectBrandFromHost(getHeaderHost(req.headers));
    const batch = await verifyInvoiceBatchLocally(inputs, context);
    const htmlReport = renderBatchHtmlReport(batch, lang, brand);

    return NextResponse.json(
      { ok: true, brand, batch, htmlReport },
      { status: 200, headers: { 'cache-control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: 'BATCH_VERIFICATION_FAILED',
        code: err instanceof Error ? err.message : 'INVALID_REQUEST',
      },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }
}
