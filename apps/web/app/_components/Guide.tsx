import type { ReactNode } from 'react';
import { SiteNav } from './SiteNav';
import { SiteFooter } from './SiteFooter';

export function Guide({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <h1 className="text-4xl font-semibold tracking-tight text-neutral-950">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-neutral-700">{intro}</p>
        <div className="mt-9 space-y-8 border-t pt-8 leading-relaxed text-neutral-700 [&_a]:text-emerald-800 [&_a]:underline [&_a]:underline-offset-2 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-neutral-950 [&_pre]:my-4 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-neutral-950 [&_pre]:p-4 [&_pre]:text-sm [&_pre]:text-neutral-100">
          {children}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
