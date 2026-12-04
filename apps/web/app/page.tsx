export default function HomePage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8 font-sans text-neutral-900">
      <header className="space-y-2 border-b pb-6">
        <p className="font-mono text-xs uppercase tracking-wider text-neutral-500">
          OpenPO v2 · AGPLv3 Core / MIT MCP CLI
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Agent-First Procurement, PO Ledger &amp; EN 16931 3-Way Match
        </h1>
        <p className="text-sm text-neutral-600">
          Double-entry Postgres budget encumbrances, rolling anti-smurfing velocity caps,
          single-use Ed25519 spend leases, deterministic XRechnung / ZUGFeRD matching, and native
          DATEV &amp; ISO 20022 SEPA exports.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <a
          href="/dashboard"
          className="rounded-lg border p-5 transition hover:border-neutral-900"
        >
          <h2 className="text-base font-semibold">Finance Control Plane</h2>
          <p className="mt-1 text-xs text-neutral-600">
            Inspect cost-center balances, approve escalated agent requisitions, resolve 3-way match
            exception holds, and export DATEV / SEPA batches.
          </p>
        </a>
        <a
          href="/billing"
          className="rounded-lg border p-5 transition hover:border-neutral-900"
        >
          <h2 className="text-base font-semibold">Workspace Billing &amp; Quotas</h2>
          <p className="mt-1 text-xs text-neutral-600">
            Monitor monthly PO usage, upgrade to Growth or Scale with EU VAT Reverse Charge, or
            open the Stripe Billing Portal.
          </p>
        </a>
      </section>

      <footer className="flex flex-wrap gap-4 border-t pt-4 font-mono text-xs text-neutral-500">
        <a href="/llms.txt" className="underline">
          /llms.txt
        </a>
        <a href="/.well-known/openpo.json" className="underline">
          /.well-known/openpo.json
        </a>
      </footer>
    </main>
  );
}
