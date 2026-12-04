export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12 font-sans text-neutral-900">
      <header className="flex items-center justify-between border-b pb-4">
        <div>
          <a href="/" className="font-mono text-xs font-bold text-emerald-700 hover:underline">
            openpo.dev
          </a>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Privacy Policy &amp; DSGVO / GoBD Summary
          </h1>
        </div>
        <a href="/impressum" className="text-xs underline text-neutral-600">
          Impressum
        </a>
      </header>

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">
          1. Public E-Invoice Inspector (<code>/check</code>) — Zero Retention
        </h2>
        <p className="text-xs leading-relaxed">
          Files uploaded to <code>openpo.dev/check</code> or{' '}
          <code>POST /api/v1/public/inspect-einvoice</code> (XRechnung XML or ZUGFeRD / Factur-X
          PDF/A-3) are parsed deterministically in memory and discarded immediately after the HTTP
          response is sent. Uploaded invoices are never written to disk, database, or third-party
          LLMs. Expected vendor IBAN values are SHA-256 hashed in memory and are never echoed back
          in responses or server logs.
        </p>
      </section>

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">
          2. OpenPO Cloud Workspaces &amp; GoBD Compliance
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
          <li>
            <strong>EU Data Residency:</strong> OpenPO Cloud is designed for EU-resident PostgreSQL
            and EU object storage (Cloudflare R2 EU / S3-compatible Compliance Object Lock).
          </li>
          <li>
            <strong>Cryptographic Hygiene:</strong> API keys and supplier portal tokens are stored
            strictly as SHA-256 hashes; supplier portal URL tokens are redacted from server access
            logs (<code>/portal/o/[REDACTED]</code>). Vendor IBANs and notification bot tokens are
            encrypted with AES-256-GCM bound to each workspace.
          </li>
          <li>
            <strong>Statutory GoBD Archiving:</strong> Matched inbound EN 16931 e-invoices in paid
            workspaces are archived in immutable WORM storage to support Germany&apos;s 8-year
            statutory retention period (§ 147 AO / GoBD).
          </li>
          <li>
            <strong>No Tracking Pixels or Ad Cookies:</strong> OpenPO does not run third-party ad
            trackers. Browser <code>localStorage</code> stores only your local admin session token
            when you explicitly connect or create a workspace.
          </li>
        </ul>
      </section>

      <section className="space-y-2 text-sm text-neutral-700">
        <h2 className="text-base font-semibold text-neutral-950">
          3. Billing &amp; GDPR Data Subject Requests (Art. 15–21 DSGVO)
        </h2>
        <p className="text-xs leading-relaxed">
          Paid subscriptions and EU VAT Reverse Charge invoicing are processed via Stripe. For
          access, export, deletion, or DPA (AVV) requests, contact{' '}
          <a href="mailto:contact@openpo.dev" className="font-mono underline">
            contact@openpo.dev
          </a>{' '}
          or{' '}
          <a href="mailto:kontakt@openpo.dev" className="font-mono underline">
            kontakt@openpo.dev
          </a>
          .
        </p>
      </section>
    </main>
  );
}
