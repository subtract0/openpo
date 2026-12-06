import { NextResponse, type NextRequest } from 'next/server';
import { detectBrandFromHost, getHeaderHost } from '../../_lib/brand';
import { buildProtocolManifest } from '../../_lib/agent-discovery';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const brand = detectBrandFromHost(getHeaderHost(req.headers));
  return NextResponse.json(buildProtocolManifest(brand, 'openbeleg'), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
      'vary': 'Host',
      'access-control-allow-origin': '*',
    },
  });
}
