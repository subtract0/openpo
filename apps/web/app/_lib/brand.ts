import type { Metadata, MetadataRoute } from 'next';
import type { VerificationBrand } from '@openpo/einvoice';

export interface HeaderLookupLike {
  get(name: string): string | null;
}

export function getHeaderHost(headersLike: HeaderLookupLike): string {
  const forwarded = headersLike.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return headersLike.get('host')?.trim() ?? '';
}

export function normalizeHostname(rawHost: string | null | undefined): string {
  return (rawHost ?? '').toLowerCase().trim().split(':')[0] ?? '';
}

export function detectBrandFromHost(rawHost: string | null | undefined): VerificationBrand {
  const host = normalizeHostname(rawHost);
  if (host === 'openbeleg.de' || host.endsWith('.openbeleg.de')) {
    return 'openbeleg';
  }
  return 'openpo';
}

export function isVerifySubdomain(rawHost: string | null | undefined): boolean {
  return normalizeHostname(rawHost) === 'verify.openbeleg.de';
}

export function getReceiptSigningKeyPem(): string | null {
  const dedicated = process.env.OPENBELEG_SIGNING_PRIVATE_KEY_PEM?.trim();
  if (dedicated) return dedicated;
  const shared = process.env.OPENPO_LEASE_PRIVATE_KEY_PEM?.trim();
  if (shared) return shared;
  return null;
}

export function getIssuerBaseUrlForBrand(brand: VerificationBrand): string {
  return brand === 'openbeleg' ? 'https://openbeleg.de' : 'https://openpo.dev';
}

export function getBrandContactInfo(brand: VerificationBrand): {
  brandName: string;
  domain: string;
  primaryEmail: string;
} {
  if (brand === 'openbeleg') {
    return {
      brandName: 'OpenBeleg',
      domain: 'openbeleg.de',
      primaryEmail: 'info@openbeleg.de',
    };
  }
  return {
    brandName: 'OpenPO',
    domain: 'openpo.dev',
    primaryEmail: 'contact@openpo.dev',
  };
}

export function getRootMetadataForHost(rawHost: string | null | undefined): {
  brand: VerificationBrand;
  lang: 'de' | 'en';
  metadata: Metadata;
} {
  const brand = detectBrandFromHost(rawHost);
  if (brand === 'openbeleg') {
    const isVerify = isVerifySubdomain(rawHost);
    const title = isVerify
      ? 'OpenBeleg Verify | E-Rechnung & Ed25519-Prüfnachweis verifizieren'
      : 'OpenBeleg | Offene technische Prüfstelle für E-Rechnungen (EN 16931)';
    const description = isVerify
      ? 'Empfangene ZUGFeRD-PDFs, XRechnungen und Ed25519-Prüfnachweise kostenlos auf Rechenregeln, SHA-256-Integrität und IBAN-Abweichungen verifizieren — ohne Login, ohne Speicherung.'
      : 'XRechnung 3.0.2 & ZUGFeRD 2.4/2.5 kostenlos prüfen, erstellen und mit kryptografischem Ed25519-Prüfnachweis, PDF-Prüfbericht samt QR-Code und Goldsiegel versehen.';
    return {
      brand,
      lang: 'de',
      metadata: {
        metadataBase: new URL(isVerify ? 'https://verify.openbeleg.de' : 'https://openbeleg.de'),
        title,
        description,
        openGraph: {
          type: 'website',
          locale: 'de_DE',
          siteName: 'OpenBeleg',
          title,
          description,
        },
        twitter: {
          card: 'summary_large_image',
          title,
          description,
        },
      },
    };
  }

  const title = 'OpenPO | Invoice checks before payment';
  const description =
    'Compare invoices with purchase orders, receipts and approved supplier bank details. Try a sample, inspect a discrepancy and see what finance needs to review.';
  return {
    brand,
    lang: 'en',
    metadata: {
      metadataBase: new URL('https://openpo.dev'),
      title,
      description,
      openGraph: { type: 'website', siteName: 'OpenPO', title, description },
      twitter: { card: 'summary_large_image', title, description },
    },
  };
}

export type BrandedRouteKey = 'verify' | 'generate' | 'check' | 'trust';

