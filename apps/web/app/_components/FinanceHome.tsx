import { SiteNav } from './SiteNav';
import { SiteFooter } from './SiteFooter';
import { SampleInvoice } from './SampleInvoice';

export function FinanceHome({ locale = 'en' }: { locale?: 'en' | 'de' }) {
  const de = locale === 'de';
  return (
    <div lang={locale}>
      <SiteNav locale={locale} />
      <main>
        <div className="border-b bg-emerald-50/50">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16 lg:py-20">
            <div>
              <h1 className="text-4xl font-semibold leading-tight tracking-tight text-neutral-950 sm:text-5xl">
                {de ? 'Rechnungsabweichungen vor dem Zahllauf erkennen.' : 'Catch invoice discrepancies before the payment run.'}
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-neutral-700">
                {de ? 'OpenPO gleicht die Rechnung mit Bestellung, Wareneingang und hinterlegter Lieferanten-IBAN ab. Abweichungen landen bei der Buchhaltung zur Prüfung.' :
                  'OpenPO compares an invoice with the purchase order, recorded receipt and supplier bank details. Finance can see which invoices need a closer look.'}
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-5">
                <a className="rounded-lg bg-emerald-800 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900" href={de ? '/check?lang=de' : '/check'}>
                  {de ? 'E-Rechnung prüfen' : 'Check an e-invoice'}
                </a>
                <a className="rounded-lg border border-emerald-800 bg-white px-5 py-3 text-sm font-semibold text-emerald-900 hover:bg-emerald-50" href={de ? '/generate?lang=de' : '/generate'}>
                  {de ? 'XRechnung 3.0 erstellen' : 'Create XRechnung 3.0'}
                </a>
                <a className="text-sm font-semibold text-emerald-900 underline underline-offset-4" href="/dashboard?autostart=demo">
                  {de ? 'Demo-Arbeitsbereich' : 'Demo workspace'}
                </a>
              </div>
            </div>
            <SampleInvoice de={de} />
          </div>
        </div>
        <section className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
          <h2 className="text-2xl font-semibold tracking-tight">{de ? 'Vom Beleg zur Prüfung' : 'From invoice to review'}</h2>
          <div className="mt-7 grid gap-8 sm:grid-cols-3">
            {(de ? [
              ['Rechnung einlesen', 'Den Prüfablauf mit Musterbelegen ausprobieren. Der kostenlose Prüfer liest strukturierte XML-Rechnungen und unterstützte PDFs mit eingebettetem Rechnungs-XML.'],
              ['Abweichung klären', 'Im Arbeitsbereich stehen Bestellpositionen, bestätigte Mengen und Lieferantenstammdaten als Vergleich zur Verfügung. Die Buchhaltung prüft gesperrte Belege.'],
              ['Ergebnis übernehmen', 'Die Buchhaltung kann Daten als allgemeine CSV vorbereiten. Die Demo zeigt den separaten SEPA-XML-Export. Für echte Zahlungen ist dieser Export im gehosteten Dienst pausiert.'],
            ] : [
              ['Read the invoice', 'Start with a sample in the free checker. It reads structured invoice XML and supported PDFs with embedded invoice XML.'],
              ['Resolve differences', 'In a workspace, compare order lines, quantities received and approved supplier details. Finance reviews invoices on hold.'],
              ['Prepare the handoff', 'Export a general accounting CSV. Try the separate SEPA XML export in the demo. Hosted payment files for real invoices are paused.'],
            ]).map(([title, copy]) => (
              <div key={title} className="border-t-2 border-emerald-800 pt-4">
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-neutral-700">{copy}</p>
              </div>
            ))}
          </div>
          <p className="mt-8"><a href="/docs" className="font-semibold text-emerald-800 underline underline-offset-4">{de ? 'Prüfumfang und Exportformate ansehen' : 'See what the checker and exports cover'}</a></p>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
