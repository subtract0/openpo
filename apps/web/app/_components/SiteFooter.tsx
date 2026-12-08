'use client';

import { useEffect, useState } from 'react';

export function SiteFooter({
  locale = 'en',
  brand: initialBrand,
}: {
  locale?: 'en' | 'de';
  brand?: 'openpo' | 'openbeleg';
}) {
  const [brand, setBrand] = useState<'openpo' | 'openbeleg'>(initialBrand ?? 'openpo');
  useEffect(() => {
    if (!initialBrand && typeof window !== 'undefined') {
      const h = window.location.hostname.toLowerCase();
      if (h === 'openbeleg.de' || h.endsWith('.openbeleg.de')) {
        setBrand('openbeleg');
      }
    }
  }, [initialBrand]);

  const de = locale === 'de';
  const isBeleg = brand === 'openbeleg';

  return (
    <footer className="border-t bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 px-5 py-8 text-sm text-neutral-600 sm:px-8">
        <span className="font-semibold text-neutral-800">
          {isBeleg ? 'OpenBeleg · powered by OpenPO' : 'OpenPO'}
        </span>
        <div className="flex flex-wrap gap-x-5 gap-y-2 [&_a:hover]:underline">
          <a href={isBeleg ? '/kriterien' : de ? '/trust?lang=de' : '/trust'}>
            {isBeleg ? 'Prüfkriterien' : de ? 'Siegel & Normen' : 'Trust & Standards'}
          </a>
          <a href={de ? '/verify?lang=de' : '/verify'}>
            {de ? 'Prüfnachweis' : 'Verify receipt'}
          </a>
          <a href="/.well-known/openbeleg-jwks.json">Ed25519 JWKS</a>
          <a href={de ? '/developers?lang=de' : '/developers'}>
            {de ? 'Entwickler' : 'Developers'}
          </a>
          <a href="/benchmark">Benchmark</a>
          <a href="/billing">{de ? 'Preise' : 'Plans'}</a>
          <a href="/docs">{de ? 'Anleitung' : 'Guide'}</a>
          <a href="/dashboard">{de ? 'Arbeitsbereich' : 'Workspace'}</a>
          <a href="/privacy">{de ? 'Datenschutz' : 'Privacy'}</a>
          <a href="/terms">{de ? 'AGB-Entwurf' : 'Draft terms'}</a>
          <a href="/dpa">{de ? 'AVV-Entwurf' : 'Draft DPA'}</a>
          <a href="/impressum">Impressum</a>
          <a href="https://github.com/subtract0/openpo">{de ? 'Quellcode' : 'Source code'}</a>
        </div>
      </div>
    </footer>
  );
}
