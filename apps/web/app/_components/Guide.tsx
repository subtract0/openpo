import type { ReactNode } from 'react';
import { SiteNav } from './SiteNav';
import { SiteFooter } from './SiteFooter';

export function Guide({
  title,
  intro,
  locale = 'en',
  brand,
  langSwitchHref,
  langSwitchLabel,
  children,
}: {
  title: string;
  intro: string;
  locale?: 'en' | 'de';
  brand?: 'openpo' | 'openbeleg';
  langSwitchHref?: string;
  langSwitchLabel?: string;
  children: ReactNode;
}) {
  return (
    <div lang={locale} className="min-h-screen bg-white text-neutral-900">
      <SiteNav locale={locale} brand={brand} />
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="text-4xl font-semibold tracking-tight text-neutral-950">{title}</h1>
          {langSwitchHref && langSwitchLabel && (
            <a
              href={langSwitchHref}
              className="mt-1 shrink-0 rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-900 hover:text-neutral-950"
            >
              {langSwitchLabel}
            </a>
          )}
        </div>
        <p className="mt-4 text-lg leading-relaxed text-neutral-700">{intro}</p>
        <div className="mt-9 space-y-8 border-t pt-8 leading-relaxed text-neutral-700 [&_a]:text-emerald-800 [&_a]:underline [&_a]:underline-offset-2 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-neutral-950 [&_h3]:mb-1.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-neutral-900 [&_pre]:my-4 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-neutral-950 [&_pre]:p-4 [&_pre]:text-sm [&_pre]:text-neutral-100">
          {children}
        </div>
      </main>
      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
