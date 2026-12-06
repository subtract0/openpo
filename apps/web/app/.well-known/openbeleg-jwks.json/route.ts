import { NextResponse, type NextRequest } from 'next/server';
import { buildOpenBelegJwks } from '@openpo/einvoice';
import {
  detectBrandFromHost,
  getHeaderHost,
  getIssuerBaseUrlForBrand,
  getReceiptSigningKeyPem,
} from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const keyPem = getReceiptSigningKeyPem();
  if (!keyPem) {
    return NextResponse.json(
      {
        error: 'SIGNING_KEY_NOT_CONFIGURED',
        keys: [],
      },
      {
        status: 503,
        headers: {
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        },
      }
    );
  }

  try {
    const brand = detectBrandFromHost(getHeaderHost(req.headers));
    const issuerBase = getIssuerBaseUrlForBrand(brand);
    const jwks = buildOpenBelegJwks(keyPem, issuerBase);
    return NextResponse.json(jwks, {
      status: 200,
      headers: {
        'content-type': 'application/jwk-set+json; charset=utf-8',
        'cache-control': 'public, max-age=3600, stale-while-revalidate=86400',
        'vary': 'Host',
        'access-control-allow-origin': '*',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'JWKS_DERIVATION_FAILED', keys: [] },
      { status: 500, headers: { 'cache-control': 'no-store' } }
    );
  }
}
