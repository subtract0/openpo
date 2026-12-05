export function SiteFooter({ locale = 'en' }: { locale?: 'en' | 'de' }) {
  const de = locale === 'de';
  return (
    <footer className="border-t bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 px-5 py-8 text-sm text-neutral-600 sm:px-8">
        <span className="font-semibold text-neutral-800">OpenPO</span>
        <div className="flex flex-wrap gap-x-5 gap-y-2 [&_a:hover]:underline">
          <a href={de ? '/trust?lang=de' : '/trust'}>{de ? 'Siegel & Normen' : 'Trust & Standards'}</a>
          <a href={de ? '/verify?lang=de' : '/verify'}>{de ? 'Beleg verifizieren' : 'Verify seal'}</a>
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
