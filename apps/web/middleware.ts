import { NextResponse, type NextRequest } from 'next/server';

const PRIMARY_HOSTS = new Set([
  'openpo.dev',
  'www.openpo.dev',
  'app.openpo.dev',
  'localhost:3000',
  '127.0.0.1:3000',
]);

export function middleware(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').toLowerCase();
  const { pathname, searchParams } = req.nextUrl;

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

  // On po.openpo.dev or any white-label customer domain (po.acme.de), restrict strictly to /o/* routes
  if (!PRIMARY_HOSTS.has(host) && !host.endsWith('.vercel.app')) {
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
