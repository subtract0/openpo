'use client';

import { useEffect, useState } from 'react';

export function SiteNav({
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
  const homeHref = isBeleg ? '/' : de ? '/de' : '/';

  return (
    <nav aria-label={de ? 'Hauptnavigation' : 'Main navigation'} className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-5 sm:px-8">
        <a href={homeHref} className="text-xl font-bold tracking-tight text-neutral-950">
          <span className="text-emerald-700">Open</span>
          {isBeleg ? 'Beleg' : 'PO'}
        </a>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-700">
          {!isBeleg && (
            <a className="font-medium text-neutral-900 hover:underline" href={de ? '/developers?lang=de' : '/developers'}>
              {de ? 'Entwickler' : 'Developers'}
            </a>
          )}
          <a className="hover:underline" href={de ? '/check?lang=de' : '/check'}>
            {de ? 'Rechnung prüfen' : 'Check invoice'}
          </a>
          <a className="hover:underline" href={de ? '/generate?lang=de' : '/generate'}>
            {de ? 'E-Rechnung erstellen' : 'Create e-invoice'}
          </a>
          <a className="hover:underline" href={de ? '/verify?lang=de' : '/verify'}>
            {de ? 'Prüfnachweis' : 'Verify receipt'}
          </a>
          <a className="hover:underline" href={de ? '/benchmark?lang=de' : '/benchmark'}>
            Benchmark
          </a>
          {isBeleg && (
            <>
              <a className="hover:underline" href="/kriterien">
                Prüfkriterien
              </a>
              <a className="hover:underline" href="/developers">
                Entwickler
              </a>
            </>
          )}
          <a className="hover:underline" href={de ? '/billing?lang=de' : '/billing'}>
            {de ? 'Preise' : 'Pricing'}
          </a>
          {isBeleg ? (
            <a
              className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
              href="https://openpo.dev"
            >
              OpenPO Engine →
            </a>
          ) : (
            <a
              className="rounded border px-2 py-1 text-xs"
              href={de ? '/' : '/de'}
              hrefLang={de ? 'en' : 'de'}
              aria-label={de ? 'English homepage' : 'Deutsche Startseite'}
            >
              {de ? 'EN' : 'DE'}
            </a>
          )}
        </div>
      </div>
    </nav>
  );
}
