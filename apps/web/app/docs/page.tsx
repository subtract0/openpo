import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'docs');
}

export default async function DocsPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const host = getHeaderHost(await headers());
  const brand = detectBrandFromHost(host);
  const sp = await searchParams;
  const isBeleg = brand === 'openbeleg';
  const locale: 'de' | 'en' =
    sp.lang === 'de' ? 'de' : sp.lang === 'en' ? 'en' : isBeleg ? 'de' : 'en';
  const de = locale === 'de';
  const brandName = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const publicMcpUrl = isBeleg
    ? 'https://api.openbeleg.de/v1/mcp/public'
    : 'https://api.openpo.dev/v1/mcp/public';

  if (de) {
    return (
      <Guide
        title={`Anleitung · ${brandName}`}
        intro="Von der sofortigen E-Rechnungsprüfung mit Ed25519-Prüfbericht über schlüsselfreies MCP bis zum vollständigen 3-Wege-Abgleich mit DATEV EXTF v700."
        locale="de"
        brand={brand}
        langSwitchHref="/docs?lang=en"
        langSwitchLabel="English"
      >
        <section>
          <h2>1. E-Rechnung prüfen &amp; Ed25519-Prüfbericht erhalten</h2>
          <p>
            Öffne <a href="/check?lang=de">/check</a> für Einzel- und Stapelprüfungen (bis zu 15 Dateien) oder{' '}
            <a href="/verify?lang=de">/verify</a> zur Empfängerprüfung. Wähle einen Musterfall oder lade eine
            strukturierte XRechnung (UBL/CII) bzw. ein ZUGFeRD-/Factur-X-Hybrid-PDF hoch. Gescannte Bild-PDFs ohne
            eingebettetes <code>factur-x.xml</code> enthalten keine maschinenlesbaren Rechnungsfelder.
          </p>
          <p className="mt-3">
            Jede Einzelprüfung erstellt einen kryptografisch signierten{' '}
            <strong>Ed25519-Prüfnachweis (<code>openbeleg.receipt.v1</code>)</strong> sowie auf Klick einen druckbaren
            A4-<strong>PDF-Prüfbericht mit QR-Code</strong> und eingebettetem <code>openbeleg-receipt.json</code>.
            Empfänger prüfen das PDF direkt auf <a href="/verify?lang=de">/verify</a> oder offline per CLI gegen unseren
            öffentlichen Schlüssel (<a href="/.well-known/openbeleg-jwks.json">/.well-known/openbeleg-jwks.json</a>):
          </p>
          <pre>
            <code>{`# Prüfnachweis oder Prüfbericht-PDF lokal verifizieren (gepinnter JWKS-Schlüssel)
node packages/einvoice/dist/cli.js verify-receipt pruefbericht.pdf --online

# Signiertes receipt.json lokal prüfen & als A4-PDF-Prüfbericht rendern
node packages/einvoice/dist/cli.js render-report receipt.json --out pruefbericht.pdf --online`}</code>
          </pre>
        </section>

        <section>
          <h2>2. Was die technische Prüfung abdeckt (und was nicht)</h2>
          <p>
            Der Prüfbericht zeigt deterministisch geprüfte EN-16931-/XRechnung-3.0.2-Rechenregeln (
            <code>BR-CO-10/13/15/16</code> inkl. Anzahlung <code>BT-113</code> und offenem Zahlbetrag{' '}
            <code>BT-115</code>), Adress- und Kontaktpflichtfelder sowie bei hinterlegter Referenz den Abgleich von
            IBAN, Bestellnummer und Nettobetrag. Transparente Abgrenzung (§ 5a UWG): {brandName} ist eine offene
            technische Eigenprüfung — <strong>kein amtliches Gütesiegel und kein akkreditiertes DAkkS-/eIDAS-/KoSIT-Drittzertifikat</strong>.
            Für verbindliche B2G-Einreichungen ergänzend den offiziellen KoSIT-Validator verwenden und
            Lieferanten-Bankdaten bei Abweichungen über einen unabhängig verifizierten Kanal bestätigen.
          </p>
        </section>

        <section>
          <h2>3. Agent-Native-Anbindung (MCP, CLI &amp; Discovery)</h2>
          <p>
            KI-Agenten (Claude Code, Codex, Cursor, Hermes u. a.) binden {brandName} ohne Konto und ohne API-Key direkt
            über den öffentlichen Streamable-HTTP-MCP-Server ein:
          </p>
          <pre>
            <code>{`# Öffentlicher schlüsselfreier MCP (6 Tools inkl. PDF-Prüfbericht & 3-Wege-Match + 2 Ressourcen, 0 Auth)
${publicMcpUrl}

# Authentifizierter Workspace-MCP (16 Tools inkl. Budgets, POs, 3-Wege-Match & DATEV EXTF v700)
https://api.openpo.dev/v1/mcp

# Lokaler stdio-Proxy ohne API-Key
node packages/mcp-cli/dist/index.js --public`}</code>
          </pre>
          <p>
            Maschinenlesbare Einstiegspunkte für Agenten:{' '}
            <a href="/llms.txt">/llms.txt</a> · <a href="/SKILL.md">/SKILL.md</a> ·{' '}
            <a href="/openapi.json">/openapi.json</a> ·{' '}
            <a href="/.well-known/agent-card.json">/.well-known/agent-card.json</a> ·{' '}
            <a href="/developers">/developers</a>.
          </p>
        </section>

        <section>
          <h2>4. Arbeitsbereich, 4-Augen-IBAN-Schutz &amp; Exporte (DATEV EXTF v700 / SEPA)</h2>
          <ol className="list-decimal space-y-2 pl-6">
            <li>
              Starte den <a href="/dashboard?autostart=demo">Demo-Arbeitsbereich</a> mit fiktiven Musterdaten für
              Bestellung (PO), Wareneingang und Lieferantenportal.
            </li>
            <li>
              Änderungen an einer hinterlegten Lieferanten-IBAN sperren Zahlungen automatisch bis zur Freigabe durch
              eine zweite Rolle (4-Augen-Prinzip).
            </li>
            <li>
              <strong>DATEV EXTF v700 (produktiv):</strong> Freigegebene Belege lassen sich als echter DATEV-EXTF-v700-Buchungsstapel
              (<code>SKR03</code> oder <code>SKR04</code>, Windows-1252, CRLF, deterministischer SHA-256-Nachweis) oder
              als allgemeine CSV-Datei exportieren — im Dashboard sowie über das MCP-Tool{' '}
              <code>voucher_export_approved</code>. Testimport im eigenen DATEV-Mandanten vor Produktiveinsatz prüfen.
            </li>
            <li>
              <strong>SEPA XML (<code>pain.001.001.09</code>):</strong> Nutzt strikt den offenen Zahlbetrag{' '}
              <code>BT-115</code>; in der Demo und lokal aktiv, gehosteter Live-Zahllauf bis zur Bankabnahme pausiert.
            </li>
          </ol>
        </section>

        <section>
          <h2>5. Zugang, Archivierung &amp; typische Fragen</h2>
          <dl className="space-y-4">
            <div>
              <dt className="font-semibold">Speicherung &amp; GoBD-Archiv</dt>
              <dd>
                Öffentliche Prüf- und Generator-Routen (<code>/check</code>, <code>/verify</code>,{' '}
                <code>/generate</code>, <code>/v1/mcp/public</code>) verarbeiten Dateien ausschließlich im
                Arbeitsspeicher und speichern nichts. Gehostete Workspaces sichern hochgeladene Originalbelege aktuell
                auf Server-Datenträger ohne WORM-Sperrfrist — die gesetzliche GoBD-Archivierung verbleibt beim Kunden.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Arbeitsbereich auf anderem Gerät öffnen</dt>
              <dd>
                Admin-Key im Passwortmanager sichern und direkt im <a href="/dashboard">/dashboard</a> einen
                Backup-Admin-Key erzeugen, damit ein Geräteverlust keinen Zugang sperrt.
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Abo verwalten oder kündigen</dt>
              <dd>
                Über das Stripe-Kundenportal auf <a href="/billing?lang=de">/billing</a> (funktioniert per
                Abrechnungs-E-Mail auch ohne gespeichertes Token) — komplett ohne Support-Ticket.
              </dd>
            </div>
          </dl>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title={`Guide · ${brandName}`}
      intro="From stateless EN 16931 invoice checks with Ed25519 PDF reports and keyless MCP to full 3-way PO matching and DATEV EXTF v700 exports."
      locale="en"
      brand={brand}
      langSwitchHref="/docs?lang=de"
      langSwitchLabel="Deutsch"
    >
      <section>
        <h2>1. Verify an e-invoice &amp; download an Ed25519 PDF report</h2>
        <p>
          Open <a href="/check">/check</a> for single or multi-file batch checks (up to 15 invoices) or{' '}
          <a href="/verify">/verify</a> to verify a received invoice or receipt. Select a built-in sample or upload
          structured XRechnung XML (UBL/CII) or a hybrid ZUGFeRD/Factur-X PDF. Scanned image PDFs without embedded XML
          do not contain structured fields.
        </p>
        <p className="mt-3">
          Every single check issues a cryptographically signed{' '}
          <strong>Ed25519 receipt (<code>openbeleg.receipt.v1</code>)</strong> plus a 1-click printable{' '}
          <strong>A4 PDF verification report with a scannable QR code</strong> and embedded{' '}
          <code>openbeleg-receipt.json</code>. Recipients can verify PDFs on <a href="/verify">/verify</a> or offline
          via CLI against <a href="/.well-known/openbeleg-jwks.json">/.well-known/openbeleg-jwks.json</a>:
        </p>
        <pre>
          <code>{`# Verify a receipt or Prüfbericht PDF locally (pinned official JWKS)
node packages/einvoice/dist/cli.js verify-receipt pruefbericht.pdf --online

# Verify a signed receipt.json and render a printable A4 QR PDF report locally
node packages/einvoice/dist/cli.js render-report receipt.json --out pruefbericht.pdf --online`}</code>
        </pre>
      </section>

      <section>
        <h2>2. Scope of deterministic checks</h2>
        <p>
          The report covers deterministic EN 16931 / XRechnung 3.0.2 arithmetic (<code>BR-CO-10/13/15/16</code>{' '}
          including <code>BT-113</code> prepayments and <code>BT-115</code> due payable), mandatory address/contact
          fields, and optional reference matching against supplier IBAN, PO number, and net amount. Transparent scope
          (§ 5a UWG): {brandName} performs automated technical self-checks — it is{' '}
          <strong>not an accredited DAkkS, eIDAS, or KoSIT third-party certification</strong>. Run the official KoSIT
          validator for formal B2G submissions and confirm bank-detail changes over an independently verified channel.
        </p>
      </section>

      <section>
        <h2>3. Agent-native access (MCP, CLI &amp; Discovery)</h2>
        <p>
          AI agents (Claude Code, Codex, Cursor, Hermes, etc.) can connect without an account or API key via Streamable
          HTTP MCP:
        </p>
        <pre>
          <code>{`# Keyless public MCP (6 tools incl. PDF report & 3-way match + 2 resources, zero auth)
${publicMcpUrl}

# Authenticated workspace MCP (16 tools incl. budgets, POs, 3-way match & DATEV EXTF v700)
https://api.openpo.dev/v1/mcp

# Local stdio MCP bridge without API key
node packages/mcp-cli/dist/index.js --public`}</code>
        </pre>
        <p>
          Machine-readable discovery endpoints: <a href="/llms.txt">/llms.txt</a> ·{' '}
          <a href="/SKILL.md">/SKILL.md</a> · <a href="/openapi.json">/openapi.json</a> ·{' '}
          <a href="/.well-known/agent-card.json">/.well-known/agent-card.json</a> ·{' '}
          <a href="/developers">/developers</a>.
        </p>
      </section>

      <section>
        <h2>4. Workspaces, 4-eyes IBAN protection &amp; exports (DATEV EXTF v700 / SEPA)</h2>
        <ol className="list-decimal space-y-2 pl-6">
          <li>
            Open the <a href="/dashboard?autostart=demo">demo workspace</a> with fictional sample data to walk through
            purchase orders, goods receipts, and the supplier portal.
          </li>
          <li>
            Supplier IBAN changes trigger a 4-eyes hold until confirmed by a second authorized role.
          </li>
          <li>
            <strong>DATEV EXTF v700 (live):</strong> Export matched vouchers as a real DATEV EXTF v700 posting batch (
            <code>SKR03</code> or <code>SKR04</code>, Windows-1252, CRLF, deterministic SHA-256 wire-byte digest) or as
            general CSV — via the dashboard or the <code>voucher_export_approved</code> MCP tool. Test-import into your
            accounting setup before production cutover.
          </li>
          <li>
            <strong>SEPA XML (<code>pain.001.001.09</code>):</strong> Strictly uses <code>BT-115</code> due payable;
            active in demo and open-source core, while hosted live payment runs remain paused pending bank acceptance.
          </li>
        </ol>
      </section>

      <section>
        <h2>5. Access, storage &amp; common questions</h2>
        <dl className="space-y-4">
          <div>
            <dt className="font-semibold">Storage &amp; GoBD archive</dt>
            <dd>
              Stateless public routes (<code>/check</code>, <code>/verify</code>, <code>/generate</code>,{' '}
              <code>/v1/mcp/public</code>) run purely in memory and never store uploaded invoices. Hosted workspaces
              currently store uploaded originals on local disk without an enforced WORM retention lock — maintain your
              statutory GoBD archive separately.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Opening a workspace on another device</dt>
            <dd>
              Keep your workspace admin key in a password manager and mint a backup admin key inside{' '}
              <a href="/dashboard">/dashboard</a> so a lost device never locks you out.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Managing or cancelling a subscription</dt>
            <dd>
              Open the Stripe Customer Portal from <a href="/billing">/billing</a> (works via billing email even
              without a saved workspace token) to download VAT invoices, update cards, or cancel at period end with zero
              support tickets.
            </dd>
          </div>
        </dl>
      </section>
    </Guide>
  );
}
