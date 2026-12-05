export function SiteNav({ locale = 'en' }: { locale?: 'en' | 'de' }) {
  const de = locale === 'de';
  return (
    <nav aria-label={de ? 'Hauptnavigation' : 'Main navigation'} className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-5 sm:px-8">
        <a href={de ? '/de' : '/'} className="text-xl font-bold tracking-tight text-neutral-950">
          <span className="text-emerald-700">Open</span>PO
        </a>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-700">
          <a className="hover:underline" href={de ? '/check?lang=de' : '/check'}>{de ? 'Rechnung prüfen' : 'Check invoice'}</a>
          <a className="hover:underline" href={de ? '/generate?lang=de' : '/generate'}>{de ? 'XRechnung erstellen' : 'Create XRechnung'}</a>
          <a className="hover:underline" href={de ? '/trust?lang=de' : '/trust'}>{de ? 'Siegel & Normen' : 'Trust & Standards'}</a>
          <a className="hover:underline" href="/developers">{de ? 'Entwickler' : 'Developers'}</a>
          <a className="hover:underline" href="/billing">{de ? 'Tarife' : 'Plans'}</a>
          <a className="rounded border px-2 py-1 text-xs" href={de ? '/' : '/de'} hrefLang={de ? 'en' : 'de'}
             aria-label={de ? 'English homepage' : 'Deutsche Startseite'}>{de ? 'EN' : 'DE'}</a>
        </div>
      </div>
    </nav>
  );
}
