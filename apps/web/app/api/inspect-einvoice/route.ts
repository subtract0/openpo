import { NextResponse, type NextRequest } from 'next/server';
import {
  buildDemoZugferdPdfBytes,
  DEMO_EN16931_SAMPLES,
  DEMO_ZUGFERD_SAMPLE_META,
  inspectEn16931Invoice,
  signVerificationReceipt,
} from '@openpo/einvoice';
import {
  detectBrandFromHost,
  getHeaderHost,
  getIssuerBaseUrlForBrand,
  getReceiptSigningKeyPem,
} from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 2 * 1024 * 1024;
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

const XML_SAMPLE_BY_ID: Record<
  string,
  (typeof DEMO_EN16931_SAMPLES)[keyof typeof DEMO_EN16931_SAMPLES]
> = {
  'clean-xrechnung': DEMO_EN16931_SAMPLES.cleanXrechnung,
  'prepaid-xrechnung': DEMO_EN16931_SAMPLES.prepaidXrechnung,
  'fraud-iban-swap': DEMO_EN16931_SAMPLES.fraudIbanSwap,
  'math-tampered-cii': DEMO_EN16931_SAMPLES.mathTamperedCii,
};

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('download') ?? '';
  if (id === DEMO_ZUGFERD_SAMPLE_META.id) {
    const pdfBytes = await buildDemoZugferdPdfBytes();
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${DEMO_ZUGFERD_SAMPLE_META.filename}"`,
        'cache-control': 'public, max-age=3600',
      },
    });
  }
  const xmlSample = XML_SAMPLE_BY_ID[id];
  if (!xmlSample) {
    return NextResponse.json({ error: 'UNKNOWN_SAMPLE_ID' }, { status: 404 });
  }
  return new NextResponse(xmlSample.xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'content-disposition': `attachment; filename="${xmlSample.filename}"`,
      'cache-control': 'public, max-age=3600',
    },
  });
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

  const contentType = (req.headers.get('content-type') ?? '').toLowerCase();
  let bytes: Uint8Array;
  let mimeType = 'application/xml';
  let expectedIban: string | undefined;
  let expectedPoNumber: string | undefined;
  let expectedNetEur: string | undefined;
  let expectedGrossEur: string | undefined;

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return NextResponse.json({ error: 'MISSING_FILE_FIELD' }, { status: 400 });
      }
      if (file.size === 0 || file.size > MAX_BYTES) {
        return NextResponse.json(
          { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_BYTES },
          { status: 413 }
        );
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      mimeType =
        file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml');
      expectedIban = String(form.get('expectedIban') ?? '').trim() || undefined;
      expectedPoNumber = String(form.get('expectedPoNumber') ?? '').trim() || undefined;
      expectedNetEur = String(form.get('expectedNetEur') ?? '').trim() || undefined;
      expectedGrossEur = String(form.get('expectedGrossEur') ?? '').trim() || undefined;
    } else {
      const body = (await req.json()) as {
        sampleId?: string;
        xml?: string;
        expectedIban?: string;
        expectedPoNumber?: string;
        expectedNetEur?: string;
        expectedGrossEur?: string;
      };
      if (body.sampleId === DEMO_ZUGFERD_SAMPLE_META.id) {
        bytes = await buildDemoZugferdPdfBytes();
        mimeType = DEMO_ZUGFERD_SAMPLE_META.mimeType;
        expectedIban = body.expectedIban?.trim() || DEMO_ZUGFERD_SAMPLE_META.expectedIban;
        expectedPoNumber = body.expectedPoNumber?.trim() || DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber;
        expectedNetEur = body.expectedNetEur?.trim() || DEMO_ZUGFERD_SAMPLE_META.expectedNetEur;
        expectedGrossEur = body.expectedGrossEur?.trim() || undefined;
      } else {
        const sample = body.sampleId ? XML_SAMPLE_BY_ID[body.sampleId] : undefined;
        if (sample) {
          bytes = new TextEncoder().encode(sample.xml);
          mimeType = sample.mimeType;
          expectedIban = body.expectedIban?.trim() || sample.expectedIban;
          expectedPoNumber = body.expectedPoNumber?.trim() || sample.expectedPoNumber;
          expectedNetEur = body.expectedNetEur?.trim() || sample.expectedNetEur;
          expectedGrossEur = body.expectedGrossEur?.trim() || undefined;
        } else if (typeof body.xml === 'string' && body.xml.trim().length > 0) {
          const encoded = new TextEncoder().encode(body.xml);
          if (encoded.byteLength > MAX_BYTES) {
            return NextResponse.json(
              { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_BYTES },
              { status: 413 }
            );
          }
          bytes = encoded;
          mimeType = 'application/xml';
          expectedIban = body.expectedIban?.trim() || undefined;
          expectedPoNumber = body.expectedPoNumber?.trim() || undefined;
          expectedNetEur = body.expectedNetEur?.trim() || undefined;
          expectedGrossEur = body.expectedGrossEur?.trim() || undefined;
        } else {
          return NextResponse.json({ error: 'MISSING_SAMPLE_OR_XML' }, { status: 400 });
        }
      }
    }

    const report = await inspectEn16931Invoice(bytes, mimeType, {
      expectedIban,
      expectedPoNumber,
      expectedNetEur,
      expectedGrossEur,
    });

    const signingKey = getReceiptSigningKeyPem();
    const brand = detectBrandFromHost(getHeaderHost(req.headers));
    let receipt = null;
    if (signingKey) {
      try {
        receipt = signVerificationReceipt(report, signingKey, {
          brand,
          issuerBaseUrl: getIssuerBaseUrlForBrand(brand),
        });
      } catch {
        receipt = null;
      }
    }

    return NextResponse.json(
      receipt ? { ...report, receipt } : report,
      {
        status: 200,
        headers: { 'cache-control': 'no-store' },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: 'EINVOICE_INSPECTION_FAILED',
        code: err instanceof Error ? err.message : 'PARSE_ERROR',
      },
      { status: 422, headers: { 'cache-control': 'no-store' } }
    );
  }
}
