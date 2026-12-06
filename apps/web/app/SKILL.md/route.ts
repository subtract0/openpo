import { NextResponse, type NextRequest } from 'next/server';
import { detectBrandFromHost, getHeaderHost } from '../_lib/brand';
import { buildSkillMd } from '../_lib/agent-discovery';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const brand = detectBrandFromHost(getHeaderHost(req.headers));
  const body = buildSkillMd(brand);
  return new NextResponse(body, {
    status: 200,
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
      'vary': 'Host',
      'access-control-allow-origin': '*',
    },
  });
}
