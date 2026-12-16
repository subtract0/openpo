import { NextResponse, type NextRequest } from 'next/server';
import { INVOICE_SEAL, type VerificationBrand } from '@openpo/einvoice';
import { detectBrandFromHost, getHeaderHost } from '../../_lib/brand';

export const runtime = 'nodejs';

function buildStarburstPath(cx: number, cy: number, outerR: number, innerR: number, points: number): string {
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = (cx + Math.cos(angle) * r).toFixed(2);
    const y = (cy + Math.sin(angle) * r).toFixed(2);
    coords.push(`${i === 0 ? 'M' : 'L'}${x} ${y}`);
  }
  return `${coords.join(' ')} Z`;
}

function renderRoundGoldenSealSvg(de: boolean, brand: VerificationBrand): string {
  const name = brand === 'openbeleg' ? 'OpenBeleg' : 'OpenPO';
  const label = de ? 'Automatisierte Eigenprüfung' : 'Automated self-check';
  const { radius, gold, path } = INVOICE_SEAL;
  // White paper under the lettering and check on dark backgrounds.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="${-radius} ${-radius} ${2 * radius} ${2 * radius}" role="img" aria-label="${name} · EN 16931 · ${label}">
  <circle r="820" fill="#fff"/>
  <path fill="rgb(${gold.join(',')})" d="${path[brand]}"/>
</svg>`;
}

function renderPillBadgeSvg(brand: VerificationBrand): string {
  const isBeleg = brand === 'openbeleg';
  const name = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const mono = isBeleg ? 'OB' : 'OP';
  const domain = isBeleg ? 'openbeleg.de/kriterien' : 'openpo.dev/trust';
  const star = buildStarburstPath(24, 24, 17.5, 15, 16);
  const sub = `EN 16931 · XRechnung 3.0.2 &amp; ZUGFeRD · ${domain}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="322" height="48" viewBox="0 0 322 48" role="img" aria-label="Made with ${name} — EN 16931 / XRechnung 3.0 / ZUGFeRD">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f7e59d"/>
      <stop offset="50%" stop-color="#d4a738"/>
      <stop offset="100%" stop-color="#9e7118"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="320" height="46" rx="23" fill="#0d2f25" stroke="url(#g)" stroke-width="2"/>
  <path d="${star}" fill="url(#g)" stroke="#7a540d" stroke-width="0.7"/>
  <circle cx="24" cy="24" r="11" fill="#0d2f25" stroke="#f7e59d" stroke-width="1"/>
  <text x="24" y="27" text-anchor="middle" fill="#f7e59d" font-family="system-ui,-apple-system,sans-serif" font-size="7.5" font-weight="800">${mono}</text>
  <text x="50" y="21" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="12.5" font-weight="800">Made with ${name}</text>
  <text x="50" y="35" fill="#f4df90" font-family="ui-monospace,SFMono-Regular,monospace" font-size="8.0" font-weight="600">${sub}</text>
</svg>`;
}

function renderCompactBadgeSvg(brand: VerificationBrand): string {
  const isBeleg = brand === 'openbeleg';
  const name = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const width = isBeleg ? 232 : 214;
  const pillX = isBeleg ? 140 : 122;
  const pillTextX = pillX + 43.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" viewBox="0 0 ${width} 28" role="img" aria-label="Made with ${name} · EN 16931">
  <defs>
    <linearGradient id="cg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#f4df90"/>
      <stop offset="100%" stop-color="#c99827"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="26.5" rx="6" fill="#0d2f25" stroke="#c99827" stroke-width="1.5"/>
  <rect x="${pillX}" y="4" width="87" height="20" rx="4" fill="url(#cg)"/>
  <text x="12" y="18" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="10.5" font-weight="700">Made with ${name}</text>
  <text x="${pillTextX}" y="17.5" text-anchor="middle" fill="#13251f" font-family="ui-monospace,SFMono-Regular,monospace" font-size="9.5" font-weight="800">EN 16931</text>
</svg>`;
}

export async function GET(req: NextRequest) {
  const style = req.nextUrl.searchParams.get('style') ?? 'seal';
  const de = req.nextUrl.searchParams.get('lang') !== 'en';
  const brandParam = req.nextUrl.searchParams.get('brand');
  const brand: VerificationBrand =
    brandParam === 'openbeleg' || brandParam === 'openpo'
      ? brandParam
      : detectBrandFromHost(getHeaderHost(req.headers));

  const svg =
    style === 'pill'
      ? renderPillBadgeSvg(brand)
      : style === 'compact'
        ? renderCompactBadgeSvg(brand)
        : renderRoundGoldenSealSvg(de, brand);

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=3600, stale-while-revalidate=86400',
      'vary': 'Host',
      'x-content-type-options': 'nosniff',
    },
  });
}
