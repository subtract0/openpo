import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { DPA_VERSION, LEGAL_EFFECTIVE } from '@openpo/einvoice';
import { Guide } from '../_components/Guide';
import {
  detectBrandFromHost,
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
  const sp = await searchParams;
  const isBeleg = brand === 'openbeleg';
  const locale: 'de' | 'en' =
    sp.lang === 'de' ? 'de' : sp.lang === 'en' ? 'en' : isBeleg ? 'de' : 'en';
  const de = locale === 'de';

  if (de) {
    return (
      <Guide
        title={
          LEGAL_EFFECTIVE
            ? 'Vertrag über die Auftragsverarbeitung (Art. 28 DSGVO)'
            : 'Vertrag über die Auftragsverarbeitung (Art. 28 DSGVO · Entwurf v1.0)'
        }
        intro={`Version ${DPA_VERSION} · Stand: 08.12.2026 · Elektronischer Abschluss nach Art. 28 Abs. 9 DSGVO.`}
        locale="de"
        brand={brand}
        langSwitchHref="/dpa?lang=en"
        langSwitchLabel="English"
      >
        {!LEGAL_EFFECTIVE && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
            <strong>Entwurf v1.0 (Stand 08.12.2026):</strong> wird nach Betreiberfreigabe beim Anlegen eines Workspace
            bzw. im Checkout per Klick abgeschlossen. Nutze bis dahin fiktive Musterdaten oder die zustandslosen
            öffentlichen Prüfendpunkte ohne Speicherung.
          </div>
        )}

        <section>
          <h2>Präambel und Abschluss</h2>
          <p>
            Diese Vereinbarung gilt zwischen dem Kunden als Verantwortlichem und Dr. Alexander Monas — Unpolished
            Consulting (OpenPO), Alte Benninghofer Str. 1A, 44263 Dortmund, als Auftragsverarbeiter. Sie kommt zustande,
            wenn der Kunde einen Workspace anlegt oder einen bezahlten Tarif bucht und dabei das Pflichtfeld zur
            Akzeptanz von AGB und AVV aktiviert. Der Abschluss erfolgt elektronisch, eine Unterschrift ist nicht nötig;
            Art. 28 Abs. 9 DSGVO lässt das elektronische Format ausdrücklich zu.
          </p>
          <p>
            Protokolliert werden die Version (<code>{DPA_VERSION}</code>), der Zeitpunkt und der Workspace; dieser
            Nachweis wird im Dashboard angezeigt. Eine druckbare Fassung steht jederzeit unter <code>/dpa</code> bereit.
          </p>
        </section>

        <section>
          <h2>§ 1 Gegenstand und Dauer</h2>
          <p>(1) Gegenstand ist die Verarbeitung personenbezogener Daten im gehosteten Workspace (Anlage 1). Die Verarbeitung erfolgt im Auftrag des Kunden.</p>
          <p>
            (2) Die zustandslosen öffentlichen Endpunkte (<code>/check</code>, <code>/verify</code>,{' '}
            <code>/generate</code>, <code>/api/v1/public/*</code>, <code>/v1/mcp/public</code>) verarbeiten Inhalte
            nur flüchtig im Arbeitsspeicher und speichern sie nicht. Für sie gilt diese AVV entsprechend, soweit Uploads
            personenbezogene Daten enthalten.
          </p>
          <p>(3) Die AVV gilt, solange der Anbieter personenbezogene Daten für den Kunden verarbeitet.</p>
        </section>

        <section>
          <h2>§ 2 Weisungen</h2>
          <p>(1) Der Auftragsverarbeiter verarbeitet nur auf dokumentierte Weisung. Weisungen sind:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>die Konfiguration und Aktionen im Dashboard,</li>
            <li>API- und MCP-Aufrufe des Kunden und der von ihm berechtigten Agenten,</li>
            <li>diese AVV.</li>
          </ul>
          <p>(2) Hält der Auftragsverarbeiter eine Weisung für rechtswidrig, informiert er den Kunden unverzüglich (Art. 28 Abs. 3 UAbs. 2 DSGVO).</p>
          <p>(3) Eine Verarbeitung aufgrund gesetzlicher Pflicht nach Art. 28 Abs. 3 lit. a DSGVO bleibt zulässig. Der Kunde wird vorher informiert, soweit das Gesetz das erlaubt.</p>
        </section>

        <section>
          <h2>§ 3 Vertraulichkeit</h2>
          <p>
            Zur Verarbeitung befugte Personen sind auf Vertraulichkeit verpflichtet oder unterliegen einer gesetzlichen
            Verschwiegenheitspflicht. Derzeit hat ausschließlich der Betreiber Zugriff auf Produktivsysteme.
          </p>
        </section>

        <section>
          <h2>§ 4 Sicherheit der Verarbeitung</h2>
          <p>
            (1) Es gelten die technischen und organisatorischen Maßnahmen (TOM) aus Anlage 2. (2) Der
            Auftragsverarbeiter darf die Maßnahmen weiterentwickeln, wenn das Schutzniveau nicht sinkt.
          </p>
        </section>

        <section>
          <h2>§ 5 Unterauftragsverarbeiter</h2>
          <p>(1) Der Kunde genehmigt die in Anlage 3 genannten Unterauftragsverarbeiter allgemein (Art. 28 Abs. 2 DSGVO).</p>
          <p>(2) Ein neuer oder ersetzter Unterauftragsverarbeiter wird mindestens 30 Tage vorher auf <code>/dpa</code> (Änderungshistorie) und per E-Mail an die hinterlegte Kontaktadresse angekündigt.</p>
          <p>
            (3) Der Kunde kann innerhalb dieser Frist aus sachlichem Datenschutzgrund widersprechen. Ein Widerspruch ist
            möglich durch Kündigung des bezahlten Tarifs zum Zeitpunkt der Änderung im Kundenportal oder durch Löschung
            des Workspace. Ein individuell verhandelter Weiterbetrieb ohne den neuen Unterauftragsverarbeiter wird nicht
            angeboten.
          </p>
          <p>(4) Der Auftragsverarbeiter erlegt jedem Unterauftragsverarbeiter vertraglich gleichwertige Datenschutzpflichten auf.</p>
        </section>

        <section>
          <h2>§ 6 Unterstützungspflichten</h2>
          <p>
            (1) <strong>Betroffenenrechte (Art. 15–22 DSGVO):</strong> Die Daten lassen sich selbst exportieren,
            berichtigen und löschen — im Dashboard, per API und per MCP. Darüber hinaus unterstützt der
            Auftragsverarbeiter, soweit die Self-Service-Funktionen nicht ausreichen und es ihm zumutbar ist.
          </p>
          <p>
            (2) <strong>Verletzungen des Schutzes personenbezogener Daten:</strong> Meldung an den Kunden unverzüglich,
            möglichst binnen 48 Stunden nach Bekanntwerden. Sie enthält die Angaben nach Art. 33 Abs. 3 DSGVO, soweit
            bekannt.
          </p>
          <p>
            (3) Bei Datenschutz-Folgenabschätzungen und Konsultationen (Art. 35, 36 DSGVO) stellt der
            Auftragsverarbeiter die verfügbaren Informationen bereit, vorrangig diese AVV mit Anlagen und die
            öffentliche Dokumentation.
          </p>
        </section>

        <section>
          <h2>§ 7 Löschung und Rückgabe</h2>
          <p>(1) Der Kunde kann alle Daten jederzeit selbst exportieren (API, MCP, Dashboard-Exporte).</p>
          <p>
            (2) Löscht der Kunde den Workspace selbst im Dashboard (Owner-Schlüssel und Namensbestätigung), werden die
            Produktivdaten sofort gelöscht. Lokale Server-Sicherungskopien laufen spätestens nach 14 Tagen,
            verschlüsselte Off-Host-Sicherungskopien spätestens nach 30 Tagen automatisch aus. Eine gesetzliche
            Aufbewahrungspflicht des Auftragsverarbeiters bleibt vorbehalten.
          </p>
          <p>(3) Endet ein bezahlter Tarif, endet nicht die Verarbeitung. Der Workspace besteht als Community-Workspace fort, bis der Kunde ihn löscht.</p>
        </section>

        <section>
          <h2>§ 8 Nachweise und Kontrollen</h2>
          <p>(1) Der Auftragsverarbeiter weist die Einhaltung vorrangig nach durch diese AVV, die TOM, den öffentlich einsehbaren Quellcode (AGPLv3) und die öffentliche Dokumentation.</p>
          <p>
            (2) Vor-Ort-Prüfungen sind nur zulässig, wenn diese Nachweise im Einzelfall nachweislich nicht ausreichen.
            Sie müssen mit mindestens 30 Tagen Vorlauf angekündigt werden und finden höchstens einmal je Kalenderjahr
            statt, es sei denn, es gibt einen konkreten Anlass. Dabei sind die Rechte anderer Kunden zu wahren. Der
            Kunde trägt seine Kosten selbst. Für den Aufwand des Auftragsverarbeiters kann eine angemessene Vergütung
            verlangt werden, außer die Prüfung ergibt einen erheblichen Verstoß.
          </p>
        </section>

        <section>
          <h2>§ 9 Drittlandübermittlung &amp; § 10 Haftung, Rangfolge</h2>
          <p>
            Eine Übermittlung in ein Drittland erfolgt nur nach Kapitel V DSGVO (siehe Anlage 3). Für die Haftung gilt
            Art. 82 DSGVO; im Übrigen gelten die Haftungsregeln der AGB. Widersprechen sich AVV und AGB im Datenschutz,
            geht die AVV vor.
          </p>
        </section>

        <section>
          <h2>Anlage 1 · Gegenstand, Art, Zweck, Daten, Betroffene</h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <tbody>
                <tr className="border-b"><th className="py-2 pr-4 font-semibold">Art und Zweck</th><td className="py-2">Speicherung, Abgleich und Prüfung von Bestellungen, Wareneingängen, Lieferantenstammdaten, E-Rechnungen; Freigabe-Workflows, Audit-Journal; Exporte (DATEV EXTF v700, JSON, SEPA-Testdateien). Ein gehosteter SEPA-Zahlungsdatei-Export für reale Rechnungen ist derzeit pausiert.</td></tr>
                <tr className="border-b"><th className="py-2 pr-4 font-semibold">Datenarten</th><td className="py-2">Geschäftliche Kontaktdaten (Name, geschäftliche E-Mail, Telefon); Lieferantenstammdaten einschließlich Bankverbindung (IBAN, verschlüsselt gespeichert) und USt-ID; Rechnungs- und Bestellinhalte; Rollen-, Freigabe- und Protokolldaten; technische Zugriffsdaten (gehashte IP-Adresse, Zeitstempel).</td></tr>
                <tr className="border-b"><th className="py-2 pr-4 font-semibold">Betroffene</th><td className="py-2">Beschäftigte des Kunden (Einkäufer, Freigeber, Buchhaltung); Ansprechpartner von Lieferanten; Einzelunternehmer als Lieferanten.</td></tr>
                <tr className="border-b"><th className="py-2 pr-4 font-semibold">Besondere Kategorien (Art. 9)</th><td className="py-2">Nicht vorgesehen.</td></tr>
                <tr><th className="py-2 pr-4 font-semibold">Ort der Verarbeitung</th><td className="py-2">EU-Server (VPS) von Hostinger Operations UAB im Rechenzentrum Vilnius, Litauen (EU).</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2>Anlage 2 · Technische und organisatorische Maßnahmen (Art. 32 DSGVO)</h2>
          <ol className="list-decimal space-y-2 pl-6">
            <li><strong>Verschlüsselung bei der Übertragung:</strong> ausschließlich HTTPS mit TLS 1.2/1.3 (Let&rsquo;s Encrypt), automatische Umleitung von HTTP.</li>
            <li><strong>Verschlüsselung gespeicherter Daten:</strong> Lieferanten-IBANs liegen in einem mit AES-256-GCM verschlüsselten Tresor. Klartext-IBANs erscheinen nie in Prüfprotokollen oder Prüfnachweisen (nur SHA-256-Präfix). Off-Host-Sicherungskopien sind mit <code>age</code> verschlüsselt.</li>
            <li><strong>Zugangs- und Zugriffskontrolle:</strong> Rollentrennung (Owner, Finance-Admin, Freigeber, Agent); API-Schlüssel nur als Hash gespeichert; gescopte Agenten-Schlüssel mit Budget- und Ausgabengrenzen; 4-Augen-Sperre bei IBAN-Änderungen; Host- und Origin-Prüfung gegen DNS-Rebinding; administrativer Serverzugang ausschließlich per SSH-Schlüssel (Passwort-Login deaktiviert).</li>
            <li><strong>Trennung:</strong> isolierte Container je Dienst, internes Datenbanknetz ohne öffentliche Erreichbarkeit, logische Mandantentrennung je Workspace in allen Datenbankabfragen.</li>
            <li><strong>Integrität und Nachvollziehbarkeit:</strong> manipulationserkennbares Audit-Journal; Ed25519-signierte Prüfnachweise; unveränderliche Export-Historie.</li>
            <li><strong>Verfügbarkeit und Wiederherstellung:</strong> tägliche komprimierte Datenbank-Sicherung lokal auf dem EU-Server (14 Tage Rotation) sowie tägliche <code>age</code>-verschlüsselte Sicherungskopien (Datenbank + Belegablage) auf einem getrennten Betreibersystem mit SHA-256-Prüfsummen und 30 Tagen Rotation.</li>
            <li><strong>Datenminimierung:</strong> Öffentliche Prüfendpunkte speichern keine Dateien. Ratelimits arbeiten flüchtig im Arbeitsspeicher.</li>
            <li><strong>Transparente Einschränkung:</strong> Hochgeladene Originalbelege liegen im gehosteten Workspace derzeit auf dem lokalen Serverdatenträger ohne WORM-Sperrfrist. Die gesetzliche GoBD-Archivierung bleibt beim Kunden.</li>
          </ol>
        </section>

        <section>
          <h2>Anlage 3 · Genehmigte Unterauftragsverarbeiter</h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b"><th className="py-2 pr-4">Unternehmen</th><th className="py-2 pr-4">Leistung</th><th className="py-2">Ort / Rechtsgrundlage</th></tr>
              </thead>
              <tbody>
                <tr className="border-b"><td className="py-2 pr-4 font-semibold">Hostinger International Ltd., Zypern / Hostinger Operations UAB</td><td className="py-2 pr-4">Server (VPS) für Anwendung, Web und PostgreSQL-Datenbank von openpo.dev und openbeleg.de</td><td className="py-2">EU (Rechenzentrum Vilnius, Litauen)</td></tr>
                <tr className="border-b"><td className="py-2 pr-4 font-semibold">Stripe Payments Europe, Ltd., Irland</td><td className="py-2 pr-4">Abonnementabwicklung, Steuerberechnung, Rechnungen, Kundenportal. Verarbeitet nur Vertrags- und Zahlungsdaten des Kunden, keine Workspace-Inhalte.</td><td className="py-2">EU; Weiterübermittlung an Stripe, Inc. (USA) nach EU-US Data Privacy Framework bzw. Standardvertragsklauseln</td></tr>
                <tr><td className="py-2 pr-4 font-semibold">Porkbun LLC, USA</td><td className="py-2 pr-4">DNS-Auflösung und Weiterleitung der Betreiber-Kontaktadressen. Keine Workspace- oder Rechnungsdaten.</td><td className="py-2">USA; Standardvertragsklauseln</td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-neutral-600">
            <strong>Änderungshistorie:</strong> v1.0 (08.12.2026): erste Fassung zum elektronischen Klick-Abschluss.
          </p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title={
        LEGAL_EFFECTIVE
          ? 'Data Processing Agreement (GDPR Art. 28)'
          : 'Data Processing Agreement (GDPR Art. 28 · Draft v1.0)'
      }
      intro={`Version ${DPA_VERSION} · As of 2026-12-08 · Convenience translation. The German version prevails.`}
      locale="en"
      brand={brand}
      langSwitchHref="/dpa?lang=de"
      langSwitchLabel="Deutsch"
    >
      {!LEGAL_EFFECTIVE && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Draft v1.0 (as of 2026-12-08):</strong> once released, concluded by click when creating a workspace
          or at checkout. Until then, evaluate with fictional data or the stateless zero-storage public endpoints.
        </div>
      )}

      <section>
        <h2>Preamble and conclusion</h2>
        <p>
          This agreement is between the Customer as controller and Dr. Alexander Monas — Unpolished Consulting
          (OpenPO), Alte Benninghofer Str. 1A, 44263 Dortmund, Germany, as processor. It is concluded when the Customer
          creates a workspace or books a paid plan and ticks the required Terms &amp; DPA acceptance checkbox. It is
          concluded electronically and needs no signature; Art. 28(9) GDPR expressly permits the electronic form.
        </p>
        <p>
          Version (<code>{DPA_VERSION}</code>), timestamp and workspace are logged and displayed in the dashboard. A
          printable copy is always available at <code>/dpa</code>.
        </p>
      </section>

      <section>
        <h2>§ 1 Subject matter and duration</h2>
        <p>(1) Processing of personal data in the hosted workspace on the Customer&rsquo;s behalf (Annex 1).</p>
        <p>
          (2) The stateless public endpoints (<code>/check</code>, <code>/verify</code>, <code>/generate</code>,{' '}
          <code>/api/v1/public/*</code>, <code>/v1/mcp/public</code>) process content in memory only and do not store
          it. This DPA applies to them accordingly where uploads contain personal data.
        </p>
        <p>(3) The DPA applies for as long as the Provider processes personal data for the Customer.</p>
      </section>

      <section>
        <h2>§ 2 Instructions</h2>
        <p>(1) Processing occurs only on documented instructions: dashboard configuration and actions, API and MCP calls by the Customer and authorised agents, and this DPA.</p>
        <p>(2) The processor informs the Customer without delay if it considers an instruction unlawful (Art. 28(3) subpara. 2 GDPR).</p>
        <p>(3) Processing required by law under Art. 28(3)(a) GDPR remains permitted, with prior notice where the law allows.</p>
      </section>

      <section>
        <h2>§ 3 Confidentiality &amp; § 4 Security</h2>
        <p>
          Authorised persons are bound to confidentiality; currently only the operator has access to production
          systems. The technical and organisational measures in Annex 2 apply and may evolve as long as the level of
          protection does not decrease.
        </p>
      </section>

      <section>
        <h2>§ 5 Sub-processors</h2>
        <p>(1) The Customer gives general authorisation for the sub-processors in Annex 3 (Art. 28(2) GDPR).</p>
        <p>(2) A new or replaced sub-processor is announced at least 30 days in advance at <code>/dpa</code> (change log) and by e-mail to the contact address on file.</p>
        <p>(3) The Customer may object for a legitimate data-protection reason within that period by cancelling the paid plan effective on the change date in the customer portal, or by deleting the workspace. Individually negotiated continued operation without the new sub-processor is not offered.</p>
        <p>(4) Sub-processors are bound to equivalent data-protection obligations.</p>
      </section>

      <section>
        <h2>§ 6 Assistance</h2>
        <p>(1) <strong>Data-subject rights (Art. 15–22 GDPR):</strong> self-service export, correction and deletion via dashboard, API and MCP. Further assistance is provided where self-service is insufficient and reasonable.</p>
        <p>(2) <strong>Personal data breaches:</strong> notified without undue delay, where possible within 48 hours of becoming aware, with the information under Art. 33(3) GDPR as far as known.</p>
        <p>(3) For DPIAs and prior consultations (Art. 35, 36 GDPR), the processor provides the available information, primarily this DPA with its annexes and the public documentation.</p>
      </section>

      <section>
        <h2>§ 7 Deletion and return</h2>
        <p>(1) Self-service export of all data at any time (API, MCP, dashboard exports).</p>
        <p>
          (2) On self-service workspace deletion in the dashboard (owner key and workspace-name confirmation),
          production data is deleted immediately. On-server database dumps expire automatically within 14 days and
          encrypted off-host backups within 30 days, subject to statutory retention duties.
        </p>
        <p>(3) The end of a paid plan does not end processing. The workspace continues as a Community workspace until the Customer deletes it.</p>
      </section>

      <section>
        <h2>§ 8 Evidence and audits</h2>
        <p>(1) Compliance is primarily demonstrated by this DPA, the TOMs, the public source code (AGPLv3), and the public documentation.</p>
        <p>(2) On-site audits only where that evidence demonstrably does not suffice, with at least 30 days&rsquo; notice, at most once per calendar year unless there is a specific cause, respecting other customers&rsquo; rights; each party bears its own costs and reasonable compensation may be charged unless a material breach is found.</p>
      </section>

      <section>
        <h2>§ 9 Third-country transfers &amp; § 10 Liability, precedence</h2>
        <p>Third-country transfers occur only under Chapter V GDPR (see Annex 3). Art. 82 GDPR applies; otherwise the Terms of Service. On data protection, this DPA prevails over the Terms.</p>
      </section>

      <section>
        <h2>Annex 1 · Processing Details, Data Categories &amp; Data Subjects</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <tbody>
              <tr className="border-b"><th className="py-2 pr-4 font-semibold">Nature and purpose</th><td className="py-2">Storage, matching and verification of purchase orders, goods receipts, supplier master records and e-invoices; approval workflows, audit journal; exports (DATEV EXTF v700, JSON, SEPA test files). Hosted SEPA payment files for real invoices are currently paused.</td></tr>
              <tr className="border-b"><th className="py-2 pr-4 font-semibold">Categories of data</th><td className="py-2">Business contact details (name, work email, phone); supplier master records including banking details (IBAN, stored encrypted) and VAT ID; invoice and order contents; role, approval and audit logs; technical access metadata (hashed IP, timestamps).</td></tr>
              <tr className="border-b"><th className="py-2 pr-4 font-semibold">Data subjects</th><td className="py-2">Customer employees (buyers, approvers, accounting staff); supplier contact persons; sole-proprietor suppliers.</td></tr>
              <tr className="border-b"><th className="py-2 pr-4 font-semibold">Special categories (Art. 9)</th><td className="py-2">Not intended.</td></tr>
              <tr><th className="py-2 pr-4 font-semibold">Processing location</th><td className="py-2">EU server (VPS) operated by Hostinger Operations UAB in the Vilnius, Lithuania (EU) data centre.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Annex 2 · Technical &amp; Organisational Measures (Art. 32 GDPR)</h2>
        <ol className="list-decimal space-y-2 pl-6">
          <li><strong>Encryption in transit:</strong> HTTPS only with TLS 1.2/1.3 (Let&rsquo;s Encrypt) and automatic HTTP-to-HTTPS redirect.</li>
          <li><strong>Encryption at rest:</strong> Supplier IBANs stored in an AES-256-GCM encrypted vault. Plaintext IBANs never appear in logs or Ed25519 receipts (SHA-256 prefix only). Off-host backups are encrypted with <code>age</code>.</li>
          <li><strong>Access control:</strong> Role separation (Owner, Finance Admin, Approver, Agent); API keys stored as hashes only; scoped agent keys with budget and spend caps; 4-eyes hold on IBAN changes; host/origin checks against DNS rebinding; server administration via SSH keys only (password login disabled).</li>
          <li><strong>Separation:</strong> Isolated container per service, private internal database network, logical tenant isolation per workspace in all queries.</li>
          <li><strong>Integrity and accountability:</strong> Tamper-evident audit journal; Ed25519-signed receipts; immutable export batch history.</li>
          <li><strong>Availability and recovery:</strong> Daily compressed PostgreSQL dump on the EU server (14-day rotation) plus daily <code>age</code>-encrypted snapshots (database + invoice archive) pulled to a separate operator-controlled system with SHA-256 verification and 30-day rotation.</li>
          <li><strong>Data minimisation:</strong> Public verification endpoints store zero files. Rate limits are held in memory.</li>
          <li><strong>Transparent limitation:</strong> Uploaded invoice originals in hosted workspaces currently reside on local server disk without a WORM retention lock. Statutory GoBD archiving remains the Customer&rsquo;s responsibility.</li>
        </ol>
      </section>

      <section>
        <h2>Annex 3 · Authorised Sub-processors</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b"><th className="py-2 pr-4">Entity</th><th className="py-2 pr-4">Service</th><th className="py-2">Location / Legal basis</th></tr>
            </thead>
            <tbody>
              <tr className="border-b"><td className="py-2 pr-4 font-semibold">Hostinger International Ltd. (Cyprus) / Hostinger Operations UAB</td><td className="py-2 pr-4">EU VPS hosting for application, web and PostgreSQL database of openpo.dev and openbeleg.de</td><td className="py-2">EU (Vilnius, Lithuania data centre)</td></tr>
              <tr className="border-b"><td className="py-2 pr-4 font-semibold">Stripe Payments Europe, Ltd. (Ireland)</td><td className="py-2 pr-4">Subscription billing, tax calculation, VAT invoices, customer portal; contract and payment data only (no workspace contents)</td><td className="py-2">EU; onward transfer to Stripe, Inc. (USA) under EU-US Data Privacy Framework or SCCs</td></tr>
              <tr><td className="py-2 pr-4 font-semibold">Porkbun LLC (USA)</td><td className="py-2 pr-4">DNS resolution and operator contact-mail forwarding only; no workspace or invoice data</td><td className="py-2">USA; Standard Contractual Clauses</td></tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-neutral-600">
          <strong>Change log:</strong> v1.0 (2026-12-08): initial click-wrap edition.
        </p>
      </section>
    </Guide>
  );
}