export function getRouteMetadataForHost(
  rawHost: string | null | undefined,
  route: BrandedRouteKey
): Metadata {
  const isBeleg = detectBrandFromHost(rawHost) === 'openbeleg';
  const siteName = isBeleg ? 'OpenBeleg' : 'OpenPO';

  const map: Record<BrandedRouteKey, { title: string; description: string }> = isBeleg
    ? {
        verify: {
          title: 'E-Rechnung & Prüfnachweis verifizieren | OpenBeleg',
          description:
            'ZUGFeRD-PDFs, XRechnungen und Ed25519-Prüfnachweise kostenlos im Arbeitsspeicher verifizieren — inkl. PDF-Prüfbericht mit QR-Code und eingebettetem JSON-Nachweis.',
        },
        generate: {
          title: 'XRechnung 3.0 & ZUGFeRD-PDF kostenlos erstellen | OpenBeleg',
          description:
            'Mehrseitige ZUGFeRD-Hybrid-PDFs und XRechnung 3.0.2 XML inkl. Skonto (BR-DE-18), Anzahlung (BT-113/115) und OpenBeleg-Goldsiegel ohne Login erzeugen.',
        },
        check: {
          title: 'XRechnung & ZUGFeRD Einzel- und Stapelprüfung | OpenBeleg',
          description:
            'Bis zu 15 E-Rechnungen gleichzeitig auf EN-16931-Rechenregeln, Pflichtfelder und IBAN-Abweichungen prüfen — kostenlos und ohne Dateispeicherung.',
        },
        trust: {
          title: 'Offene Prüfkriterien, Ed25519-Siegel & Normenradar | OpenBeleg',
          description:
            'Alle automatisierten EN-16931-/XRechnung-Prüfkriterien, §-5a-UWG-Abgrenzung, öffentlicher Ed25519-JWKS-Schlüssel und einbettbare OpenBeleg-Siegel.',
        },
      }
    : {
        verify: {
          title: 'Verify e-invoice & Ed25519 receipt | OpenPO',
          description:
            'Verify received ZUGFeRD PDFs, XRechnung XML files, and signed Ed25519 receipts against SHA-256 fingerprints and supplier IBANs in seconds.',
        },
        generate: {
          title: 'Create XRechnung 3.0 & ZUGFeRD PDF | OpenPO',
          description:
            'Generate EN 16931 / XRechnung 3.0.2 CII XML or multi-page ZUGFeRD Hybrid PDFs with BR-DE-18 Skonto and BT-115 due payable — free with zero storage.',
        },
        check: {
          title: 'Check XRechnung & ZUGFeRD invoices | OpenPO',
          description:
            'Run deterministic EN 16931 math, BT-115 prepayment, and IBAN-swap checks on single invoices or up to 15 files in a batch.',
        },
        trust: {
          title: 'Open verification criteria, standards & seal | OpenPO',
          description:
            'Inspect every deterministic EN 16931 / XRechnung 3.0.2 check, legal scope boundaries, and embeddable verification badges.',
        },
      };

  const entry = map[route];
  return {
    title: entry.title,
    description: entry.description,
    openGraph: {
      type: 'website',
      siteName,
      title: entry.title,
      description: entry.description,
    },
    twitter: {
      card: 'summary_large_image',
      title: entry.title,
      description: entry.description,
    },
  };
}

export function getRobotsForHost(rawHost: string | null | undefined): MetadataRoute.Robots {
  if (detectBrandFromHost(rawHost) === 'openbeleg') {
    return {
      rules: [
        {
          userAgent: '*',
          allow: [
            '/',
            '/verify',
            '/check',
            '/generate',
            '/kriterien',
            '/trust',
            '/billing',
            '/privacy',
            '/terms',
            '/dpa',
            '/impressum',
            '/.well-known/openbeleg-jwks.json',
          ],
          disallow: ['/o/', '/api/', '/dashboard'],
        },
      ],
      sitemap: 'https://openbeleg.de/sitemap.xml',
    };
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/de',
          '/check',
          '/generate',
          '/verify',
          '/trust',
          '/docs',
          '/developers',
          '/billing',
          '/privacy',
          '/terms',
          '/dpa',
          '/impressum',
          '/.well-known/openbeleg-jwks.json',
        ],
        disallow: ['/o/', '/api/', '/dashboard'],
      },
    ],
    sitemap: 'https://openpo.dev/sitemap.xml',
  };
}

export function getSitemapForHost(rawHost: string | null | undefined): MetadataRoute.Sitemap {
  if (detectBrandFromHost(rawHost) === 'openbeleg') {
    const primaryPaths = [
      '/',
      '/verify',
      '/check',
      '/generate',
      '/kriterien',
      '/billing',
      '/privacy',
      '/terms',
      '/dpa',
      '/impressum',
    ];
    return [
      ...primaryPaths.map((path) => ({ url: `https://openbeleg.de${path}` })),
      { url: 'https://verify.openbeleg.de/' },
    ];
  }

  return [
    '/',
    '/de',
    '/check',
    '/generate',
    '/trust',
    '/verify',
    '/docs',
    '/developers',
    '/billing',
    '/privacy',
    '/terms',
    '/dpa',
    '/impressum',
  ].map((path) => ({ url: `https://openpo.dev${path}` }));
}
