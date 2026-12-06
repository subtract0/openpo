import { NextResponse, type NextRequest } from 'next/server';
import {
  buildOpenBelegJwks,
  extractEmbeddedReceiptFromPdf,
  verifyVerificationReceipt,
} from '@openpo/einvoice';
import { getReceiptSigningKeyPem } from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const keyPem = getReceiptSigningKeyPem();
  if (!keyPem) {
    return NextResponse.json(
      { valid: false, reason: 'SIGNING_KEY_NOT_CONFIGURED' },
      { status: 503, headers: { 'cache-control': 'no-store' } }
    );
  }

  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

  try {
    let candidate: unknown;
    let source: 'json' | 'pdf_attachment' = 'json';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return NextResponse.json(
          { valid: false, reason: 'MISSING_FILE_FIELD' },
          { status: 400, headers: { 'cache-control': 'no-store' } }
        );
      }
      if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { valid: false, reason: 'FILE_SIZE_OUT_OF_RANGE' },
          { status: 413, headers: { 'cache-control': 'no-store' } }
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isPdf =
        file.type === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf') ||
        (bytes.length >= 5 && new TextDecoder('ascii').decode(bytes.subarray(0, 5)) === '%PDF-');

      if (isPdf) {
        const extracted = await extractEmbeddedReceiptFromPdf(bytes);
        if (!extracted) {
          return NextResponse.json(
            { valid: false, reason: 'NO_EMBEDDED_RECEIPT_IN_PDF' },
            { status: 422, headers: { 'cache-control': 'no-store' } }
          );
        }
        candidate = extracted;
        source = 'pdf_attachment';
      } else {
        candidate = JSON.parse(new TextDecoder('utf-8').decode(bytes));
      }
    } else {
      const body = (await req.json()) as { receipt?: unknown } | Record<string, unknown>;
      candidate =
        body && typeof body === 'object' && 'receipt' in body && body.receipt
          ? body.receipt
          : body;
    }

    const jwks = buildOpenBelegJwks(keyPem);
    const result = verifyVerificationReceipt(candidate, jwks);
    return NextResponse.json(
      { ...result, source },
      {
        status: result.valid ? 200 : 422,
        headers: { 'cache-control': 'no-store' },
      }
    );
  } catch {
    return NextResponse.json(
      { valid: false, reason: 'INVALID_JSON_PAYLOAD' },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }
}
