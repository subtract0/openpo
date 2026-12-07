import { NextResponse, type NextRequest } from 'next/server';
import {
  buildXRechnungCiiXml,
  buildZugferdHybridPdf,
  inspectEn16931Invoice,
  signVerificationReceipt,
  validateXRechnungInput,
  XRechnungValidationError,
  type VerificationBrand,
  type XRechnungPoFlipInput,
} from '@openpo/einvoice';
import {
  detectBrandFromHost,
  getHeaderHost,
  getIssuerBaseUrlForBrand,
  getReceiptSigningKeyPem,
} from '../../_lib/brand';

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

type GeneratePayload = XRechnungPoFlipInput & {
  format?: 'xml' | 'zugferd_pdf';
  locale?: 'de' | 'en';
  brand?: VerificationBrand;
};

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
    const body = (await req.json()) as GeneratePayload;
    const validation = validateXRechnungInput(body);
    if (!validation.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: 'XRECHNUNG_VALIDATION_FAILED',
          issues: validation.issues,
        },
        { status: 422, headers: { 'cache-control': 'no-store' } }
      );
    }

    const brand: VerificationBrand =
      body.brand === 'openbeleg' || body.brand === 'openpo'
        ? body.brand
        : detectBrandFromHost(getHeaderHost(req.headers));
    const issuerBaseUrl = getIssuerBaseUrlForBrand(brand);

    if (body.format === 'zugferd_pdf') {
      const hybrid = await buildZugferdHybridPdf(body, {
        locale: body.locale === 'en' ? 'en' : 'de',
        brand,
      });
      return new NextResponse(Buffer.from(hybrid.pdfBytes), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': `attachment; filename="${hybrid.filename}"`,
          'x-openpo-xml-sha256': hybrid.xmlSha256,
          'x-openpo-page-count': String(hybrid.pageCount),
          'cache-control': 'no-store',
        },
      });
    }

    const built = buildXRechnungCiiXml(body);
    const inspection = await inspectEn16931Invoice(
      new TextEncoder().encode(built.xml),
      'application/xml',
      {
        expectedIban: body.sellerIban,
        expectedPoNumber: body.poNumber?.trim() || undefined,
      }
    );

    const signingKeyPem = getReceiptSigningKeyPem();
    const receipt = signingKeyPem
      ? signVerificationReceipt(inspection, signingKeyPem, { brand, issuerBaseUrl })
      : null;

    return NextResponse.json(
      {
        ok: true,
        brand,
        taxRegime: built.taxRegime,
        filename: built.filename,
        invoiceTypeCode: built.invoiceTypeCode,
        xml: built.xml,
        xmlSha256: inspection.rawXmlSha256,
        totals: {
          netMinor: built.totals.netMinor.toString(),
          vatMinor: built.totals.vatMinor.toString(),
          grossMinor: built.totals.grossMinor.toString(),
          prepaidMinor: built.totals.prepaidMinor.toString(),
          duePayableMinor: built.totals.duePayableMinor.toString(),
          netFormatted: built.totals.netFormatted,
          vatFormatted: built.totals.vatFormatted,
          grossFormatted: built.totals.grossFormatted,
          prepaidFormatted: built.totals.prepaidFormatted,
          duePayableFormatted: built.totals.duePayableFormatted,
        },
        inspection,
        ...(receipt ? { receipt, jwksUrl: `${issuerBaseUrl}/.well-known/openbeleg-jwks.json` } : {}),
      },
      { status: 200, headers: { 'cache-control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof XRechnungValidationError) {
      return NextResponse.json(
        { ok: false, error: 'XRECHNUNG_VALIDATION_FAILED', issues: err.issues },
        { status: 422, headers: { 'cache-control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'XRECHNUNG_GENERATION_FAILED',
        code: err instanceof Error ? err.message : 'INVALID_PAYLOAD',
      },
      { status: 400, headers: { 'cache-control': 'no-store' } }
    );
  }
}
