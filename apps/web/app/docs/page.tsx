export const metadata = {
  title: 'Self-Serve Docs & Troubleshooting — OpenPO (openpo.dev)',
  description:
    'Zero-touch quickstart, 10-scope MCP reference, EN 16931 / GoBD / DATEV / SEPA guide, and instant error-code self-diagnostics for OpenPO v2.',
};

const ERROR_TROUBLESHOOTER = [
  {
    code: 'CRITICAL_IBAN_MISMATCH',
    meaning: 'Uploaded XRechnung/ZUGFeRD IBAN does not match the vendor’s verified AES-256-GCM IBAN.',
    fix: 'Verify the new IBAN out-of-band with your vendor by phone. If legitimate, update the vendor IBAN or check the out-of-band confirmation box on /dashboard to approve an audited GoBD override.',
  },
  {
    code: 'ROLLING_24H_VELOCITY_CAP / ROLLING_7D_SAME_VENDOR_CAP',
    meaning: 'Anti-smurfing guard escalated an agent requisition that exceeded rolling 24h or 7-day same-vendor spend caps.',
    fix: 'Approve or reject the requisition in /dashboard under Pending Spend Approvals, or adjust the agent policy limits.',
  },
  {
    code: 'FORBIDDEN_SCOPE_REQUIRED',
    meaning: 'MCP agent key lacks the granular scope needed for the called tool (e.g. po:issue or lease:mint).',
    fix: 'Mint a new agent key in /dashboard with the required scope preset and revoke the old key.',
  },
  {
    code: 'PLAN_QUOTA_EXCEEDED',
    meaning: 'Workspace reached its Free (15 POs/mo, 1 budget) or Growth (150 POs/mo, 10 budgets) monthly quota.',
    fix: 'Open /billing and upgrade self-serve to Growth (€139/mo) or Scale (€369/mo unlimited) — quota lifts immediately on Stripe webhook confirmation.',
  },
  {
    code: 'PO_REFERENCE_MISMATCH',
    meaning: 'Uploaded invoice BT-13 OrderReference does not match the PO bound to that Supplier Portal token.',
    fix: 'Ask the supplier to put the exact PO number (e.g. PO-2027-00001) in BT-13 and re-upload.',
  },
  {
    code: 'OVER_RECEIPT_BLOCKED',
    meaning: 'Attempted to log more accepted quantity than remaining open quantity on the Purchase Order.',
    fix: 'Inspect open line quantities on the PO or issue a new PO for additional units.',
  },
  {
    code: 'PDF_STREAM_BOMB_LIMIT_EXCEEDED',
    meaning: 'Embedded PDF/A-3 XML stream exceeded the 5 MB hard anti-zip-bomb ceiling.',
    fix: 'Re-export the ZUGFeRD/Factur-X PDF cleanly or upload the standalone EN 16931 .xml file directly.',
  },
  {
    code: 'INVALID_IBAN_CHECKSUM',
    meaning: 'Vendor or debtor IBAN failed ISO 13616 Mod-97 checksum validation.',
    fix: 'Check for typos in the IBAN digits (spaces are stripped automatically) and re-submit.',
  },
];

