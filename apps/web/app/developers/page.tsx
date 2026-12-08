import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { MCP_TOOL_COUNTS } from '@openpo/einvoice';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'developers');
}

export default async function DevelopersPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  const sp = await searchParams;
  const isBeleg = brand === 'openbeleg';
  const locale: 'de' | 'en' =
    sp.lang === 'de' ? 'de' : sp.lang === 'en' ? 'en' : isBeleg ? 'de' : 'en';
  const de = locale === 'de';
  const apiHost = isBeleg ? 'https://api.openbeleg.de' : 'https://api.openpo.dev';
  const webHost = isBeleg ? 'https://openbeleg.de' : 'https://openpo.dev';

  if (de) {
    return (
      <Guide
        title={isBeleg ? 'OpenBeleg & OpenPO für Entwickler und Agenten' : 'OpenPO lokal oder per HTTP & MCP einbinden'}
        intro="Deterministische EN-16931-/XRechnung-3.0.2-Prüfung, Generierung und 3-Wege-Abgleich lokal ohne Datenbank ausführen oder per schlüsselfreiem bzw. authentifiziertem MCP einbinden."
        locale="de"
        brand={brand}
        langSwitchHref="/developers?lang=en"
        langSwitchLabel="English"
      >
        <section>
          <h2>Lokale Zero-DB-CLI &amp; 3-Wege-Prüfer</h2>
          <p>
            XRechnung 3.0.2 XML (inkl. Anzahlung BT-113/BT-115, Skonto BR-DE-18 und Gutschriften Typ 381 mit BT-25) erzeugen
            oder eingehende Rechnungen gegen Lieferanten-IBAN, Bestellung und Wareneingang ganz ohne PostgreSQL prüfen:
            einmal <code>@openpo/einvoice</code> bauen und lokal starten.
          </p>
          <pre><code>{`git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/einvoice build
node packages/einvoice/dist/cli.js --help`}</code></pre>
          <p>
            Verfügbare Befehle: <code>check &lt;rechnung.xml|pdf&gt;</code>,{' '}
            <code>verify &lt;rechnung.xml|pdf&gt; --context referenz.json</code> (3-Wege-Abgleich mit exaktem BT-115-Zahlbetrag),{' '}
            <code>verify-batch &lt;ordner&gt; --context batch.json --html bericht.html</code>,{' '}
            <code>verify-receipt &lt;receipt.json|pruefbericht.pdf&gt; --online</code> (gepinnte Ed25519-Prüfung),{' '}
            <code>render-report &lt;receipt.json&gt; --out pruefbericht.pdf --online</code> und{' '}
            <code>generate &lt;rechnung.json&gt; --out rechnung.xml --pdf rechnung.pdf</code> (Regelbesteuerung, § 19 UStG
            Kleinunternehmer Kat. E, § 13b UStG Reverse Charge Kat. AE und innergem. EU-Lieferung Kat. K).
          </p>
        </section>

        <section>
          <h2>Zustandslose öffentliche HTTP-Endpunkte (ohne API-Key)</h2>
          <p>
            Für schnelle Tests, CI-Pipelines oder Produktintegrationen lassen sich die öffentlichen Endpunkte ohne Anmeldung aufrufen
            (Fair-Use-Limit: derzeit 20 Anfragen je 5 Minuten und IP, max. 2 MB je Datei):
          </p>
          <pre><code>{`# Eingehende XRechnung (XML) oder ZUGFeRD-PDF prüfen
curl -sS -X POST ${apiHost}/api/v1/public/inspect-einvoice \\
  -F "file=@invoice.xml" -F "expectedIban=DE89370400440532013000"

# XRechnung 3.0.2 XML oder ZUGFeRD-Hybrid-PDF aus JSON erzeugen
curl -sS -X POST ${apiHost}/api/v1/public/generate-xrechnung \\
  -H "content-type: application/json" -d @invoice.json

# Zustandsloser 6-Gate-3-Wege-Abgleich (Bestellung + Wareneingang + IBAN, ohne Datenbank)
curl -sS -X POST ${apiHost}/api/v1/public/verify-three-way \\
  -H "content-type: application/json" \\
  -d '{"xml":"...","approvedVendor":{"status":"approved","iban":"DE89370400440532013000"},"order":{"poNumber":"PO-2026-00001"}}'

# Ed25519-Prüfnachweis abrufen, druckbaren PDF-Prüfbericht rendern & offline prüfen
curl -sS -X POST ${webHost}/api/inspect-einvoice -F "file=@invoice-zugferd.pdf" > inspected.json
jq '{receipt, checks, locale: "de"}' inspected.json | curl -sS -X POST ${webHost}/api/receipt-pdf \\
  -H "content-type: application/json" -d @- -o pruefbericht.pdf
node packages/einvoice/dist/cli.js verify-receipt pruefbericht.pdf --online`}</code></pre>
          <p>
            Der öffentliche Ed25519-Schlüssel liegt unter{' '}
            <a href="/.well-known/openbeleg-jwks.json">/.well-known/openbeleg-jwks.json</a>. Fehlerhafte Eingaben liefern
            HTTP 422 mit exakten Feldpfaden und EN-16931-Regelcodes. Den reproduzierbaren 18-Fälle-Benchmark gibt es unter{' '}
            <a href="/benchmark?lang=de">/benchmark</a> (JSON mit Ed25519-Signatur:{' '}
            <a href="/api/benchmark">/api/benchmark</a>).
          </p>
        </section>

        <section>
          <h2>Agent-Discovery &amp; schlüsselfreies MCP ({MCP_TOOL_COUNTS.public} Tools ohne API-Key)</h2>
          <p>
            Jeder MCP-Client (Claude Code, Codex, Cursor, Hermes) verbindet sich per <code>POST</code> (JSON-RPC 2.0 Streamable
            HTTP) direkt ohne Konto und ohne API-Key (<code>GET</code> antwortet mit HTTP 405 und JSON-Hinweis):
          </p>
          <pre><code>{`# Öffentliches Streamable-HTTP-MCP (${MCP_TOOL_COUNTS.public} Tools + 2 Ressourcen, 40 Anfr. / 5 Min.)
OpenBeleg (DE): https://api.openbeleg.de/v1/mcp/public
OpenPO    (EN): https://api.openpo.dev/v1/mcp/public

# Tools: einvoice_list_samples, einvoice_inspect, einvoice_verify_receipt,
#        einvoice_generate, einvoice_render_report_pdf, einvoice_verify_three_way
# Ressourcen: openbeleg://jwks, openbeleg://criteria

# Maschinenlesbare Discovery-Endpunkte
GET /llms.txt · /SKILL.md · /openapi.json
GET /.well-known/agent-card.json · /.well-known/openbeleg.json · /.well-known/openbeleg-jwks.json`}</code></pre>
        </section>

        <section>
          <h2>Authentifiziertes Workspace-MCP ({MCP_TOOL_COUNTS.workspace} Tools)</h2>
          <p>
            Für Budgets, Lieferantenstammdaten, Anti-Smurfing-Freigaben, Bestellungen, Ed25519 Spend Leases, 3-Wege-Abgleich
            und DATEV EXTF v700 (SKR03/SKR04; SEPA-XML nur Demo &amp; Self-Host, im gehosteten Betrieb pausiert) plus alle{' '}
            {MCP_TOOL_COUNTS.public} zustandslosen EN-16931-Tools: Server-URL{' '}
            <code>https://api.openpo.dev/v1/mcp</code> mit Header <code>Authorization: Bearer &lt;agent_key&gt;</code>.
          </p>
        </section>

        <section>
          <h2>Lokale stdio-MCP-Brücke &amp; MIT-Node-SDK</h2>
          <p>
            <code>@openpo/mcp</code> und <code>@openpo/sdk</code> stehen unter der <strong>MIT-Lizenz</strong> (ohne AGPL-Abhängigkeiten).
            Installation aktuell aus dem Quellcode (npm-Veröffentlichung folgt):
          </p>
          <pre><code>{`pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --public

pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL, fetchOpenBelegJwks, verifyOpenBelegReceipt } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL, typeof fetchOpenBelegJwks, typeof verifyOpenBelegReceipt)"`}</code></pre>
          <p>
            Kern, API und Web-Anwendung stehen unter <strong>GNU AGPLv3</strong>. Für die Einbettung in Closed-Source-Produkte
            ohne AGPL-Pflichten gibt es die <a href="/billing?lang=de">kommerzielle Lizenz (Enterprise)</a>.{' '}
            <a href="https://github.com/subtract0/openpo">Quellcode &amp; Lizenzen auf GitHub ansehen.</a>
          </p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title="Integrate OpenPO locally or over HTTP & MCP"
      intro="Run deterministic EN 16931 / XRechnung 3.0.2 generation and 3-way invoice verification locally with zero database, or connect an MCP client keyless or with a scoped workspace key."
      locale="en"
      brand={brand}
      langSwitchHref="/developers?lang=de"
      langSwitchLabel="Deutsch"
    >
      <section>
        <h2>Zero-database local E-Rechnung CLI &amp; 3-way verifier</h2>
        <p>
          Need to generate XRechnung 3.0.2 XML (including prepayments BT-113/BT-115 and Type 381 credit notes with BT-25 references) or verify an incoming invoice against approved vendor bank details, purchase order lines, and goods receipts without PostgreSQL? Build <code>@openpo/einvoice</code> once and run it locally.
        </p>
        <pre><code>{`git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/einvoice build
node packages/einvoice/dist/cli.js --help`}</code></pre>
        <p>
          Available commands: <code>check &lt;invoice.xml|pdf&gt;</code>, <code>verify &lt;invoice.xml|pdf&gt; --context reference.json</code> (single-invoice 3-way match returning exact BT-115 payable amount), <code>verify-batch &lt;folder&gt; --context batch.json --html report.html</code> (folder audit + standalone HTML report), <code>verify-receipt &lt;receipt.json|pruefbericht.pdf&gt; --jwks jwks.json</code> (offline or pinned <code>--online</code> Ed25519 receipt verification), <code>render-report &lt;receipt.json&gt; --out pruefbericht.pdf --online</code>, and <code>generate &lt;invoice.json&gt; --out invoice.xml --pdf invoice.pdf [--brand openpo|openbeleg]</code> (standard VAT, § 19 UStG Kleinunternehmer Cat. E, § 13b UStG Reverse Charge Cat. AE, and § 4 Nr. 1b UStG EU Intra-Community Supply Cat. K).
        </p>
      </section>
      <section>
        <h2>Stateless public HTTP endpoints (no auth required)</h2>
        <p>
          For quick tests, CI pipelines, or direct integration (fair-use rate limit: currently 20 requests per 5 minutes per IP, max 2 MB per file):
        </p>
        <pre><code>{`# Inspect an incoming XRechnung XML or ZUGFeRD PDF
curl -sS -X POST ${apiHost}/api/v1/public/inspect-einvoice \\
  -F "file=@invoice.xml" -F "expectedIban=DE89370400440532013000"

# Generate and round-trip check an outgoing XRechnung 3.0.2 XML from JSON
curl -sS -X POST ${apiHost}/api/v1/public/generate-xrechnung \\
  -H "content-type: application/json" -d @invoice.json

# Run stateless 6-gate 3-way PO + goods-receipt + IBAN verification (zero DB)
curl -sS -X POST ${apiHost}/api/v1/public/verify-three-way \\
  -H "content-type: application/json" \\
  -d '{"xml":"...","approvedVendor":{"status":"approved","iban":"DE89370400440532013000"},"order":{"poNumber":"PO-2026-00001"}}'

# Inspect + receive an Ed25519 receipt, render a printable PDF report, and verify offline via CLI
curl -sS -X POST ${webHost}/api/inspect-einvoice -F "file=@invoice-zugferd.pdf" > inspected.json
jq '{receipt, checks, locale: "en"}' inspected.json | curl -sS -X POST ${webHost}/api/receipt-pdf \\
  -H "content-type: application/json" -d @- -o report.pdf
node packages/einvoice/dist/cli.js verify-receipt report.pdf --online`}</code></pre>
        <p>
          Public Ed25519 verification keys are published at <a href="/.well-known/openbeleg-jwks.json">/.well-known/openbeleg-jwks.json</a>. Invalid inputs return HTTP 422 with exact field paths and EN 16931 rule codes. Inspect the reproducible 18-case benchmark at <a href="/benchmark">/benchmark</a> (Ed25519-signed JSON: <a href="/api/benchmark">/api/benchmark</a>).
        </p>
      </section>
      <section>
        <h2>Agent-Native Discovery &amp; Public Keyless MCP ({MCP_TOOL_COUNTS.public} Tools, No API Key)</h2>
        <p>
          Any AI agent or MCP client (Claude Code, Codex, Cursor, Hermes) connects via <code>POST</code> (Streamable HTTP JSON-RPC 2.0) with <strong>zero signup and zero API key</strong> (<code>GET</code> returns HTTP 405 with JSON discovery details):
        </p>
        <pre><code>{`# Public Keyless Streamable HTTP MCP (${MCP_TOOL_COUNTS.public} tools + 2 resources, 40 req / 5 min)
OpenPO    (EN): https://api.openpo.dev/v1/mcp/public
OpenBeleg (DE): https://api.openbeleg.de/v1/mcp/public

# Tools: einvoice_list_samples, einvoice_inspect, einvoice_verify_receipt,
#        einvoice_generate, einvoice_render_report_pdf, einvoice_verify_three_way
# Resources: openbeleg://jwks, openbeleg://criteria

# Machine-readable agent discovery endpoints (host-aware)
GET /llms.txt · /SKILL.md · /openapi.json
GET /.well-known/agent-card.json · /.well-known/openpo.json · /.well-known/openbeleg-jwks.json`}</code></pre>
      </section>
      <section>
        <h2>Connect an Authenticated Workspace MCP Client ({MCP_TOOL_COUNTS.workspace} Tools)</h2>
        <p>
          For full procurement control ({MCP_TOOL_COUNTS.workspace} tools: budgets, vendors, anti-smurfing requisitions, PO issuance, Ed25519 spend leases, 3-way invoice match, opt-in <strong>DATEV EXTF v700</strong> exports — SEPA XML: demo &amp; self-host only, hosted live payment files paused — plus all {MCP_TOOL_COUNTS.public} stateless EN 16931 tools), set the server URL to <code>https://api.openpo.dev/v1/mcp</code> and pass <code>Authorization: Bearer &lt;scoped_agent_key&gt;</code>.
        </p>
      </section>
      <section>
        <h2>Build the local MCP stdio bridge &amp; MIT Node SDK</h2>
        <p>
          The MCP stdio bridge (<code>@openpo/mcp</code>) and zero-dependency Node SDK (<code>@openpo/sdk</code>) are <strong>MIT-licensed</strong> with zero AGPL dependencies. Install from source today (npm publication pending):
        </p>
        <pre><code>{`pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --public

pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL, fetchOpenBelegJwks, verifyOpenBelegReceipt } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL, typeof fetchOpenBelegJwks, typeof verifyOpenBelegReceipt)"`}</code></pre>
        <p>
          The core engine, API, and web app carry the <strong>GNU AGPLv3</strong> licence. To embed OpenPO inside proprietary products without AGPL obligations, see the <a href="/billing">Enterprise commercial licence</a>. <a href="https://github.com/subtract0/openpo">Browse the source and licences on GitHub.</a>
        </p>
      </section>
    </Guide>
  );
}
