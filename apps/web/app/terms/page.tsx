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
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'terms');
}

export default async function TermsPage({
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
        title="Allgemeine Geschäftsbedingungen (B2B · Entwurf)"
        intro="Vorbereitete B2B-Nutzungsbedingungen (§ 14 BGB) für OpenBeleg (openbeleg.de) und die verwalteten OpenPO-Tarife (openpo.dev) — Release-Candidate-Entwurf zur finalen Betreiberfreigabe."
        locale="de"
        brand={brand}
        langSwitchHref="/terms?lang=en"
        langSwitchLabel="English"
      >
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Status (Stand 06.12.2026 · Entwurf vor Freigabe):</strong> Bezahlte Neuabonnements bleiben bis zur
          ausdrücklichen Betreiberfreigabe pausiert (<code>OPENPO_CHECKOUT_ENABLED=false</code>). Diese Vorlage dient
          der abschließenden rechtlichen Durchsicht und ändert keine bestehenden Vereinbarungen.
        </div>

        <section>
          <h2>1. Geltungsbereich &amp; Vertragspartner (nur Unternehmer § 14 BGB)</h2>
          <p>
            Diese Bedingungen gelten ausschließlich gegenüber Unternehmern im Sinne des § 14 BGB, juristischen Personen
            des öffentlichen Rechts und öffentlich-rechtlichen Sondervermögen (nachfolgend „Kunde“). Vertragspartner
            ist der im <a href="/impressum">Impressum</a> genannte Betreiber (Dr. Alexander Monas, nachfolgend
            „Anbieter“). Abweichende Bedingungen des Kunden finden nur Anwendung, wenn der Anbieter ihnen ausdrücklich
            in Textform zustimmt.
          </p>
        </section>

        <section>
          <h2>2. Leistungsumfang &amp; klare technische Abgrenzung (§ 5a UWG)</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Kostenloser Community- &amp; Prüfstellen-Zugang (0 €):</strong> Zustandslose Browser-Prüfung (
              <a href="/check?lang=de">/check</a>, <a href="/verify?lang=de">/verify</a>), ZUGFeRD-/XRechnung-Generator
              (<a href="/generate?lang=de">/generate</a>), Ed25519-Prüfnachweise, PDF-Prüfberichte sowie der öffentliche
              schlüsselfreie MCP-Server (<code>/v1/mcp/public</code>) werden ohne Vergütung, ohne garantierte
              Verfügbarkeit (SLA) und ohne individuellen E-Mail-Support bereitgestellt.
            </li>
            <li>
              <strong>Verwaltete B2B-Tarife (Growth / Scale / Enterprise):</strong> Gehosteter Arbeitsbereich mit
              3-Wege-Bestellabgleich, verschlüsseltem Lieferanten-IBAN-Tresor, 4-Augen-IBAN-Schutz, DATEV-EXTF-v700-Export
              (SKR03/SKR04), Lieferantenportal und authentifiziertem 14-Tool-MCP-Zugang im jeweils gebuchten Kontingent (
              <a href="/billing?lang=de">/billing</a>).
            </li>
            <li>
              <strong>Kein amtliches Zertifikat &amp; keine Steuer-/Rechtsberatung:</strong> Automatisierte technische
              Prüfungen und Ed25519-Prüfnachweise dokumentieren ausschließlich deterministische Softwareprüfungen nach
              offenen EN-16931-Kriterien. Sie ersetzen weder eine DAkkS-/eIDAS-/KoSIT-Zertifizierung noch eine
              steuerliche oder rechtliche Prüfung. Der Kunde prüft Lieferantenidentität und Bankverbindungen
              eigenverantwortlich, gibt Bankzahlungen in seinem eigenen Zahlungssystem frei und führt sein gesetzliches
              GoBD-Archiv selbständig.
            </li>
          </ul>
        </section>

        <section>
          <h2>3. Mitwirkungspflichten, Schlüssel &amp; Self-Service</h2>
          <p>
            Der Kunde schützt Admin-Keys, gescopte Agent-API-Keys und Lieferantenportal-Links vor unbefugtem Zugriff und
            sichert einen Backup-Admin-Key im eigenen Passwortmanager. Abrechnungs- und Buchhaltungsexporte (insb. DATEV
            EXTF v700 und SEPA-Testdateien) sind vor dem produktiven Einsatz mit Testdaten in der Zielumgebung zu
            prüfen. Verwaltung, Rechnungsabruf und Kündigung laufender Abonnements erfolgen im Self-Service über das
            Stripe-Kundenportal (<a href="/billing?lang=de">/billing</a>).
          </p>
        </section>

        <section>
          <h2>4. Vergütung, Laufzeit &amp; Kündigung</h2>
          <p>
            Es gelten die zum Bestellzeitpunkt im Checkout angezeigten Netto-Tarifpreise zzgl. gesetzlicher Umsatzsteuer
            (Abrechnung und USt-Belegstellung über Stripe). Monatliche und jährliche Abonnements verlängern sich jeweils
            um die gewählte Abrechnungsperiode, sofern der Kunde sie nicht zuvor jederzeit mit Wirkung zum Ende der
            laufenden Periode im Stripe-Kundenportal kündigt. Das Recht zur außerordentlichen Kündigung aus wichtigem
            Grund bleibt unberührt.
          </p>
        </section>

        <section>
          <h2>5. Open-Source-Lizenzen &amp; Nutzungsrechte</h2>
          <p>
            Für den selbst gehosteten Quellcode im öffentlichen Repository (
            <a href="https://github.com/subtract0/openpo">github.com/subtract0/openpo</a>) gelten die dort genannten
            Lizenzen: <strong>GNU AGPLv3</strong> für Kern, API und Web-Oberfläche sowie <strong>MIT</strong> für die
            lokale MCP-Brücke (<code>@openpo/mcp</code>) und das SDK (<code>@openpo/sdk</code>). Kommerzielle
            Nicht-AGPL-Lizenzen und <code>ee/</code>-Module bedürfen einer gesonderten schriftlichen Vereinbarung.
          </p>
        </section>

        <section>
          <h2>6. Haftung</h2>
          <p>
            Für unentgeltlich bereitgestellte Dienste haftet der Anbieter nur bei Vorsatz und grober Fahrlässigkeit
            (§ 521 BGB). Für entgeltliche Dienste haftet der Anbieter unbeschränkt bei Vorsatz, grober Fahrlässigkeit,
            Verletzung von Leben, Körper oder Gesundheit sowie nach dem Produkthaftungsgesetz. Bei leicht fahrlässiger
            Verletzung wesentlicher Vertragspflichten (Kardinalpflichten) ist die Haftung auf den vertragstypischen,
            vorhersehbaren Schaden — höchstens jedoch die vom Kunden in den letzten zwölf Monaten gezahlten
            Nutzungsentgelte — begrenzt. Im Übrigen ist die Haftung bei leichter Fahrlässigkeit ausgeschlossen.
          </p>
        </section>

        <section>
          <h2>7. Datenschutz, AVV &amp; Schlussbestimmungen</h2>
          <p>
            Einzelheiten zur Datenverarbeitung enthält die <a href="/privacy?lang=de">Datenschutzinformation</a>; die
            Auftragsverarbeitung für gehostete Workspaces regelt die{' '}
            <a href="/dpa?lang=de">Standard-AVV nach Art. 28 DSGVO</a>. Es gilt deutsches Recht unter Ausschluss des
            UN-Kaufrechts (CISG). Ist der Kunde Kaufmann, ist ausschließlicher Gerichtsstand der Sitz des Betreibers.
            Rechtliche Anfragen an{' '}
            <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>.
          </p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title="Business Service Terms (B2B · Draft)"
      intro="Release-candidate B2B service terms (§ 14 BGB) for OpenBeleg (openbeleg.de) and hosted OpenPO plans (openpo.dev) prepared for final operator sign-off."
      locale="en"
      brand={brand}
      langSwitchHref="/terms?lang=de"
      langSwitchLabel="Deutsch"
    >
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
        <strong>Status (as of 2026-12-06 · Pre-release draft):</strong> New paid subscriptions remain paused pending
        explicit operator release (<code>OPENPO_CHECKOUT_ENABLED=false</code>). This draft is published for review and
        does not amend existing agreements.
      </div>

      <section>
        <h2>1. Scope &amp; Contracting Party (B2B Only · § 14 BGB)</h2>
        <p>
          These terms apply exclusively to business customers (entrepreneurs within the meaning of § 14 German Civil
          Code / BGB and public-law entities). The contracting operator is identified in the{' '}
          <a href="/impressum">legal notice</a> (Dr. Alexander Monas). Conflicting customer terms apply only if
          expressly accepted in text form.
        </p>
      </section>

      <section>
        <h2>2. Services &amp; Technical Scope Boundaries (§ 5a UWG)</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Free Community &amp; Verification Hub (€0):</strong> Stateless browser tools (
            <a href="/check">/check</a>, <a href="/verify">/verify</a>, <a href="/generate">/generate</a>), Ed25519
            receipts, QR PDF reports, and the keyless public MCP server (<code>/v1/mcp/public</code>) are provided free
            of charge without uptime SLAs or individual email support.
          </li>
          <li>
            <strong>Managed B2B Plans (Growth / Scale / Enterprise):</strong> Hosted workspace with 3-way matching,
            encrypted supplier IBAN vault, 4-eyes IBAN change holds, DATEV EXTF v700 export (SKR03/SKR04), supplier
            portal, and authenticated 14-tool MCP access per plan quotas (<a href="/billing">/billing</a>).
          </li>
          <li>
            <strong>No Official Certification or Tax/Legal Advice:</strong> Automated EN 16931 checks and Ed25519
            receipts document deterministic software checks only — they are not an accredited DAkkS, eIDAS, or KoSIT
            certification. The customer independently verifies supplier identity and bank details, approves bank
            payments in its own banking system, and maintains its primary statutory (GoBD) archive.
          </li>
        </ul>
      </section>

      <section>
        <h2>3. Customer Duties, Keys &amp; Self-Service</h2>
        <p>
          Customers must safeguard admin keys, scoped agent API keys, and supplier portal links, and retain a backup
          admin key in a password manager. Always validate accounting exports (DATEV EXTF v700, CSV) and test SEPA
          files in your target system before production reliance. Subscription management, VAT invoices, and
          cancellation are handled self-serve via the Stripe Customer Portal (<a href="/billing">/billing</a>).
        </p>
      </section>

      <section>
        <h2>4. Fees, Term &amp; Cancellation</h2>
        <p>
          Fees are the net prices displayed at checkout plus applicable VAT (processed and invoiced via Stripe).
          Monthly and annual subscriptions renew automatically unless cancelled anytime prior to period end via the
          Stripe Customer Portal. Statutory termination for cause remains unaffected.
        </p>
      </section>

      <section>
        <h2>5. Open-Source Licenses</h2>
        <p>
          Self-hosted source code at <a href="https://github.com/subtract0/openpo">github.com/subtract0/openpo</a> is
          governed by <strong>GNU AGPLv3</strong> (core, API, web) and <strong>MIT</strong> (<code>@openpo/mcp</code>,{' '}
          <code>@openpo/sdk</code>). Commercial non-AGPL licenses and <code>ee/</code> modules require a separate
          written agreement.
        </p>
      </section>

      <section>
        <h2>6. Liability</h2>
        <p>
          For free services, liability is limited to intent and gross negligence (§ 521 BGB). For paid plans, liability
          is unlimited for intent, gross negligence, injury to life, body, or health, and mandatory product liability.
          For slight negligence of material contractual duties (cardinal obligations), liability is capped at
          foreseeable typical damages, not exceeding fees paid by the customer in the preceding 12 months. Otherwise,
          liability for slight negligence is excluded.
        </p>
      </section>

      <section>
        <h2>7. Privacy, DPA &amp; Governing Law</h2>
        <p>
          See <a href="/privacy?lang=en">privacy and data handling</a> and the{' '}
          <a href="/dpa?lang=en">GDPR Article 28 DPA draft</a>. German law applies excluding the CISG; exclusive place
          of jurisdiction for merchants is the operator&rsquo;s registered business location. Legal enquiries:{' '}
          <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>.
        </p>
      </section>
    </Guide>
  );
}
