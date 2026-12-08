import { headers } from 'next/headers';
import { detectBrandFromHost, getBrandContactInfo } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export default async function ImpressumPage() {
  const hdrs = await headers();
  const brand = detectBrandFromHost(hdrs.get('x-forwarded-host') ?? hdrs.get('host'));
  const contact = getBrandContactInfo(brand);
  const isOpenBeleg = brand === 'openbeleg';
  const operator =
    process.env.OPENPO_IMPRESSUM_OPERATOR?.trim() ||
    (isOpenBeleg ? 'Dr. Alexander Monas (OpenBeleg / OpenPO)' : 'Dr. Alexander Monas (OpenPO)');
  const address = process.env.OPENPO_IMPRESSUM_ADDRESS?.trim() || '';
  const vatId = process.env.OPENPO_IMPRESSUM_VAT_ID?.trim() || '';

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12 font-sans text-neutral-900">
      <header className="flex items-center justify-between border-b pb-4">
        <div>
          <a href="/" className="font-mono text-xs font-bold text-emerald-700 hover:underline">
            {contact.domain}
          </a>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Impressum / Legal Notice</h1>
        </div>
        <a href="/privacy" className="text-xs underline text-neutral-600">
          Privacy / Datenschutz
        </a>
      </header>

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">Angaben gemäß § 5 DDG</h2>
        <p className="font-medium text-neutral-900">{operator}</p>
        {address ? (
          <p className="whitespace-pre-line">{address}</p>
        ) : (
          <p className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Operator street address is configured via <code>OPENPO_IMPRESSUM_ADDRESS</code> before
            commercial EU launch.
          </p>
        )}
      </section>

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">Kontakt / Contact</h2>
        {isOpenBeleg ? (
          <ul className="space-y-1 font-mono text-xs">
            <li>
              Rechtliches &amp; Betreiberkontakt:{' '}
              <a href={`mailto:${contact.primaryEmail}`} className="underline">
                {contact.primaryEmail}
              </a>
            </li>
            <li className="font-sans text-neutral-600">
              Hinweis: Die kostenlose E-Rechnungsprüfung unter openbeleg.de läuft vollständig als
              Self-Service ohne individuellen E-Mail-Support.
            </li>
          </ul>
        ) : (
          <ul className="space-y-1 font-mono text-xs">
            <li>
              Legal, Contract &amp; Operator Contact:{' '}
              <a href="mailto:contact@openpo.dev" className="underline">
                contact@openpo.dev
              </a>{' '}
              /{' '}
              <a href="mailto:kontakt@openpo.dev" className="underline">
                kontakt@openpo.dev
              </a>
            </li>
            <li className="font-sans text-neutral-600">
              Note: OpenPO is a self-service product with public documentation. Individual technical
              email support and SLAs are not offered on any plan (Enterprise included). Existing
              subscribers manage invoices and cancellations self-service in the Stripe customer portal.
            </li>
          </ul>
        )}
      </section>

      {vatId && (
        <section className="space-y-1 text-sm text-neutral-700">
          <h2 className="text-base font-semibold text-neutral-950">Umsatzsteuer-ID</h2>
          <p className="font-mono text-xs">{vatId}</p>
        </section>
      )}

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">Open-Source Licensing</h2>
        <p className="text-xs leading-relaxed">
          Core ledger, API, and web control plane are licensed under <strong>GNU AGPLv3</strong>.
          The MCP CLI (<code>@openpo/mcp</code>) and offline Ed25519 SDK (<code>@openpo/sdk</code>)
          are licensed under <strong>MIT</strong>. Commercial non-AGPL licences and enterprise{' '}
          <code>ee/</code> modules are offered via the structured licence inquiry on{' '}
          <a href="/billing#enterprise" className="underline">
            /billing#enterprise
          </a>
          .
        </p>
      </section>
    </main>
  );
}
