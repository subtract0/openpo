import { Guide } from '../_components/Guide';

export const metadata = {
  title: 'Local E-Rechnung CLI, Verifier, MCP and SDK | OpenPO',
  description:
    'Run local zero-database XRechnung 3.0 generation and 3-way invoice verification, connect an MCP client, or verify a spend lease with the Node SDK.',
};

export default function DevelopersPage() {
  return (
    <Guide
      title="Integrate OpenPO locally or over HTTP"
      intro="Run deterministic EN 16931 / XRechnung 3.0 generation and 3-way invoice verification locally with zero database, or connect an MCP client to a hosted workspace."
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
          Available commands: <code>check &lt;invoice.xml|pdf&gt;</code>, <code>verify &lt;invoice.xml|pdf&gt; --context reference.json</code> (single-invoice 3-way match returning exact BT-115 payable amount), <code>verify-batch &lt;folder&gt; --context batch.json --html report.html</code> (folder audit + standalone HTML report), <code>verify-receipt &lt;receipt.json|pruefbericht.pdf&gt; --jwks jwks.json</code> (offline or pinned <code>--online</code> Ed25519 receipt verification), and <code>generate &lt;invoice.json&gt; --out invoice.xml --pdf invoice.pdf [--brand openpo|openbeleg]</code> (XRechnung 3.0 XML + ZUGFeRD Hybrid PDF with Types 380, 381, and 384). You can also import <code>verifyInvoiceLocally</code>, <code>verifyInvoiceBatchLocally</code>, <code>buildZugferdHybridPdf</code>, <code>buildVerificationReportPdf</code>, <code>verifyVerificationReceipt</code>, <code>extractEmbeddedReceiptFromPdf</code>, <code>validateXRechnungInput</code>, and <code>buildXRechnungCiiXml</code> directly from <code>packages/einvoice/dist/index.js</code>.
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
        <h2>Connect an MCP client over HTTP</h2>
        <p>
          In an MCP client with Streamable HTTP support, set the server URL to <code>https://api.openpo.dev/v1/mcp</code>. Set the Authorization header to <code>Bearer</code> followed by a scoped agent key from your workspace. Store the key in the client&rsquo;s secret settings. The workspace administrator controls the agent&rsquo;s scopes and spending policy.
        </p>
      </section>
      <section>
        <h2>Build the local MCP stdio bridge</h2>
        <p>
          For a client that starts MCP servers as local processes, use Git, Node.js 22 or later, and pnpm 9.15.0:
        </p>
        <pre><code>{`pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --version`}</code></pre>
        <p>
          The command prints <code>@openpo/mcp 2.0.0</code>. Set your client&rsquo;s command to <code>node</code> and pass the absolute path to <code>packages/mcp-cli/dist/index.js</code> as its only argument. Set <code>OPENPO_API_KEY</code> through your client&rsquo;s secret settings.
        </p>
      </section>
      <section>
        <h2>Verify a spend lease or integrate a supplier portal</h2>
        <p>
          The Node SDK exposes <code>verifyOpenPoSpendLease</code> for signature and expiry checks and <code>fetchSupplierPo</code> for reading an order. Verify against the buyer&rsquo;s trusted public key. An offline verifier cannot determine whether a lease has already been consumed.
        </p>
        <pre><code>{`pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL)"`}</code></pre>
        <p>
          The SDK check prints <code>openpo-v2</code>. The SDK and MCP bridge carry the MIT license. The e-invoice engine, ledger, web app, and API carry the AGPLv3 license. <a href="https://github.com/subtract0/openpo">Browse the source and licenses.</a>
        </p>
      </section>
    </Guide>
  );
}
