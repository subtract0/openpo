import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Guide } from '../_components/Guide';
import {
  detectBrandFromHost,
  getBrandContactInfo,
  getHeaderHost,
  getRouteMetadataForHost,
} from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'dpa');
}

export default async function DpaPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const host = getHeaderHost(await headers());
  const brand = detectBrandFromHost(host);
  const contact = getBrandContactInfo(brand);
  const sp = await searchParams;
  const isBeleg = brand === 'openbeleg';
  const locale: 'de' | 'en' =
    sp.lang === 'de' ? 'de' : sp.lang === 'en' ? 'en' : isBeleg ? 'de' : 'en';
  const de = locale === 'de';

  if (de) {
    return (
      <Guide
        title="Auftragsverarbeitungsvertrag (Art. 28 DSGVO · Entwurf)"
        intro="Standard-AVV auf Basis von Art. 28 DSGVO und den EU-Standardvertragsklauseln (Durchführungsbeschluss (EU) 2021/915) inkl. aller Pflichtanlagen für gehostete OpenPO-/OpenBeleg-Workspaces."
        locale="de"
        brand={brand}
        langSwitchHref="/dpa?lang=en"
        langSwitchLabel="English"
      >
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Status (Stand 06.12.2026 · Entwurf zur Betreiberfreigabe):</strong> Das Ansehen oder Ausdrucken dieser
          Vorlage begründet noch keinen Vertragsschluss. Vor der Verarbeitung realer personenbezogener Daten in einem
          gehosteten Workspace ist ein abgeschlossener AVV erforderlich; nutze bis dahin fiktive Musterdaten oder den
          zustandslosen Free-Prüfer ohne Dateispeicherung.
        </div>

        <section>
          <h2>1. Vertragsgegenstand, Weisungsbindung &amp; Vertraulichkeit</h2>
          <p>
            Der Kunde ist Verantwortlicher im Sinne des Art. 4 Nr. 7 DSGVO; der im <a href="/impressum">Impressum</a>{' '}
            genannte Betreiber (Dr. Alexander Monas) handelt als Auftragsverarbeiter im Sinne des Art. 28 DSGVO. Die
            Verarbeitung erfolgt ausschließlich auf dokumentierte Weisung des Kunden (einschließlich API-/MCP-Aufrufen
            und Dashboard-Aktionen) und unter Wahrung der Vertraulichkeit nach Art. 28 Abs. 3 lit. b DSGVO. Basis sind
            die{' '}
            <a href="https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj/de">
              EU-Standardvertragsklauseln für Auftragsverarbeiter (Beschluss 2021/915)
            </a>
            .
          </p>
        </section>

        <section>
          <h2>2. Unterstützung, Meldepflichten, Löschung &amp; Kontrolle</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Betroffenenrechte:</strong> Unterstützung bei Auskunft, Berichtigung, Löschung, Einschränkung und
              Datenübertragbarkeit (Art. 15–20 DSGVO) im Rahmen der technischen Möglichkeiten.
            </li>
            <li>
              <strong>Verletzungen des Schutzes personenbezogener Daten:</strong> Unverzügliche Meldung an den Kunden
              nach Bekanntwerden (Art. 33 DSGVO) inklusive Art des Vorfalls, betroffener Kategorien und Gegenmaßnahmen.
            </li>
            <li>
              <strong>Rückgabe &amp; Löschung bei Vertragsende:</strong> Export der Workspace-Daten vor Kündigungsende;
              anschließende Löschung aller Produktivdaten sowie verschlüsselter Sicherungskopien nach Ablauf der
              Backup-Rotation, soweit keine gesetzlichen Aufbewahrungspflichten entgegenstehen.
            </li>
            <li>
              <strong>Nachweise &amp; Audits:</strong> Bereitstellung aller erforderlichen Informationen zum Nachweis
              der Einhaltung von Art. 28 DSGVO; Prüfungen nach vorheriger Abstimmung zu üblichen Geschäftszeiten.
            </li>
          </ul>
        </section>

        <section>
          <h2>Anlage 1 · Gegenstand, Art, Zweck, Datenkategorien &amp; Betroffene</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Zustandslose Prüf- &amp; Generator-Endpunkte (<code>/check</code>, <code>/verify</code>, <code>/generate</code>, <code>/v1/mcp/public</code>):</strong>{' '}
              Ausschließlich flüchtige Verarbeitung im Arbeitsspeicher ohne Datenbank- oder Dateiablage; keine
              dauerhafte Auftragsverarbeitung.
            </li>
            <li>
              <strong>Gehostete B2B-Workspaces:</strong> Speicherung und Abgleich von Bestellungen (POs),
              Wareneingängen, Lieferantenstammdaten, strukturierten E-Rechnungen, Prüf-/Freigabeprotokollen und
              Buchhaltungsexporten (DATEV EXTF v700, CSV, SEPA-Testdateien).
            </li>
            <li>
              <strong>Datenkategorien &amp; Betroffene:</strong> Geschäftliche Kontaktdaten (Name, geschäftliche E-Mail,
              Telefon), Rollen/Freigabeaktionen von Einkäufern/Buchhaltern sowie Stammdaten und Bankverbindungen
              (IBAN, USt-IdNr.) von Lieferanten bzw. Einzelunternehmern. Keine besonderen Kategorien nach Art. 9 DSGVO
              vorgesehen.
            </li>
          </ul>
        </section>

        <section>
          <h2>Anlage 2 · Technische und organisatorische Maßnahmen (Art. 32 DSGVO)</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Verschlüsselung bei Übertragung:</strong> Ausschließliche HTTPS-Auslieferung mit TLS 1.2/1.3
              (Let&rsquo;s Encrypt, automatische HTTP→HTTPS-Weiterleitung).
            </li>
            <li>
              <strong>Zugriffskontrolle &amp; Rechtebegrenzung:</strong> Rollentrennung (Admin, Freigeber, gescopte
              Agent-API-Keys mit Budgets/Limits), 4-Augen-Sperre bei Lieferanten-IBAN-Änderungen und
              Origin-/Host-Schutz gegen DNS-Rebinding.
            </li>
            <li>
              <strong>Datenminimierung &amp; Geheimhaltung:</strong> Verschlüsselter Lieferanten-IBAN-Tresor;
              Klartext-IBANs werden niemals in Prüfprotokollen oder Ed25519-Prüfnachweisen ausgegeben (nur
              SHA-256-Präfix).
            </li>
            <li>
              <strong>Verfügbarkeit &amp; Trennung:</strong> Isolierte Docker-Container und separates Datenbank-Netzwerk;
              verschlüsselte Off-Host-Wiederherstellungskopien. Hinweis zur Ehrlichkeit: Hochgeladene Originalbelege
              in gehosteten Workspaces liegen derzeit auf lokalem Server-Datenträger ohne WORM-Sperrfrist — das
              gesetzliche GoBD-Archiv führt der Kunde separat.
            </li>
          </ul>
        </section>

        <section>
          <h2>Anlage 3 · Genehmigte Unterauftragsverarbeiter</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Hostinger International Ltd. (EU-VPS-Infrastruktur):</strong> Betrieb der Anwendungs-, Web- und
              PostgreSQL-Container für <code>openpo.dev</code> und <code>openbeleg.de</code>.
            </li>
            <li>
              <strong>Stripe Payments Europe, Ltd. (Irland / EU):</strong> Abwicklung von B2B-Abonnements,
              Steuerberechnung, Rechnungsstellung und Self-Service-Kundenportal.
            </li>
            <li>
              <strong>Porkbun LLC (USA, Standardvertragsklauseln):</strong> Ausschließlich DNS-Auflösung und
              E-Mail-Weiterleitung für Betreiber-Kontaktadressen (<code>info@openbeleg.de</code>,{' '}
              <code>contact@openpo.dev</code>); keine Verarbeitung von Rechnungs- oder Workspace-Daten.
            </li>
          </ul>
        </section>

        <section>
          <h2>Abschluss anfragen</h2>
          <p>
            Für den unterzeichneten Abschluss der AVV nach Betreiberfreigabe genügt eine E-Mail an{' '}
            <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a> unter Angabe von Firma, Anschrift und
            Vertretungsberechtigtem.
          </p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title="Data Processing Agreement (GDPR Art. 28 · Draft)"
      intro="Standard GDPR Article 28 DPA based on European Commission Implementing Decision (EU) 2021/915, including Processing Annex, Technical & Organizational Measures (Art. 32), and Subprocessor list."
      locale="en"
      brand={brand}
      langSwitchHref="/dpa?lang=de"
      langSwitchLabel="Deutsch"
    >
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
        <strong>Status (as of 2026-12-06 · Pre-release draft):</strong> Viewing or printing this draft does not execute
        an agreement. A concluded DPA is required before entrusting real personal data to a hosted workspace; evaluate
        with fictional records or the stateless zero-storage public checker in the meantime.
      </div>

      <section>
        <h2>1. Subject Matter, Instructions &amp; Confidentiality</h2>
        <p>
          The business customer acts as controller (Art. 4(7) GDPR) and the operator named in the{' '}
          <a href="/impressum">legal notice</a> (Dr. Alexander Monas) acts as processor (Art. 28 GDPR). Processing
          occurs strictly on documented customer instructions (including API/MCP calls and dashboard actions) under
          statutory confidentiality duties, incorporating the{' '}
          <a href="https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj/eng">
            European Commission standard contractual clauses (Decision 2021/915)
          </a>
          .
        </p>
      </section>

      <section>
        <h2>2. Assistance, Breach Notification, Deletion &amp; Audits</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Data subject rights:</strong> Reasonable assistance with Art. 15–20 GDPR requests.
          </li>
          <li>
            <strong>Personal data breaches:</strong> Notification without undue delay upon awareness (Art. 33 GDPR),
            detailing incident nature, affected categories, and remediation steps.
          </li>
          <li>
            <strong>Return &amp; deletion:</strong> Workspace export prior to termination followed by deletion of
            production data and expiry of encrypted backups, subject to mandatory statutory retention duties.
          </li>
          <li>
            <strong>Compliance &amp; audits:</strong> Provision of Art. 28 compliance documentation and coordinated
            audits during normal business hours.
          </li>
        </ul>
      </section>

      <section>
        <h2>Annex 1 · Processing Details, Data Categories &amp; Data Subjects</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Stateless public endpoints (<code>/check</code>, <code>/verify</code>, <code>/generate</code>, <code>/v1/mcp/public</code>):</strong>{' '}
            Ephemeral in-memory processing only with zero database or disk retention.
          </li>
          <li>
            <strong>Hosted B2B workspaces:</strong> Storage and matching of purchase orders, goods receipts, supplier
            records, structured e-invoices, approval logs, and accounting exports (DATEV EXTF v700, CSV, SEPA samples).
          </li>
          <li>
            <strong>Categories &amp; subjects:</strong> Business contact details, buyer/approver workflow logs, and
            supplier / sole-proprietor master and banking details (IBAN, VAT ID). No Art. 9 special-category data is
            intended.
          </li>
        </ul>
      </section>

      <section>
        <h2>Annex 2 · Technical &amp; Organizational Measures (GDPR Art. 32)</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Encryption in transit:</strong> Strict HTTPS (TLS 1.2/1.3 via Let&rsquo;s Encrypt) with automatic
            HTTP-to-HTTPS redirection.
          </li>
          <li>
            <strong>Access control:</strong> Role separation, scoped agent API keys with budget limits, 4-eyes hold on
            supplier IBAN changes, and origin/host guards against DNS rebinding.
          </li>
          <li>
            <strong>Data minimization:</strong> Encrypted supplier IBAN vault; plaintext IBANs are never written to
            inspection logs or Ed25519 receipts (SHA-256 prefix only).
          </li>
          <li>
            <strong>Isolation &amp; backups:</strong> Isolated Docker containers and internal database network;
            encrypted off-host recovery backups. Transparent limitation: uploaded invoice originals in hosted
            workspaces currently reside on local server disk without an enforced WORM retention lock — the customer
            retains primary GoBD archiving responsibility.
          </li>
        </ul>
      </section>

      <section>
        <h2>Annex 3 · Authorized Subprocessors</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Hostinger International Ltd. (EU VPS infrastructure):</strong> Hosting of application, web, and
            PostgreSQL containers for <code>openpo.dev</code> and <code>openbeleg.de</code>.
          </li>
          <li>
            <strong>Stripe Payments Europe, Ltd. (Ireland / EU):</strong> Subscription billing, tax calculation, VAT
            invoicing, and self-service customer portal.
          </li>
          <li>
            <strong>Porkbun LLC (USA, SCCs):</strong> DNS resolution and operator contact email forwarding only (
            <code>info@openbeleg.de</code>, <code>contact@openpo.dev</code>); does not process invoices or workspace
            records.
          </li>
        </ul>
      </section>

      <section>
        <h2>Request signature</h2>
        <p>
          To request an executed copy once commercial sign-off completes, email{' '}
          <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a> with your legal entity name, address,
          and authorized signatory.
        </p>
      </section>
    </Guide>
  );
}