const MCP_SCOPES = [
  ['budget:read', 'Check real-time double-entry cost-center availability'],
  ['vendor:read', 'List verified/approved workspace vendors'],
  ['vendor:invite', 'Create pending vendor onboarding entries'],
  ['req:write', 'Submit spend requisitions through anti-smurfing velocity checks'],
  ['po:issue', 'Issue gapless Purchase Orders & one-time supplier portal tokens'],
  ['receipt:write', 'Log validated goods/service receipts against open PO lines'],
  ['lease:mint', 'Mint single-use offline-verifiable Ed25519 Spend Leases'],
  ['invoice:match', 'Run deterministic 6-gate EN 16931 3-way match + WORM archive'],
  ['voucher:export', 'Export DATEV CSV & ISO 20022 SEPA pain.001.001.09 XML'],
  ['mcp:admin', 'Full operational superset (reserved for owner/finance-admin automation)'],
] as const;

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <nav className="border-b bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <a href="/" className="font-mono text-sm font-bold tracking-tight text-neutral-950">
            openpo.dev
          </a>
          <div className="flex items-center gap-5 text-xs font-medium text-neutral-600">
            <a href="/check" className="text-emerald-700 hover:underline">
              Free E-Invoice Checker
            </a>
            <a href="/dashboard" className="hover:text-neutral-950">
              Start Free
            </a>
            <a href="/billing" className="hover:text-neutral-950">
              Pricing
            </a>
            <a
              href="https://github.com/subtract0/openpo"
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-neutral-950 px-3 py-1.5 text-white hover:bg-neutral-700"
            >
              GitHub
            </a>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl space-y-10 px-6 py-10">
        <header className="space-y-2 border-b pb-6">
          <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
            100% Self-Serve Documentation &amp; Error Self-Diagnostics
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
            OpenPO v2 Operator &amp; Developer Guide
          </h1>
          <p className="max-w-3xl text-sm text-neutral-600">
            Everything needed to deploy, automate EN 16931 XRechnung/ZUGFeRD 3-way matching, wire
            autonomous AI agents via MCP, and diagnose any error code — zero calls required.
          </p>
        </header>

        {/* 1. 4-Step Self-Serve Cloud Flow */}
        <section className="space-y-3 rounded-xl border bg-white p-6">
          <h2 className="text-lg font-bold">1. Go Live on OpenPO Cloud in 2 Minutes</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-neutral-700">
            <li>
              Open <a href="/dashboard" className="font-semibold text-emerald-700 underline">/dashboard</a>{' '}
              and click <strong>Create Free Workspace</strong> (10 seconds, no credit card). Save
              your one-time <code className="font-mono text-xs">opo_admin_*</code> and{' '}
              <code className="font-mono text-xs">opo_live_*</code> keys immediately (only SHA-256
              hashes are stored).
            </li>
            <li>
              Click <strong>+ Add Vendor</strong>, enter legal name, email, VAT ID, and verified
              IBAN (validated via ISO 13616 Mod-97 and encrypted with AES-256-GCM).
            </li>
            <li>
              Click <strong>+ Issue Purchase Order</strong> to encumber your double-entry budget
              and get a one-time Supplier Portal URL (<code className="font-mono text-xs">/o/&lt;token&gt;</code>).
              Click <strong>Mark Received</strong> once goods/services arrive.
            </li>
            <li>
              Send the Supplier Portal link to your vendor (or upload a test invoice from{' '}
              <a href="/check" className="font-semibold text-emerald-700 underline">/check</a>).
              Cleared invoices export directly to <strong>SEPA XML</strong> (<code className="font-mono text-xs">pain.001.001.09</code>)
              and <strong>DATEV CSV</strong>.
            </li>
          </ol>
        </section>

        {/* 2. MCP Quickstart & 10 Scopes */}
        <section className="space-y-4 rounded-xl border bg-white p-6">
          <h2 className="text-lg font-bold">2. Autonomous AI Agent Setup (MIT MCP CLI)</h2>
          <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
{`{
  "mcpServers": {
    "openpo": {
      "command": "npx",
      "args": ["-y", "@openpo/mcp"],
      "env": {
        "OPENPO_API_KEY": "opo_live_paste_your_agent_key",
        "OPENPO_MCP_URL": "https://api.openpo.dev/v1/mcp"
      }
    }
  }
}`}
          </pre>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b font-mono uppercase text-neutral-500">
                <tr>
                  <th className="py-2 pr-4">Granular Scope</th>
                  <th className="py-2">Permission Granted</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {MCP_SCOPES.map(([scope, desc]) => (
                  <tr key={scope}>
                    <td className="py-2 pr-4 font-mono font-semibold text-emerald-800">{scope}</td>
                    <td className="py-2 text-neutral-700">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 3. Self-Diagnostic Error Code Matrix */}
        <section className="space-y-4 rounded-xl border bg-white p-6">
          <h2 className="text-lg font-bold">3. Instant Error-Code Self-Diagnostics</h2>
          <p className="text-xs text-neutral-600">
            Every OpenPO guard returns a deterministic machine-readable error code. Match your error
            below to resolve it in seconds without opening a ticket:
          </p>
          <div className="divide-y">
            {ERROR_TROUBLESHOOTER.map((item) => (
              <div key={item.code} className="space-y-1 py-3">
                <div className="font-mono text-xs font-bold text-red-800">{item.code}</div>
                <div className="text-xs text-neutral-800">{item.meaning}</div>
                <div className="text-xs text-emerald-800">
                  <strong>Fix:</strong> {item.fix}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Support & Licensing Boundary */}
        <section className="rounded-xl border bg-neutral-950 p-6 text-white">
          <h2 className="text-base font-bold">4. Support &amp; Commercial Licensing Policy</h2>
          <ul className="mt-3 space-y-2 text-xs text-neutral-300">
            <li>
              • <strong>Free, Growth (€139/mo), and Scale (€369/mo):</strong> 100% self-serve SaaS
              with automated Stripe billing, EU VAT Reverse Charge invoices, and public bug tracking
              on{' '}
              <a
                href="https://github.com/subtract0/openpo/issues"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 underline"
              >
                GitHub Issues
              </a>
              .
            </li>
            <li>
              • <strong>Enterprise Commercial License &amp; Dedicated EU SLA (€2,490/mo or €24,900/yr):</strong>{' '}
              Includes commercial non-AGPL / OEM license rights, <code className="font-mono">ee/</code>{' '}
              enterprise hooks, and a dedicated 4-business-hour EU support SLA. Subscribe directly
              on{' '}
              <a href="/billing" className="text-emerald-400 underline">
                /billing
              </a>
              .
            </li>
            <li>
              • <strong>Security Vulnerabilities:</strong> Report privately via{' '}
              <a
                href="https://github.com/subtract0/openpo/security/advisories/new"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 underline"
              >
                GitHub Security Advisories
              </a>
              .
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}
