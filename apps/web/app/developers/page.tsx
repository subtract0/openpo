import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'developers');
}

export default async function DevelopersPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  const isBeleg = brand === 'openbeleg';
  return (
    <Guide
      title={isBeleg ? 'OpenBeleg & OpenPO für Entwickler und Agenten' : 'Integrate OpenPO locally or over HTTP'}
      intro="Run deterministic EN 16931 / XRechnung 3.0 generation and 3-way invoice verification locally with zero database, or connect an MCP client keyless or with a scoped workspace key."
      locale={isBeleg ? 'de' : 'en'}
      brand={brand}
    >
      <section>
        <h2>Zero-database local E-Rechnung CLI &amp; 3-way verifier</h2>
        <p>
          Need to generate XRechnung 3.0 XML (including prepayments BT-113/BT-115 and Type 381 credit notes with BT-25 references) or verify an incoming invoice against approved vendor bank details, purchase order lines, and goods receipts without PostgreSQL? Build <code>@openpo/einvoice</code> once and run it locally.
        </p>
        <pre><code>{`git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/einvoice build
node packages/einvoice/dist/cli.js --help`}</code></pre>
        <p>
          Available commands: <code>check &lt;invoice.xml|pdf&gt;</code>, <code>verify &lt;invoice.xml|pdf&gt; --context reference.json</code> (single-invoice 3-way match returning exact BT-115 payable amount), <code>verify-batch &lt;folder&gt; --context batch.json --html report.html</code> (folder audit + standalone HTML report), <code>verify-receipt &lt;receipt.json|pruefbericht.pdf&gt; --jwks jwks.json</code> (offline or pinned <code>--online</code> Ed25519 receipt verification), <code>render-report &lt;receipt.json&gt; --out pruefbericht.pdf --online</code> (verifies Ed25519 signature first, then renders a local A4 QR Prüfbericht PDF), and <code>generate &lt;invoice.json&gt; --out invoice.xml --pdf invoice.pdf [--brand openpo|openbeleg]</code> (XRechnung 3.0 XML + ZUGFeRD Hybrid PDF supporting Types 380/381/384, standard VAT, German § 19 UStG Kleinunternehmer Category E, § 13b UStG Reverse Charge Category AE, and § 4 Nr. 1b UStG EU Intra-Community Supply Category K). You can also import <code>verifyInvoiceLocally</code>, <code>verifyInvoiceBatchLocally</code>, <code>buildZugferdHybridPdf</code>, <code>buildVerificationReportPdf</code>, <code>verifyVerificationReceipt</code>, <code>extractEmbeddedReceiptFromPdf</code>, <code>validateXRechnungInput</code>, and <code>buildXRechnungCiiXml</code> directly from <code>packages/einvoice/dist/index.js</code>.
        </p>
      </section>
      <section>
        <h2>Stateless public HTTP endpoints (no auth required)</h2>
        <p>
          For quick tests or CI pipelines with fictional data, call the stateless endpoints directly:
        </p>
        <pre><code>{`# Inspect an incoming XRechnung XML or ZUGFeRD PDF
curl -sS -X POST https://api.openpo.dev/api/v1/public/inspect-einvoice \\
  -F "file=@invoice.xml" -F "expectedIban=DE89370400440532013000"

# Generate and round-trip check an outgoing XRechnung 3.0 XML from JSON
curl -sS -X POST https://api.openpo.dev/api/v1/public/generate-xrechnung \\
  -H "content-type: application/json" -d @invoice.json

# Generate a readable ZUGFeRD Hybrid PDF (with embedded factur-x.xml)
curl -sS -X POST https://api.openpo.dev/api/v1/public/generate-xrechnung \\
  -H "content-type: application/json" -d '{"format":"zugferd_pdf", ...}' -o invoice-zugferd.pdf

# Run stateless 6-gate 3-way PO + goods-receipt + IBAN verification (zero DB)
curl -sS -X POST https://api.openpo.dev/api/v1/public/verify-three-way \\
  -H "content-type: application/json" \\
  -d '{"xml":"...","approvedVendor":{"status":"approved","iban":"DE89370400440532013000"},"order":{"poNumber":"PO-2026-00001"}}'

# Inspect + receive an Ed25519 receipt, render a printable PDF report, and verify offline via CLI
curl -sS -X POST https://openbeleg.de/api/inspect-einvoice -F "file=@invoice-zugferd.pdf" > inspected.json
jq '{receipt, checks, locale: "de"}' inspected.json | curl -sS -X POST https://openbeleg.de/api/receipt-pdf \\
  -H "content-type: application/json" -d @- -o pruefbericht.pdf
node packages/einvoice/dist/cli.js verify-receipt pruefbericht.pdf --online`}</code></pre>
        <p>
          Public Ed25519 verification keys are published at <a href="/.well-known/openbeleg-jwks.json">/.well-known/openbeleg-jwks.json</a>. Missing or invalid input fields return HTTP 422 with exact field paths and EN 16931 / XRechnung rule codes. You can also try the interactive generator at <a href="/generate">/generate</a>.
        </p>
      </section>
      <section>
        <h2>Agent-Native Discovery &amp; Public Keyless MCP (No API Key)</h2>
        <p>
          Any AI agent or MCP client (Claude Code, Codex, Cursor, Hermes) can connect directly to the stateless EN 16931 &amp; OpenBeleg Streamable HTTP MCP server with <strong>zero signup and zero API key</strong>:
        </p>
        <pre><code>{`# Public Keyless Streamable HTTP MCP (6 tools + 2 resources)
OpenBeleg (DE): https://api.openbeleg.de/v1/mcp/public
OpenPO    (EN): https://api.openpo.dev/v1/mcp/public

# Tools: einvoice_list_samples, einvoice_inspect, einvoice_verify_receipt, einvoice_generate, einvoice_render_report_pdf, einvoice_verify_three_way
# Resources: openbeleg://jwks, openbeleg://criteria

# Machine-readable agent discovery endpoints (host-aware on openbeleg.de & openpo.dev)
GET /llms.txt
GET /SKILL.md
GET /openapi.json
GET /.well-known/agent-card.json
GET /.well-known/openbeleg.json
GET /.well-known/openbeleg-jwks.json`}</code></pre>
      </section>
      <section>
        <h2>Connect an Authenticated Workspace MCP Client over HTTP</h2>
        <p>
          For full procurement control (16 tools: budgets, vendors, anti-smurfing requisitions, PO issuance, Ed25519 spend leases, 3-way invoice match, opt-in <strong>DATEV EXTF v700</strong> / SEPA pain.001 exports, plus all 6 stateless EN 16931 tools incl. QR PDF reports and stateless 3-way PO/receipt verification), set the server URL to <code>https://api.openpo.dev/v1/mcp</code> and pass <code>Authorization: Bearer &lt;scoped_agent_key&gt;</code>. The workspace administrator controls the agent&rsquo;s scopes and spending policy.
        </p>
      </section>
      <section>
        <h2>Build the local MCP stdio bridge</h2>
        <p>
          For a client that starts MCP servers as local processes, use Git, Node.js 22 or later, and pnpm 9.15.0:
        </p>
        <pre><code>{`pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --version
# Keyless OpenBeleg mode (no OPENPO_API_KEY required):
node packages/mcp-cli/dist/index.js --public`}</code></pre>
        <p>
          The version command prints <code>@openpo/mcp 2.0.0</code>. Pass <code>--public</code> to connect keyless to <code>https://api.openbeleg.de/v1/mcp/public</code>, or set <code>OPENPO_API_KEY</code> in your client&rsquo;s secret settings for workspace procurement mode.
        </p>
      </section>
      <section>
        <h2>MIT Node SDK: offline Ed25519 verification, stateless EN 16931 client &amp; supplier portal</h2>
        <p>
          The MIT-licensed, zero-dependency <code>@openpo/sdk</code> lets any commercial app, ERP, or agent verify <code>openbeleg.receipt.v1</code> Ed25519 receipts offline (<code>verifyOpenBelegReceipt</code> + pinned <code>fetchOpenBelegJwks</code>), call the stateless EN 16931 inspector, generator, and 6-gate 3-way verifier (<code>inspectEinvoicePublic</code>, <code>generateEinvoicePublic</code>, <code>verifyThreeWayPublic</code>), verify Ed25519 Spend Leases (<code>verifyOpenPoSpendLease</code>), and integrate supplier portals (<code>fetchSupplierPo</code>, <code>acknowledgeSupplierPo</code>, <code>submitSupplierInvoice</code>) — with zero AGPLv3 dependencies.
        </p>
        <pre><code>{`pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL, fetchOpenBelegJwks, verifyOpenBelegReceipt } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL, typeof fetchOpenBelegJwks, typeof verifyOpenBelegReceipt)"`}</code></pre>
        <p>
          The SDK check prints <code>openpo-v2 function function</code>. Always verify against a trusted public key or pinned official JWKS. The SDK and MCP bridge carry the MIT license. The e-invoice engine, ledger, web app, and API carry the AGPLv3 license. <a href="https://github.com/subtract0/openpo">Browse the source and licenses.</a>
        </p>
      </section>
    </Guide>
  );
}
