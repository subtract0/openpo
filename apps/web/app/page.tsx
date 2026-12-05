const HOME_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'SoftwareApplication',
      name: 'OpenPO',
      url: 'https://openpo.dev',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, Docker, Linux, macOS',
      license: 'https://www.gnu.org/licenses/agpl-3.0.en.html',
      description:
        'Open-source agent-first procurement ledger, double-entry PostgreSQL budget encumbrance, anti-smurfing MCP spend guard, PO-Flip XRechnung 3.0 generator, deterministic EN 16931 3-way match, IBAN-swap fraud halt, 8-year GoBD WORM archive, DATEV CSV and SEPA pain.001.001.09 export.',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Growth', price: '139', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Scale', price: '369', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Enterprise Commercial + 4h EU SLA', price: '2490', priceCurrency: 'EUR' },
      ],
    },
    {
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Is OpenPO ready for Germany’s January 1, 2027 E-Rechnung mandate?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. OpenPO deterministically parses XRechnung 3.0 (UBL 2.1/CII) and ZUGFeRD 2.4 / Factur-X PDF/A-3 with zero LLM math, verifies EN 16931 BR-CO-10/13/15 invariants, generates XRechnung 3.0 XML via Supplier Portal PO-Flip, archives immutably for 8 years (GoBD WORM), and exports DATEV CSV and ISO 20022 SEPA pain.001.001.09.',
          },
        },
        {
          '@type': 'Question',
          name: 'How does OpenPO stop rogue or prompt-injected AI agents from draining budgets?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'OpenPO enforces PostgreSQL BIGINT double-entry budget encumbrances, row-locked rolling 24-hour and 7-day same-vendor anti-smurfing velocity caps, 10 least-privilege MCP scopes, and single-use offline Ed25519 Spend Leases.',
          },
        },
      ],
    },
  ],
};

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(HOME_JSON_LD) }}
      />
      {/* Top Navigation */}
      <nav className="sticky top-0 z-20 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <a href="/" className="font-mono text-base font-bold tracking-tight text-neutral-950">
              openpo.dev
            </a>
            <span className="hidden rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-600 sm:inline">
              v2.0 · AGPLv3 + MIT
            </span>
          </div>
          <div className="flex items-center gap-5 text-xs font-medium text-neutral-600">
            <a href="/check" className="font-semibold text-emerald-700 hover:text-emerald-900">
              Free E-Invoice Checker
            </a>
            <a href="/docs" className="hidden hover:text-neutral-950 sm:inline">
              Docs
            </a>
            <a href="/de" className="font-mono text-neutral-500 hover:text-neutral-950">
              DE
            </a>
            <a href="#pricing" className="hidden hover:text-neutral-950 sm:inline">
              Pricing
            </a>
            <a href="/dashboard" className="hover:text-neutral-950">
              Start Free
            </a>
            <a
              href="https://github.com/subtract0/openpo"
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-neutral-950 px-3.5 py-2 text-white transition hover:bg-neutral-700"
            >
              GitHub Repo
            </a>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="border-b bg-gradient-to-b from-neutral-50 to-white">
        <div className="mx-auto max-w-6xl px-6 py-16 lg:py-22">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-xs text-emerald-900">
              <span>Germany Jan 1, 2027 E-Rechnung Ready</span>
              <span className="text-emerald-400">·</span>
              <span>Unlimited Seats · 0% FX Markup</span>
            </div>

            <h1 className="text-4xl font-bold tracking-tight text-neutral-950 sm:text-5xl">
              Stop IBAN-swap invoice fraud &amp; govern AI agent spend — without €75k/yr procurement bloat.
            </h1>

            <p className="text-base leading-relaxed text-neutral-600 sm:text-lg">
              OpenPO is the open-source procurement ledger, EN 16931 (XRechnung / ZUGFeRD 2.4 /
              Factur-X) 3-way match engine, and MCP spend-guard server. Double-entry PostgreSQL
              budgets, rolling anti-smurfing caps, single-use Ed25519 Spend Leases, 8-year GoBD
              WORM archiving, and native DATEV + ISO 20022 SEPA <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-sm">pain.001.001.09</code> exports.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="/dashboard?autostart=demo"
                className="rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                Launch 1-Click Live Demo (2 sec) →
              </a>
              <a
                href="/check"
                className="rounded-lg bg-neutral-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800"
              >
                Free XRechnung &amp; IBAN-Fraud Checker
              </a>
              <a
                href="/dashboard"
                className="rounded-lg border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-neutral-900 transition hover:border-neutral-950"
              >
                Create Free Workspace
              </a>
            </div>
          </div>

          {/* 4 Hard Guarantees */}
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
                01 · Zero Float Math
              </div>
              <h3 className="mt-2 text-sm font-semibold text-neutral-950">
                GoBD Append-Only Ledger
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                PostgreSQL <code className="font-mono">BIGINT</code> minor units, zero-sum
                double-entry triggers, immutability guards, and 8-year EU WORM compliance lock.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
                02 · EN 16931 3-Way Match
              </div>
              <h3 className="mt-2 text-sm font-semibold text-neutral-950">
                Instant IBAN-Swap Fraud Halt
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Parses XRechnung UBL/CII &amp; ZUGFeRD PDF/A-3 deterministically (zero LLM math),
                enforces BR-CO-10/13/15, and halts vendor IBAN swaps before SEPA export.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
                03 · Agent Spend Guard
              </div>
              <h3 className="mt-2 text-sm font-semibold text-neutral-950">
                Anti-Smurfing + Ed25519 Leases
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Blocks prompt-injected agents from splitting POs past 24h / 7d velocity caps.
                10 granular MCP scopes + offline-verifiable Ed25519 checkout tokens.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
                04 · Two-Sided Portal
              </div>
              <h3 className="mt-2 text-sm font-semibold text-neutral-950">
                Human &amp; Agent Settlement
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Suppliers upload XML/PDF at <code className="font-mono">po.yourdomain.com/o/…</code>{' '}
                for sub-2s clearance, while billing agents read <code className="font-mono">?format=json</code>.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Competitor Comparison */}
      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl font-bold tracking-tight text-neutral-950">
            Why finance &amp; engineering teams switch to OpenPO
          </h2>
          <p className="text-sm text-neutral-600">
            Enterprise procurement tools gate basic controls behind €50k+ annual quotes, per-seat
            taxes, and 1.5%–2.5% FX markups. OpenPO gives you the full engine flat-rate or self-hosted.
          </p>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-neutral-50 font-mono text-xs uppercase text-neutral-600">
              <tr>
                <th className="px-4 py-3">Platform</th>
                <th className="px-4 py-3">Entry Price</th>
                <th className="px-4 py-3">Seat Tax / FX</th>
                <th className="px-4 py-3">Open Source</th>
                <th className="px-4 py-3">EN 16931 + DATEV/SEPA</th>
                <th className="px-4 py-3">Agent MCP Guard</th>
              </tr>
            </thead>
            <tbody className="divide-y text-xs sm:text-sm">
              <tr>
                <td className="px-4 py-3 font-medium">Zip / Coupa</td>
                <td className="px-4 py-3 text-neutral-600">€50k–€75k/yr</td>
                <td className="px-4 py-3 text-neutral-600">Quote-gated, 3–6 mo rollout</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
                <td className="px-4 py-3 text-neutral-500">Add-on</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Pleo Beyond</td>
                <td className="px-4 py-3 text-neutral-600">£199/mo + £18/seat</td>
                <td className="px-4 py-3 text-neutral-600">1.49%–2.49% FX markup</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
                <td className="px-4 py-3 text-neutral-500">Partial</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">Precoro</td>
                <td className="px-4 py-3 text-neutral-600">$499–$999/mo</td>
                <td className="px-4 py-3 text-neutral-600">Intake gated to $999/mo</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
                <td className="px-4 py-3 text-neutral-500">No native XRechnung</td>
                <td className="px-4 py-3 text-neutral-500">No</td>
              </tr>
              <tr className="bg-emerald-50/70 font-medium text-neutral-950">
                <td className="px-4 py-3 font-bold">OpenPO Cloud / Self-Host</td>
                <td className="px-4 py-3 font-bold text-emerald-900">€0 / €139 / €369/mo</td>
                <td className="px-4 py-3 text-emerald-900">Unlimited seats · 0% FX</td>
                <td className="px-4 py-3 text-emerald-900">AGPLv3 + MIT CLI</td>
                <td className="px-4 py-3 text-emerald-900">Built-in + 8y GoBD WORM</td>
                <td className="px-4 py-3 text-emerald-900">Built-in MCP + Ed25519</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-y bg-neutral-50 py-16">
        <div className="mx-auto max-w-6xl px-6">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-bold tracking-tight text-neutral-950">
              100% self-serve pricing. Unlimited seats. Zero FX tax.
            </h2>
            <p className="text-sm text-neutral-600">
              No sales calls required. Start free in 10 seconds, upgrade automatically with EU VAT
              Reverse Charge (2 months free annually), or add an Enterprise Commercial Non-AGPL
              License &amp; Dedicated SLA when you need human support guarantees.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {/* Free */}
            <div className="flex flex-col justify-between rounded-xl border bg-white p-6">
              <div>
                <div className="font-mono text-xs uppercase text-neutral-500">Free · Self-Serve</div>
                <div className="mt-2 text-3xl font-bold">€0</div>
                <p className="mt-1 text-xs text-neutral-600">No card required · EU cloud or self-host</p>
                <ul className="mt-5 space-y-2 text-xs text-neutral-700">
                  <li>• Up to 15 POs / month (Cloud)</li>
                  <li>• 1 cost-center budget</li>
                  <li>• Full EN 16931 XRechnung &amp; ZUGFeRD 3-way match</li>
                  <li>• MIT MCP CLI &amp; Ed25519 Spend Leases</li>
                  <li>• Branded supplier portal (&ldquo;Powered by OpenPO&rdquo;)</li>
                </ul>
              </div>
              <a
                href="/dashboard"
                className="mt-6 block rounded-md border border-neutral-900 py-2 text-center text-xs font-semibold hover:bg-neutral-900 hover:text-white"
              >
                Create Free Workspace
              </a>
            </div>

            {/* Growth */}
            <div className="flex flex-col justify-between rounded-xl border bg-white p-6">
              <div>
                <div className="font-mono text-xs uppercase text-emerald-700">Growth · Self-Serve</div>
                <div className="mt-2 text-3xl font-bold">
                  €139<span className="text-sm font-normal text-neutral-500">/mo</span>
                </div>
                <p className="mt-1 text-xs text-neutral-600">
                  €1,390/yr (2 mo free) · Unlimited seats · 0% FX
                </p>
                <ul className="mt-5 space-y-2 text-xs text-neutral-700">
                  <li>• Up to 150 POs / month</li>
                  <li>• Up to 10 cost-center budgets</li>
                  <li>• Custom supplier portal (<code className="font-mono">po.yourdomain.com</code>)</li>
                  <li>• 8-year EU GoBD WORM archive lock</li>
                  <li>• DATEV CSV &amp; SEPA <code className="font-mono">pain.001.001.09</code></li>
                </ul>
              </div>
              <a
                href="/billing?plan=growth&currency=eur"
                className="mt-6 block rounded-md bg-neutral-950 py-2 text-center text-xs font-semibold text-white hover:bg-neutral-700"
              >
                Upgrade to Growth
              </a>
            </div>

            {/* Scale */}
            <div className="flex flex-col justify-between rounded-xl border-2 border-emerald-600 bg-white p-6 shadow-sm">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold uppercase text-emerald-700">
                    Scale · Self-Serve
                  </span>
                  <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-900">
                    MOST POPULAR
                  </span>
                </div>
                <div className="mt-2 text-3xl font-bold">
                  €369<span className="text-sm font-normal text-neutral-500">/mo</span>
                </div>
                <p className="mt-1 text-xs text-neutral-600">
                  €3,690/yr (2 mo free) · Unlimited POs &amp; seats
                </p>
                <ul className="mt-5 space-y-2 text-xs text-neutral-700">
                  <li>• Unlimited POs, budgets &amp; agent keys</li>
                  <li>• Multi-stage Slack &amp; Telegram approvals</li>
                  <li>• 60-day Renewal-Trap Watchdog alerts</li>
                  <li>• White-label supplier portal (no badge)</li>
                  <li>• Instant self-serve Stripe EU VAT invoicing</li>
                </ul>
              </div>
              <a
                href="/billing?plan=scale&currency=eur"
                className="mt-6 block rounded-md bg-emerald-600 py-2 text-center text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Upgrade to Scale
              </a>
            </div>

            {/* Enterprise Commercial License + Managed SLA */}
            <div className="flex flex-col justify-between rounded-xl border bg-neutral-950 p-6 text-white">
              <div>
                <div className="font-mono text-xs uppercase text-emerald-400">
                  Enterprise Commercial + SLA
                </div>
                <div className="mt-2 text-3xl font-bold">
                  €2,490<span className="text-sm font-normal text-neutral-400">/mo</span>
                </div>
                <p className="mt-1 text-xs text-neutral-300">
                  €24,900/yr · Self-serve checkout or annual invoice
                </p>
                <ul className="mt-5 space-y-2 text-xs text-neutral-200">
                  <li>• Commercial non-AGPL / OEM embed license</li>
                  <li>• Commercial <code className="font-mono">ee/</code> hooks (SIEM, ERP sync)</li>
                  <li>• Dedicated 4-business-hour EU support SLA</li>
                  <li>• Unlimited entities, POs &amp; high-volume MCP</li>
                  <li>• DPA (AVV) &amp; custom security questionnaire</li>
                </ul>
              </div>
              <a
                href="/billing?plan=enterprise&currency=eur"
                className="mt-6 block rounded-md bg-emerald-500 py-2 text-center text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
              >
                Subscribe Self-Serve →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* MCP & Self-Host Quickstart */}
      <section id="mcp" className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
              MIT-Licensed Agent Client
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-neutral-950">
              Connect Claude Code, Codex, or Hermes in 30 seconds
            </h2>
            <p className="text-sm leading-relaxed text-neutral-600">
              Give agents a least-privilege procurement front door with 10 granular MCP scopes
              (<code className="font-mono text-xs">budget:read</code>,{' '}
              <code className="font-mono text-xs">req:write</code>,{' '}
              <code className="font-mono text-xs">po:issue</code>,{' '}
              <code className="font-mono text-xs">lease:mint</code>,{' '}
              <code className="font-mono text-xs">invoice:match</code>). The MIT CLI and SDK have
              zero AGPL dependencies.
            </p>
            <div className="flex flex-wrap gap-3 pt-2 text-xs">
              <a
                href="/llms.txt"
                className="rounded border px-3 py-1.5 font-mono text-neutral-700 hover:border-neutral-950"
              >
                /llms.txt
              </a>
              <a
                href="/.well-known/openpo.json"
                className="rounded border px-3 py-1.5 font-mono text-neutral-700 hover:border-neutral-950"
              >
                /.well-known/openpo.json
              </a>
              <a
                href="https://github.com/subtract0/openpo"
                target="_blank"
                rel="noreferrer"
                className="rounded border px-3 py-1.5 font-mono text-neutral-700 hover:border-neutral-950"
              >
                github.com/subtract0/openpo
              </a>
            </div>
          </div>

          <pre className="overflow-x-auto rounded-xl border bg-neutral-950 p-5 font-mono text-xs leading-relaxed text-neutral-100">
{`// MCP client config (Claude Code, Codex, OpenClaw, Hermes)
{
  "mcpServers": {
    "openpo": {
      "command": "npx",
      "args": ["-y", "@openpo/mcp"],
      "env": {
        "OPENPO_API_KEY": "opo_live_...",
        "OPENPO_MCP_URL": "https://api.openpo.dev/v1/mcp"
      }
    }
  }
}

# Or self-host the full stack in 60 seconds:
git clone https://github.com/subtract0/openpo.git && cd openpo
cp .env.example .env && docker compose up -d --build`}
          </pre>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t bg-neutral-50 py-10">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-6 text-xs text-neutral-500 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="font-mono font-semibold text-neutral-800">
              openpo.dev · OpenPO v2 (AGPLv3 Core · MIT MCP CLI &amp; SDK · CLA-backed Commercial EE)
            </div>
            <div>
              EU-first EN 16931 (XRechnung 3.0 / ZUGFeRD 2.4 / Factur-X) · GoBD 8-year WORM · DATEV
              &amp; SEPA pain.001.001.09
            </div>
          </div>
          <div className="flex flex-wrap gap-4 font-mono">
            <a href="/docs" className="underline hover:text-neutral-900">
              /docs
            </a>
            <a href="/check" className="underline hover:text-neutral-900">
              /check
            </a>
            <a href="/dashboard" className="underline hover:text-neutral-900">
              /dashboard
            </a>
            <a href="/billing" className="underline hover:text-neutral-900">
              /billing
            </a>
            <a href="/privacy" className="underline hover:text-neutral-900">
              Privacy
            </a>
            <a href="/impressum" className="underline hover:text-neutral-900">
              Impressum
            </a>
            <a href="/llms.txt" className="underline hover:text-neutral-900">
              /llms.txt
            </a>
            <a href="/.well-known/openpo.json" className="underline hover:text-neutral-900">
              /.well-known/openpo.json
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
