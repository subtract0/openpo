import { NextResponse, type NextRequest } from 'next/server';

const PRIMARY_HOSTS = new Set([
  'openpo.dev',
  'www.openpo.dev',
  'app.openpo.dev',
  'openpo-web.fly.dev',
  'openbeleg.de',
  'www.openbeleg.de',
  'verify.openbeleg.de',
]);

const OPENBELEG_HOSTS = new Set([
  'openbeleg.de',
  'www.openbeleg.de',
  'verify.openbeleg.de',
]);

function normalizeHostname(rawHost: string): string {
  return rawHost.toLowerCase().trim().split(':')[0] ?? '';
}

function isPrimaryHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().trim();
  const hostname = normalizeHostname(rawHost);
  if (PRIMARY_HOSTS.has(host) || PRIMARY_HOSTS.has(hostname)) return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return true;
  if (host.endsWith('.vercel.app')) return true;
  const extra = (process.env.OPENPO_PRIMARY_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(host) || extra.includes(hostname);
}

export function middleware(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').toLowerCase();
  const hostname = normalizeHostname(host);
  const { pathname, searchParams } = req.nextUrl;

  // Always expose public cryptographic JWKS & agent discovery files
  if (pathname.startsWith('/.well-known/')) {
    return NextResponse.next();
  }
  if (pathname === '/skill.md') {
    const target = req.nextUrl.clone();
    target.pathname = '/SKILL.md';
    return NextResponse.rewrite(target);
  }

  // Dual-mode agent settlement: GET https://po.openpo.dev/o/<token>?format=json -> proxy straight to API
  if (pathname.startsWith('/o/') && searchParams.get('format') === 'json') {
    const token = pathname.slice(3).split('/')[0] ?? '';
    // Pass 6 Fix #2: Hardened portal token validation prior to API rewrite
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      return new NextResponse('Bad Request', { status: 400 });
    }
    const apiBase = process.env.NEXT_PUBLIC_OPENPO_API_URL ?? 'https://api.openpo.dev';
    return NextResponse.rewrite(new URL(`/portal/o/${token}`, apiBase));
  }

  // Dual-Brand OpenBeleg.de Prüfstelle routing (same codebase & VPS, zero impact on openpo.dev)
  if (OPENBELEG_HOSTS.has(hostname)) {
    if (hostname === 'verify.openbeleg.de' && pathname === '/') {
      const target = req.nextUrl.clone();
      target.pathname = '/verify';
      return NextResponse.rewrite(target);
    }
    if (pathname === '/' || pathname === '/de') {
      const target = req.nextUrl.clone();
      target.pathname = '/openbeleg';
      return NextResponse.rewrite(target);
    }
    if (pathname === '/kriterien') {
      const target = req.nextUrl.clone();
      target.pathname = '/trust';
      return NextResponse.rewrite(target);
    }
  }

  // Also allow /kriterien cleanly on primary hosts
  if (pathname === '/kriterien') {
    const target = req.nextUrl.clone();
    target.pathname = '/trust';
    return NextResponse.rewrite(target);
  }

  // On po.openpo.dev or any white-label customer domain (po.acme.de), restrict strictly to /o/* routes
  if (!isPrimaryHost(host)) {
    if (
      pathname.startsWith('/o/') ||
      pathname.startsWith('/_next/') ||
      pathname === '/favicon.ico'
    ) {
      return NextResponse.next();
    }
    return new NextResponse('Not Found', { status: 404 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
