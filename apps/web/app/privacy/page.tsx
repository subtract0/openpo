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
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'privacy');
}

export default async function PrivacyPage({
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
        title="Datenschutz & Datenverarbeitung"
        intro="Klare Trennung zwischen zustandsloser Arbeitsspeicher-Prüfung (null Dateispeicherung) und gehosteten B2B-Arbeitsbereichen."
        locale="de"
        brand={brand}
        langSwitchHref="/privacy?lang=en"
        langSwitchLabel="English"
      >
        <section>
          <h2>1. Verantwortlicher</h2>
          <p>
            Verantwortlicher im Sinne der DSGVO für den Betrieb von {contact.brandName} ({contact.domain}) ist Dr.
            Alexander Monas. Anschrift und Pflichtangaben stehen im <a href="/impressum">Impressum</a>. Datenschutzanfragen
            bitte an <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>.
          </p>
        </section>

        <section>
          <h2>2. Öffentliche Prüfung, Generator &amp; schlüsselfreier MCP (keine Speicherung)</h2>
          <p>
            Die öffentlichen Werkzeuge (<a href="/check?lang=de">/check</a>, <a href="/verify?lang=de">/verify</a>,{' '}
            <a href="/generate?lang=de">/generate</a>, <code>/api/inspect-einvoice</code>, <code>/api/receipt-pdf</code>,{' '}
            <code>/api/verify-receipt</code> sowie der öffentliche MCP-Server <code>/v1/mcp/public</code>) verarbeiten
            hochgeladene Rechnungen und Referenzwerte ausschließlich flüchtig im Arbeitsspeicher und geben das Ergebnis
            sofort zurück. Es findet kein Datenbank- oder Datei-Archivschreibvorgang statt; IBANs werden gehasht und
            nicht im Klartext protokolliert. Zum Schutz vor Missbrauch nutzt ein temporärer Arbeitsspeicher-Zähler
            Netzwerkdaten für Rate-Limiting (Art. 6 Abs. 1 lit. f DSGVO).
          </p>
        </section>

        <section>
          <h2>3. Gehostete Workspaces &amp; Lieferantenportale</h2>
          <p>
            Ein angelegter Arbeitsbereich speichert Einkaufsdaten, Lieferantenkontakte, verschlüsselte
            Lieferanten-Bankdaten, Bestellungen, Wareneingänge, Prüfprotokolle und hochgeladene Portal-Belege auf der
            EU-VPS-Infrastruktur von Hostinger (Rechenzentrum Vilnius, Litauen) sowie tägliche, <code>age</code>-verschlüsselte
            Sicherungskopien auf einem getrennten Betreibersystem (Rotation: 30 Tage). Das Dashboard speichert den
            Workspace-Zugangsschlüssel nur lokal im Browser (<code>localStorage</code>). Vor der Eingabe realer
            personenbezogener Daten siehe <a href="/dpa?lang=de">AVV nach Art. 28 DSGVO</a>.
          </p>
        </section>

        <section>
          <h2>4. Abrechnung, Hosting &amp; Korrespondenz</h2>
          <p>
            Abonnements und das Self-Service-Kundenportal werden über Stripe Payments Europe, Ltd. (Irland) abgewickelt.
            E-Mails an die Betreiber-Kontaktadresse <code>{contact.primaryEmail}</code> werden über Porkbun LLC
            (DNS/Mail-Forwarding) an das Google-Mail-Postfach des Betreibers (Google Ireland Limited / Gmail; mögliche
            Weiterübermittlung an Google LLC, USA, auf Grundlage des EU-US Data Privacy Framework) weitergeleitet; das
            betrifft ausschließlich eigene Betreiberkorrespondenz (Vertrag, Rechnung, Datenschutz) und keine
            Auftragsverarbeitung von Workspace- oder Rechnungsdaten. Rechtsgrundlagen sind Art. 6 Abs. 1 lit. b
            (Vertragserfüllung), lit. c (gesetzliche Pflichten) und lit. f DSGVO (Betriebssicherheit).
          </p>
        </section>

        <section>
          <h2>5. Zustimmungsprotokoll (AGB/AVV) &amp; Enterprise-Lizenzanfragen</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Nachweis von Vertragsschluss &amp; AVV-Abschluss:</strong> Beim Anlegen eines Workspace oder vor
              dem Checkout speichern wir die akzeptierte AGB- und AVV-Version, die Bestätigung der Unternehmereigenschaft
              (§ 14 BGB), den Zeitstempel sowie einen mit geheimem Serverschlüssel erzeugten HMAC-SHA-256-Hash der
              IP-Adresse (keine Klartext-IP). Zweck ist der Nachweis des Vertragsschlusses und der elektronischen AVV
              (Art. 6 Abs. 1 lit. b, c und f DSGVO). Speicherdauer: Dauer des Workspace bzw. Vertrags zzgl. 3 Jahre
              (regelmäßige Verjährungsfrist nach § 195 BGB); bei Self-Service-Löschung des Workspace wird der Datensatz
              mitgelöscht (verschlüsselte Off-Host-Sicherungen laufen spätestens nach 30 Tagen aus).
            </li>
            <li>
              <strong>Enterprise-Lizenzanfragen (<code>/billing#enterprise</code>):</strong> Wenn du über das Formular
              ein Standardangebot für die kommerzielle Lizenz anfragst, speichern wir Firmenname, optionale USt-ID,
              geschäftliche E-Mail-Adresse, Einsatzzweck, Sprache und einen HMAC-SHA-256-Hash der IP-Adresse zur
              Bearbeitung der Anfrage und Missbrauchsabwehr (Art. 6 Abs. 1 lit. b und f DSGVO). Die Datensätze werden
              automatisch nach 180 Tagen gelöscht, sofern kein Vertrag zustande kommt.
            </li>
          </ul>
        </section>

        <section>
          <h2>6. Rechte der betroffenen Personen</h2>
          <p>
            Du hast nach der{' '}
            <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj/de">DSGVO (Art. 15–21 und Art. 77)</a> das Recht auf
            Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit, Widerspruch sowie
            Beschwerde bei einer Datenschutz-Aufsichtsbehörde. Soweit ein Unternehmen Belege als Verantwortlicher in
            seinem Workspace verarbeitet, richte Anfragen direkt an dieses Unternehmen.
          </p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title="Privacy and Data Handling"
      intro="Clear separation between stateless in-memory inspection (zero file retention) and hosted B2B workspaces."
      locale="en"
      brand={brand}
      langSwitchHref="/privacy?lang=de"
      langSwitchLabel="Deutsch"
    >
      <section>
        <h2>1. Operator &amp; Controller</h2>
        <p>
          Dr. Alexander Monas operates {contact.brandName} ({contact.domain}). The <a href="/impressum">legal notice</a>{' '}
          gives the postal address and statutory details. For privacy questions, email{' '}
          <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>.
        </p>
      </section>
      <section>
        <h2>2. Public Checker, Generator &amp; Keyless MCP (Zero Storage)</h2>
        <p>
          Stateless public endpoints (<a href="/check">/check</a>, <a href="/verify">/verify</a>,{' '}
          <a href="/generate">/generate</a>, <code>/api/inspect-einvoice</code>, <code>/api/receipt-pdf</code>,{' '}
          <code>/api/verify-receipt</code>, and <code>/v1/mcp/public</code>) process uploaded invoices purely in memory
          and return the result immediately. There is no database write or file archive step, and raw IBANs are hashed
          rather than logged. A short-lived in-memory rate limiter uses network information to prevent abuse (Art.
          6(1)(f) GDPR).
        </p>
      </section>
      <section>
        <h2>3. Hosted Workspaces and Supplier Portals</h2>
        <p>
          A hosted workspace stores procurement records, supplier contacts, encrypted banking fields, purchase orders,
          goods receipts, matching logs, and supplier portal uploads on EU VPS infrastructure operated by Hostinger
          (Vilnius, Lithuania data centre), plus daily <code>age</code>-encrypted recovery snapshots on a separate
          operator-controlled system (30-day rotation). The dashboard stores your workspace key only in local browser
          storage. Review the <a href="/dpa?lang=en">GDPR Art. 28 DPA</a> before entering identifiable supplier or
          employee data.
        </p>
      </section>
      <section>
        <h2>4. Billing, Infrastructure &amp; Correspondence</h2>
        <p>
          Stripe Payments Europe, Ltd. (Ireland) processes subscription billing and the self-service portal. Contact
          emails sent to <code>{contact.primaryEmail}</code> are forwarded via Porkbun LLC to the operator&rsquo;s
          Google Mail inbox (Google Ireland Limited / Gmail; potential onward transfer to Google LLC, USA, under the
          EU-US Data Privacy Framework); this applies solely to operator correspondence (contracts, billing, privacy)
          and never to workspace or invoice processing. Legal bases are Art. 6(1)(b), (c), and (f) GDPR.
        </p>
      </section>
      <section>
        <h2>5. Consent Ledger (Terms/DPA) &amp; Enterprise Licence Inquiries</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Contract &amp; DPA acceptance proof:</strong> When creating a workspace or initiating checkout, we
            record the accepted Terms and DPA versions, B2B status confirmation (§ 14 BGB), timestamp, and a
            server-keyed HMAC-SHA-256 hash of the client IP address (no plaintext IP stored). Purpose: proof of
            contract and electronic Art. 28 GDPR DPA conclusion (Art. 6(1)(b), (c), and (f) GDPR). Retention: contract
            or workspace duration plus 3 years (§ 195 BGB limitation period); erased immediately upon self-service
            workspace deletion (encrypted off-host backups expire within 30 days).
          </li>
          <li>
            <strong>Enterprise licence inquiries (<code>/billing#enterprise</code>):</strong> Submitting the licence
            inquiry form stores company name, optional VAT ID, business email, use case, locale, and a server-keyed
            HMAC-SHA-256 IP hash to process your request and prevent abuse (Art. 6(1)(b) and (f) GDPR). Records are
            automatically purged after 180 days unless a contract is concluded.
          </li>
        </ul>
      </section>
      <section>
        <h2>6. Your GDPR Rights</h2>
        <p>
          You have the right to access, rectify, erase, restrict, port, or object to processing of your personal data,
          and to lodge a complaint with a supervisory authority (
          <a href="https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng">GDPR Articles 15–21 and 77</a>). Where a business
          customer processes an invoice as controller, contact that company directly.
        </p>
      </section>
    </Guide>
  );
}
