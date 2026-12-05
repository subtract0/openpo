import { NextResponse, type NextRequest } from 'next/server';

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

function renderRoundGoldenSealSvg(de: boolean): string {
  const star = buildStarburstPath(90, 90, 86, 77, 28);
  const topArcText = de ? 'MADE WITH OPENPO · EN 16931' : 'MADE WITH OPENPO · EN 16931';
  const bottomArcText = de ? 'XRECHNUNG 3.0 · ZUGFERD · OPENPO.DEV/TRUST' : 'XRECHNUNG 3.0 · ZUGFERD · OPENPO.DEV/TRUST';
  const subLabel = de ? 'EIGENPRÜFUNG' : 'SELF-CHECKED';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Made with OpenPO — EN 16931, XRechnung 3.0 &amp; ZUGFeRD">
  <defs>
    <linearGradient id="goldOuter" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f7e59d"/>
      <stop offset="32%" stop-color="#d4a738"/>
      <stop offset="68%" stop-color="#b2821c"/>
      <stop offset="100%" stop-color="#f3dc89"/>
    </linearGradient>
    <linearGradient id="goldRing" x1="100%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#8b6211"/>
      <stop offset="45%" stop-color="#f5e192"/>
      <stop offset="100%" stop-color="#9e7118"/>
    </linearGradient>
    <radialGradient id="emeraldCore" cx="35%" cy="30%" r="72%">
      <stop offset="0%" stop-color="#145643"/>
      <stop offset="100%" stop-color="#0a2b22"/>
    </radialGradient>
    <path id="topArc" d="M 28,90 A 62,62 0 1,1 152,90"/>
    <path id="botArc" d="M 152,90 A 62,62 0 1,1 28,90"/>
  </defs>
  <path d="${star}" fill="url(#goldOuter)" stroke="#8b6211" stroke-width="1.4"/>
  <circle cx="90" cy="90" r="73" fill="url(#goldRing)" stroke="#7a540d" stroke-width="1"/>
  <circle cx="90" cy="90" r="53" fill="url(#emeraldCore)" stroke="#f6e49b" stroke-width="2"/>
  <circle cx="90" cy="90" r="49" fill="none" stroke="#d4a738" stroke-width="0.8" stroke-dasharray="2.5 2"/>
  <text fill="#2a1d04" font-family="system-ui,-apple-system,sans-serif" font-size="8.7" font-weight="800" letter-spacing="1.15">
    <textPath href="#topArc" startOffset="50%" text-anchor="middle">${topArcText}</textPath>
  </text>
  <text fill="#2a1d04" font-family="system-ui,-apple-system,sans-serif" font-size="6.4" font-weight="700" letter-spacing="0.65">
    <textPath href="#botArc" startOffset="50%" text-anchor="middle">${bottomArcText}</textPath>
  </text>
  <text x="90" y="72" text-anchor="middle" fill="#f6e49b" font-family="system-ui,-apple-system,sans-serif" font-size="7.5" font-weight="700" letter-spacing="1.4">MADE WITH</text>
  <text x="90" y="94" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="18.5" font-weight="800" letter-spacing="-0.4">OpenPO</text>
  <rect x="55" y="101" width="70" height="14" rx="7" fill="url(#goldOuter)"/>
  <text x="90" y="111" text-anchor="middle" fill="#172a23" font-family="ui-monospace,SFMono-Regular,monospace" font-size="7.5" font-weight="800">EN 16931</text>
  <text x="90" y="126" text-anchor="middle" fill="#d9ecdf" font-family="system-ui,-apple-system,sans-serif" font-size="6.2" font-weight="600" letter-spacing="0.8">${subLabel}</text>
</svg>`;
}

function renderPillBadgeSvg(de: boolean): string {
  const star = buildStarburstPath(24, 24, 17.5, 15, 16);
  const sub = de
    ? 'EN 16931 · XRechnung 3.0.2 &amp; ZUGFeRD · openpo.dev/trust'
    : 'EN 16931 · XRechnung 3.0.2 &amp; ZUGFeRD · openpo.dev/trust';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="310" height="48" viewBox="0 0 310 48" role="img" aria-label="Made with OpenPO — EN 16931 / XRechnung 3.0 / ZUGFeRD">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f7e59d"/>
      <stop offset="50%" stop-color="#d4a738"/>
      <stop offset="100%" stop-color="#9e7118"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="308" height="46" rx="23" fill="#0d2f25" stroke="url(#g)" stroke-width="2"/>
  <path d="${star}" fill="url(#g)" stroke="#7a540d" stroke-width="0.7"/>
  <circle cx="24" cy="24" r="11" fill="#0d2f25" stroke="#f7e59d" stroke-width="1"/>
  <text x="24" y="27" text-anchor="middle" fill="#f7e59d" font-family="system-ui,-apple-system,sans-serif" font-size="7.5" font-weight="800">OP</text>
  <text x="50" y="21" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="12.5" font-weight="800">Made with OpenPO</text>
  <text x="50" y="35" fill="#f4df90" font-family="ui-monospace,SFMono-Regular,monospace" font-size="8.2" font-weight="600">${sub}</text>
</svg>`;
}

function renderCompactBadgeSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="214" height="28" viewBox="0 0 214 28" role="img" aria-label="Made with OpenPO · EN 16931">
  <defs>
    <linearGradient id="cg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#f4df90"/>
      <stop offset="100%" stop-color="#c99827"/>
    </linearGradient>
  </defs>
  <rect x="0.75" y="0.75" width="212.5" height="26.5" rx="6" fill="#0d2f25" stroke="#c99827" stroke-width="1.5"/>
  <rect x="122" y="4" width="87" height="20" rx="4" fill="url(#cg)"/>
  <text x="12" y="18" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="10.5" font-weight="700">Made with OpenPO</text>
  <text x="165.5" y="17.5" text-anchor="middle" fill="#13251f" font-family="ui-monospace,SFMono-Regular,monospace" font-size="9.5" font-weight="800">EN 16931</text>
</svg>`;
}

export async function GET(req: NextRequest) {
  const style = req.nextUrl.searchParams.get('style') ?? 'seal';
  const de = req.nextUrl.searchParams.get('lang') !== 'en';

  const svg =
    style === 'pill'
      ? renderPillBadgeSvg(de)
      : style === 'compact'
        ? renderCompactBadgeSvg()
        : renderRoundGoldenSealSvg(de);

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=3600, stale-while-revalidate=86400',
      'x-content-type-options': 'nosniff',
    },
  });
}
