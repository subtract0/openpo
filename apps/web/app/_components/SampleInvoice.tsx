'use client';

import { useState } from 'react';

export function SampleInvoice({ de }: { de: boolean }) {
  const [state, setState] = useState<'ready' | 'running' | 'mismatch' | 'other' | 'error'>('ready');
  async function inspect() {
    setState('running');
    try {
      const response = await fetch('/api/inspect-einvoice', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sampleId: 'fraud-iban-swap' }),
      });
      if (!response.ok) throw new Error();
      const report = await response.json();
      const mismatch = report.checks.some((check: { code: string; status: string }) =>
        check.code === 'CRITICAL_IBAN_MISMATCH' && check.status === 'fail'
      );
      setState(mismatch ? 'mismatch' : 'other');
    } catch {
      setState('error');
    }
  }

  return (
    <section aria-labelledby="sample-title" className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
      <p className="font-mono text-xs font-medium text-neutral-600">{de ? 'Musterrechnung' : 'Sample invoice'} · RE-2027-1042-REV</p>
      <h2 id="sample-title" className="mt-3 text-2xl font-semibold tracking-tight">{de ? 'Würdest du diese Rechnung freigeben?' : 'Would you release this invoice?'}</h2>
      <dl className="mt-5 divide-y border-y text-sm">
        {[
          [de ? 'Bestellung, netto' : 'Purchase order, net', de ? '2.000,00 €' : '€2,000.00'],
          [de ? 'Rechnung, netto' : 'Invoice, net', de ? '2.600,00 €' : '€2,600.00'],
          [de ? 'Hinterlegte IBAN' : 'IBAN on file', '•••• 3000'],
          [de ? 'IBAN auf der Rechnung' : 'IBAN on invoice', '•••• 5030'],
        ].map(([label, value]) => (
          <div className="flex justify-between gap-4 py-2.5" key={label}>
            <dt className="text-neutral-600">{label}</dt><dd className="font-mono font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" disabled={state === 'running'} onClick={inspect}
        className="mt-5 rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-70">
        {state === 'running' ? (de ? 'Prüfung läuft …' : 'Checking…') : (de ? 'Muster jetzt prüfen' : 'Run sample check')}
      </button>
      <div aria-live="polite">
        {state === 'mismatch' && <p className="mt-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {de ? 'IBAN weicht ab. Kläre die Kontodaten über eine bekannte Telefonnummer des Lieferanten.' :
            'IBAN mismatch. Confirm the account with the supplier using a phone number already on file.'}
        </p>}
        {state === 'error' && <p className="mt-4 text-sm">{de ? 'Prüfung gerade nicht erreichbar. Bitte erneut versuchen.' : 'The checker is unavailable. Try again.'}</p>}
        {state === 'other' && <p className="mt-4 text-sm"><a className="underline" href="/check">{de ? 'Vollständigen Prüfbericht im Prüfer aufrufen' : 'Inspect this sample in the full checker'}</a></p>}
      </div>
    </section>
  );
}
