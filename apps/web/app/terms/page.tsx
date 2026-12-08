import type { Metadata } from 'next';
import { headers } from 'next/headers';
import {
  DPA_VERSION,
  FAIR_USE,
  LEGAL_EFFECTIVE,
  MCP_TOOL_COUNTS,
  TERMS_VERSION,
} from '@openpo/einvoice';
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
        title={
          LEGAL_EFFECTIVE
            ? 'Allgemeine Geschäftsbedingungen für OpenPO und OpenBeleg (nur B2B)'
            : 'Allgemeine Geschäftsbedingungen für OpenPO und OpenBeleg (nur B2B · Entwurf v1.0)'
        }
        intro={`Version ${TERMS_VERSION} · Stand: 08.12.2026 · Ausschließlich für Unternehmer (§ 14 BGB).`}
        locale="de"
        brand={brand}
        langSwitchHref="/terms?lang=en"
        langSwitchLabel="English"
      >
        {!LEGAL_EFFECTIVE && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
            <strong>Entwurf v1.0 (Stand 08.12.2026):</strong> tritt erst mit Freigabe durch den Betreiber in Kraft.
            Bezahlte Tarife sind bis dahin nicht buchbar (<code>OPENPO_CHECKOUT_ENABLED=false</code>).
          </div>
        )}

        <section>
          <h2>§ 1 Anbieter, Geltungsbereich, nur Unternehmer</h2>
          <p>
            (1) Anbieter ist Dr. Alexander Monas — Unpolished Consulting (OpenPO), Alte Benninghofer Str. 1A, 44263
            Dortmund, USt-ID DE315582692 („Anbieter“; siehe <a href="/impressum">Impressum</a>). Die Bedingungen
            gelten für alle Leistungen unter <code>openpo.dev</code> und <code>openbeleg.de</code>, einschließlich der
            zugehörigen Programmierschnittstellen (API) und MCP-Endpunkte (zusammen die „Dienste“).
          </p>
          <p>
            (2) Die Dienste richten sich ausschließlich an Unternehmer im Sinne von § 14 BGB, juristische Personen des
            öffentlichen Rechts und öffentlich-rechtliche Sondervermögen („Kunde“). Verbraucher (§ 13 BGB) dürfen keine
            Verträge schließen. Mit der Bestellung bestätigt der Kunde, als Unternehmer zu handeln.
          </p>
          <p>
            (3) Abweichende Bedingungen des Kunden gelten nicht, auch wenn der Anbieter ihnen nicht ausdrücklich
            widerspricht.
          </p>
          <p>
            (4) Die Lizenzen des Quellcodes (<strong>GNU AGPLv3</strong> für Kern, API und Web-Anwendung;{' '}
            <strong>MIT</strong> für <code>@openpo/sdk</code> und <code>@openpo/mcp</code>) bleiben von diesen AGB
            unberührt. Diese AGB regeln nur die vom Anbieter <strong>gehosteten</strong> Dienste und die kommerzielle
            Lizenz nach § 8.
          </p>
        </section>

        <section>
          <h2>§ 2 Leistungen</h2>
          <p>
            (1) <strong>Kostenlose Dienste ohne Konto.</strong> Die Browser-, API- und MCP-Prüfung von E-Rechnungen (
            {MCP_TOOL_COUNTS.public} öffentliche Tools ohne Schlüssel), der XRechnung-/ZUGFeRD-Generator, die
            Prüfnachweis-Verifikation und der zustandslose 3-Wege-Abgleich verarbeiten Dateien nur flüchtig im
            Arbeitsspeicher und speichern sie nicht.
          </p>
          <p>
            (2) <strong>Gehosteter Workspace.</strong> Darin gibt es Bestellungen (POs), Budgets, Wareneingänge,
            Lieferantenstammdaten mit verschlüsseltem IBAN-Tresor, 3-Wege-Abgleich, Freigaben, Agenten-Schlüssel (
            {MCP_TOOL_COUNTS.workspace} Workspace-MCP-Tools) und Ausgabenrichtlinien, Audit-Journal und Exporte (u. a.
            DATEV EXTF v700). Der Workspace ist im Tarif Community kostenlos und in den bezahlten Tarifen erweitert.
          </p>
          <p>
            (3) Welche Leistungen und Grenzen ein Tarif hat, steht in der Tarifübersicht unter{' '}
            <a href="/billing?lang=de">/billing</a> in der Fassung, die bei Vertragsschluss gilt.
          </p>
          <p>
            (4) <strong>Was die Prüfungen sind (§ 5a UWG).</strong> Die Dienste führen deterministische technische
            Prüfungen durch (EN-16931-Rechenregeln, Pflichtfelder, Strukturprüfung, Abgleich mit hinterlegten Daten).
            Ein Prüfergebnis oder Ed25519-Prüfnachweis belegt nur, welche technischen Prüfungen zum Prüfzeitpunkt
            bestanden wurden. Er ist kein amtliches Siegel, keine Akkreditierung (insb. nicht DAkkS/KoSIT), keine
            qualifizierte elektronische Signatur nach eIDAS und keine Steuer- oder Rechtsberatung. Ob eine Rechnung
            steuerlich korrekt ist, ob gezahlt wird und wie sie GoBD-konform archiviert wird, verantwortet der Kunde.
          </p>
          <p>
            (5) <strong>Kein Support-Anspruch, kein SLA.</strong> Die Dienste sind Self-Service-Dienste mit öffentlicher
            Dokumentation. Einen Anspruch auf individuelle Unterstützung, Reaktionszeiten oder eine bestimmte
            Verfügbarkeit gibt es in keinem Tarif, auch nicht in Enterprise. Gesetzliche Pflichten des Anbieters bleiben
            unberührt, ebenso Anfragen zu Vertrag, Rechnung und Datenschutz über die im{' '}
            <a href="/impressum">Impressum</a> genannten Kontaktwege (
            <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>).
          </p>
          <p>
            (6) Der Anbieter darf die Dienste weiterentwickeln. Wesentliche Funktionen eines bezahlten Tarifs fallen
            während der laufenden Abrechnungsperiode nicht ersatzlos weg. Wartungen sind ohne Vorankündigung zulässig,
            sofern sie kurz sind.
          </p>
        </section>

        <section>
          <h2>§ 3 Vertragsschluss</h2>
          <p>(1) <strong>Kostenlose Dienste ohne Konto:</strong> Ein Nutzungsvertrag kommt mit der Nutzung zustande.</p>
          <p>
            (2) <strong>Community-Workspace:</strong> Der Vertrag kommt mit dem Anlegen des Workspace zustande. Dabei
            bestätigt der Kunde die Unternehmereigenschaft und akzeptiert diese AGB ({TERMS_VERSION}) und die AVV (
            {DPA_VERSION}).
          </p>
          <p>(3) <strong>Bezahlte Tarife:</strong></p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>Die Tarifübersicht ist eine unverbindliche Aufforderung, ein Angebot abzugeben.</li>
            <li>
              Der Kunde wählt Tarif und Abrechnungsintervall und bestätigt Unternehmereigenschaft, AGB und AVV
              (Pflicht-Checkbox).
            </li>
            <li>
              Er wird zum Zahlungsdienstleister Stripe weitergeleitet. Mit dem Klick auf die Zahlungsschaltfläche gibt
              er ein verbindliches Angebot ab.
            </li>
            <li>
              Der Anbieter nimmt das Angebot durch die Bestätigungsseite oder die Freischaltung des Tarifs an, je
              nachdem, was zuerst geschieht.
            </li>
            <li>
              Bei Zahlungsarten, die erst später bestätigt werden (z. B. SEPA-Lastschrift), wird der Tarif erst
              freigeschaltet, wenn die Zahlung bestätigt ist.
            </li>
          </ul>
          <p>
            (4) Der Anbieter speichert den Vertragstext nicht kundenbezogen. Diese AGB bleiben in jeder Version unter{' '}
            <code>/terms</code> abrufbar. Welche Version akzeptiert wurde, wird mit Zeitpunkt protokolliert.
          </p>
          <p>
            (5) Vertragssprache ist Deutsch. Die englische Fassung dient nur der Information. Bei Abweichungen gilt
            die deutsche Fassung.
          </p>
        </section>

        <section>
          <h2>§ 4 Preise, Zahlung, Rechnungen</h2>
          <p>
            (1) Es gelten die Preise, die bei Vertragsschluss im Checkout angezeigt werden. Alle Preise sind Nettopreise
            zzgl. gesetzlicher Umsatzsteuer. Kunden mit gültiger USt-ID aus einem anderen EU-Staat werden im
            Reverse-Charge-Verfahren abgerechnet, soweit die Voraussetzungen vorliegen.
          </p>
          <p>
            (2) Gezahlt wird im Voraus für das jeweilige Intervall (monatlich oder jährlich), über die bei Stripe
            angebotenen Zahlungsarten. Rechnungen werden elektronisch ausgestellt und stehen im Stripe-Kundenportal
            bereit.
          </p>
          <p>(3) <strong>Zahlungsverzug:</strong></p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>Schlägt eine Zahlung fehl, versucht Stripe den Einzug automatisch erneut. Der Workspace bleibt währenddessen nutzbar.</li>
            <li>Bleibt die Zahlung nach Abschluss der Wiederholungsversuche aus, darf der Anbieter das Abonnement beenden.</li>
            <li>
              Der Workspace fällt dann auf die Grenzen des Tarifs Community zurück. Bereits gespeicherte Daten bleiben
              erhalten und lesbar. Neue Bestellungen sind nur noch im Rahmen der Community-Grenzen möglich.
            </li>
            <li>Der Anspruch auf die offene Vergütung bleibt bestehen.</li>
          </ul>
        </section>

        <section>
          <h2>§ 5 Laufzeit, Kündigung, Tarifwechsel</h2>
          <p>(1) Bezahlte Tarife laufen für das gewählte Intervall und verlängern sich automatisch um dasselbe Intervall, wenn sie nicht gekündigt werden.</p>
          <p>
            (2) Der Kunde kann jederzeit zum Ende des laufenden Intervalls kündigen, ohne Begründung und ohne Frist,
            selbst im Stripe-Kundenportal (<a href="/billing?lang=de">/billing</a>). Bereits gezahlte Beträge werden
            nicht anteilig erstattet, außer das Gesetz schreibt es vor.
          </p>
          <p>(3) Der Anbieter kann bezahlte Tarife mit einer Frist von 30 Tagen zum Ende eines Intervalls ordentlich kündigen.</p>
          <p>
            (4) Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt. Ein wichtiger Grund für
            den Anbieter liegt insbesondere vor bei erheblichem Verstoß gegen § 6 Abs. 4 oder bei rechtswidriger Nutzung.
          </p>
          <p>
            (5) Ein Wechsel zwischen Growth und Scale ist selbst im Kundenportal möglich, sofern dort freigeschaltet,
            und wird anteilig verrechnet. Den Tarif Enterprise kann man nicht durch einen selbständigen Wechsel im
            Kundenportal buchen.
          </p>
          <p>
            (6) Kostenlose Dienste und Community-Workspaces können beide Seiten jederzeit beenden. Der Anbieter darf
            kostenlose Dienste mit angemessener Vorankündigung auf der Website einschränken oder einstellen.
          </p>
        </section>

        <section>
          <h2>§ 6 Faire Nutzung, Grenzen, Pflichten des Kunden</h2>
          <p>(1) „Unbegrenzt“ heißt in der Tarifübersicht: Es gibt keine feste Obergrenze für die Zahl von Bestellungen und Budgets. Es gilt Abs. 3.</p>
          <p>(2) Die öffentlichen Endpunkte ohne Konto unterliegen technischen Grenzen, um Missbrauch abzuwehren:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>derzeit {FAIR_USE.publicPer5MinPerIp} Anfragen je 5 Minuten und IP-Adresse für Prüfung, Generator und 3-Wege-Abgleich,</li>
            <li>{FAIR_USE.publicMcpPer5MinPerIp} Anfragen je 5 Minuten für den öffentlichen MCP-Endpunkt,</li>
            <li>{FAIR_USE.publicMaxUploadMb} MB je Datei.</li>
          </ul>
          <p>Der Anbieter darf diese Werte anpassen. Die aktuellen Werte stehen in der Dokumentation.</p>
          <p>
            (3) <strong>Faire Nutzung im Workspace.</strong> Als fair gilt eine Nutzung bis {FAIR_USE.reqPerSecAvg5m}{' '}
            API- bzw. MCP-Anfragen pro Sekunde im Mittel über 5 Minuten und bis 5 Millionen Anfragen pro Kalendermonat
            je Workspace. Wird das deutlich und anhaltend überschritten, darf der Anbieter die Anfragen des Workspace
            technisch drosseln, soweit das für den stabilen Betrieb nötig ist. Der Kunde wird darüber im Dashboard oder
            per E-Mail informiert. Weitere Folgen hat eine Überschreitung nicht.
          </p>
          <p>(4) Der Kunde darf die Dienste nicht nutzen, um:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>Sicherheitsmechanismen zu umgehen,</li>
            <li>Ratelimits durch Verteilung auf viele Adressen oder Konten zu unterlaufen,</li>
            <li>rechtswidrige Inhalte zu verarbeiten,</li>
            <li>
              die Dienste ohne kommerzielle Lizenz (§ 8) als gehosteten Weiterverkauf an Dritte anzubieten. Die AGPLv3
              bleibt für selbst betriebene Kopien unberührt.
            </li>
          </ul>
          <p>
            (5) Für API-Schlüssel, Agenten-Schlüssel und Backup-Admin-Schlüssel ist der Kunde selbst verantwortlich. Der
            Anbieter speichert nur Hash-Werte und kann verlorene Schlüssel nicht wiederherstellen. Handlungen mit einem
            gültigen Schlüssel gelten als Handlungen des Kunden.
          </p>
          <p>
            (6) Der Kunde stellt sicher, dass er die hochgeladenen Daten verarbeiten darf. Die gesetzlich geforderte
            Archivierung (insbesondere GoBD) führt er selbst. Hochgeladene Originalbelege liegen im gehosteten Workspace
            derzeit ohne WORM-Sperrfrist.
          </p>
        </section>

        <section>
          <h2>§ 7 Daten, Export, Löschung</h2>
          <p>
            (1) Die Daten im Workspace gehören dem Kunden. Soweit personenbezogene Daten verarbeitet werden, handelt der
            Anbieter als Auftragsverarbeiter nach der <a href="/dpa?lang=de">AVV (/dpa)</a>. Die AVV ist Bestandteil
            dieses Vertrags.
          </p>
          <p>
            (2) Der Kunde kann seine Daten jederzeit selbst exportieren, über die API und MCP-Lesezugriffe sowie die
            Exporte im Dashboard (u. a. DATEV EXTF v700).
          </p>
          <p>
            (3) Endet ein bezahlter Tarif, bleibt der Workspace als Community-Workspace mit allen Daten bestehen. Der
            Kunde kann weiter exportieren.
          </p>
          <p>
            (4) Der Kunde kann seinen Workspace nach Beendigung eines laufenden bezahlten Abonnements jederzeit selbst
            im Dashboard (mit Owner-Schlüssel und Namensbestätigung) endgültig löschen. Produktivdaten werden dabei
            sofort gelöscht. Verschlüsselte Sicherungskopien laufen spätestens nach 30 Tagen automatisch aus.
          </p>
        </section>

        <section>
          <h2>§ 8 Enterprise: kommerzielle Lizenz</h2>
          <p>
            (1) Der Tarif Enterprise enthält, solange das Abonnement läuft, eine nicht ausschließliche, nicht
            übertragbare kommerzielle Lizenz. Der Kunde und die mit ihm verbundenen Unternehmen (§ 15 AktG) dürfen
            damit:
          </p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>
              den OpenPO-Kern und die Module im Verzeichnis <code>ee/</code> abweichend von der GNU AGPLv3 nutzen,
              verändern und in eigene Produkte einbetten, auch wenn die Produkte als Dienst angeboten oder vertrieben
              werden, ohne den eigenen Quellcode offenlegen zu müssen;
            </li>
            <li>die <code>ee/</code>-Module mit dem bereitgestellten Lizenzschlüssel betreiben.</li>
          </ul>
          <p>
            (2) Die Lizenz endet mit dem Abonnement. Danach gelten für weiter genutzten Code wieder die
            Open-Source-Lizenzen (AGPLv3/MIT). Die <code>ee/</code>-Module dürfen dann nicht mehr betrieben werden.
          </p>
          <p>
            (3) Enterprise enthält <strong>keine</strong> Entwicklungs-, Integrations-, Beratungs- oder Supportleistungen
            und <strong>kein</strong> SLA (§ 2 Abs. 5). Individuelle Vereinbarungen gibt es nur in einem gesonderten,
            schriftlich unterzeichneten Vertrag.
          </p>
          <p>
            (4) Der Kunde muss den Lizenzschlüssel geheim halten. Der Anbieter darf missbräuchlich verbreitete Schlüssel
            sperren und durch neue ersetzen.
          </p>
        </section>

        <section>
          <h2>§ 9 Gewährleistung</h2>
          <p>(1) Bei bezahlten Tarifen gelten die gesetzlichen Mängelrechte des Mietrechts mit diesen Abweichungen:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>Die verschuldensunabhängige Haftung für Mängel, die schon bei Vertragsschluss vorhanden waren (§ 536a Abs. 1 Alt. 1 BGB), ist ausgeschlossen.</li>
            <li>Mängel zeigt der Kunde über die im Impressum genannte Kontaktadresse an.</li>
          </ul>
          <p>(2) Für kostenlose Dienste gilt: Der Anbieter haftet für Mängel nur, wenn er sie arglistig verschwiegen hat.</p>
          <p>
            (3) Normen und Prüfregeln (z. B. XRechnung, KoSIT-Schematron) ändern sich. Wer ein Prüfergebnis bewertet,
            legt die Regelversion zugrunde, die im Prüfbericht ausgewiesen ist.
          </p>
        </section>

        <section>
          <h2>§ 10 Haftung</h2>
          <p>(1) Der Anbieter haftet unbeschränkt:</p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>bei Vorsatz und grober Fahrlässigkeit,</li>
            <li>bei Verletzung von Leben, Körper oder Gesundheit,</li>
            <li>nach dem Produkthaftungsgesetz,</li>
            <li>im Umfang einer übernommenen Garantie.</li>
          </ul>
          <p>
            (2) Bei leichter Fahrlässigkeit haftet der Anbieter nur, wenn er eine wesentliche Vertragspflicht verletzt.
            Eine wesentliche Vertragspflicht ist eine Pflicht, deren Erfüllung die ordnungsgemäße Durchführung des
            Vertrags erst ermöglicht und auf deren Einhaltung der Kunde regelmäßig vertrauen darf. Die Haftung ist dann
            begrenzt auf den vertragstypischen, vorhersehbaren Schaden, höchstens auf die Vergütung, die der Kunde in
            den 12 Monaten vor dem Schadensereignis gezahlt hat. Bei kostenlosen Diensten ist sie auf 500 € je
            Schadensfall begrenzt.
          </p>
          <p>
            (3) Die Dienste unterstützen die Prüfung von Rechnungen technisch. Der Kunde entscheidet selbst, ob er eine
            Rechnung freigibt und zahlt. Schäden durch Zahlungen, die der Kunde trotz eines angezeigten Prüfhinweises
            freigibt oder ohne Prüfung ausführt, bleiben nach Abs. 1 und 2 zu beurteilen. Eine darüber hinausgehende
            Pflicht des Anbieters, jeden Betrugsversuch zu erkennen, besteht nicht.
          </p>
          <p>(4) Die Haftungsbegrenzungen gelten auch für Erfüllungsgehilfen und gesetzliche Vertreter des Anbieters.</p>
        </section>

        <section>
          <h2>§ 11 Vertraulichkeit, Referenzen</h2>
          <p>
            Beide Seiten behandeln nicht öffentliche Informationen der anderen Seite vertraulich. Der Anbieter nennt
            Kunden nur mit deren ausdrücklicher Zustimmung als Referenz.
          </p>
        </section>

        <section>
          <h2>§ 12 Änderung dieser AGB und der Preise</h2>
          <p>
            (1) Der Anbieter kann diese AGB und die Preise bezahlter Tarife für die Zukunft ändern. Die Änderung wird
            mindestens 6 Wochen vor Inkrafttreten per E-Mail an die bei Stripe hinterlegte Adresse und im Dashboard
            mitgeteilt.
          </p>
          <p>
            (2) Der Kunde kann bis zum Inkrafttreten zum Zeitpunkt des Inkrafttretens kündigen, auch im Kundenportal.
            Darauf weist die Mitteilung hin.
          </p>
          <p>
            (3) Eine Preisänderung wirkt erst ab dem nächsten Abrechnungsintervall nach dem Inkrafttreten. Bei
            Jahrestarifen gilt der vereinbarte Preis bis zum Ende des laufenden Jahres.
          </p>
          <p>(4) Änderungen, die den Kunden nur begünstigen oder gesetzlich zwingend sind, gelten ohne Frist.</p>
        </section>

        <section>
          <h2>§ 13 Schlussbestimmungen</h2>
          <p>(1) Es gilt das Recht der Bundesrepublik Deutschland unter Ausschluss des UN-Kaufrechts (CISG).</p>
          <p>
            (2) Gerichtsstand ist Dortmund, soweit der Kunde Kaufmann, juristische Person des öffentlichen Rechts oder
            öffentlich-rechtliches Sondervermögen ist.
          </p>
          <p>(3) Ist eine Bestimmung unwirksam, bleiben die übrigen wirksam. Es gilt dann die gesetzliche Regelung.</p>
        </section>
      </Guide>
    );
  }

  return (
    <Guide
      title={
        LEGAL_EFFECTIVE
          ? 'Terms of Service for OpenPO and OpenBeleg (B2B only)'
          : 'Terms of Service for OpenPO and OpenBeleg (B2B only · Draft v1.0)'
      }
      intro={`Version ${TERMS_VERSION} · As of 2026-12-08 · Convenience translation. The German version prevails (§ 3(5)).`}
      locale="en"
      brand={brand}
      langSwitchHref="/terms?lang=de"
      langSwitchLabel="Deutsch"
    >
      {!LEGAL_EFFECTIVE && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Draft v1.0 (as of 2026-12-08):</strong> takes effect only upon operator release. Paid plans cannot
          be purchased until then (<code>OPENPO_CHECKOUT_ENABLED=false</code>).
        </div>
      )}

      <section>
        <h2>§ 1 Provider, scope, business customers only</h2>
        <p>
          (1) Provider: Dr. Alexander Monas — Unpolished Consulting (OpenPO), Alte Benninghofer Str. 1A, 44263
          Dortmund, Germany, VAT ID DE315582692 (&ldquo;Provider&rdquo;; see <a href="/impressum">legal notice</a>).
          These terms govern all services at <code>openpo.dev</code> and <code>openbeleg.de</code>, including their
          APIs and MCP endpoints (the &ldquo;Services&rdquo;).
        </p>
        <p>
          (2) The Services are offered exclusively to businesses within the meaning of § 14 German Civil Code (BGB),
          public-law entities and public-law special funds (&ldquo;Customer&rdquo;). Consumers may not enter into
          contracts. By ordering, the Customer confirms it acts as a business.
        </p>
        <p>(3) Customer terms do not apply, even if not expressly rejected.</p>
        <p>
          (4) Source-code licences (<strong>GNU AGPLv3</strong> for core, API and web app; <strong>MIT</strong> for{' '}
          <code>@openpo/sdk</code> and <code>@openpo/mcp</code>) are unaffected. These terms govern only the{' '}
          <strong>hosted</strong> Services and the commercial licence under § 8.
        </p>
      </section>

      <section>
        <h2>§ 2 Services</h2>
        <p>
          (1) <strong>Free services without an account:</strong> browser, API and MCP e-invoice inspection (
          {MCP_TOOL_COUNTS.public} keyless tools), XRechnung/ZUGFeRD generator, receipt verification and stateless
          three-way check. Files are processed in memory only and are not stored.
        </p>
        <p>
          (2) <strong>Hosted workspace:</strong> purchase orders, budgets, goods receipts, supplier records with
          encrypted IBAN vault, three-way matching, approvals, agent keys ({MCP_TOOL_COUNTS.workspace} workspace MCP
          tools) and spend policies, audit journal and exports (including DATEV EXTF v700). Free on the Community plan,
          extended on paid plans.
        </p>
        <p>
          (3) Plan features and limits follow the plan overview at <a href="/billing?lang=en">/billing</a> as in force
          when the contract is concluded.
        </p>
        <p>
          (4) <strong>Scope of checks (§ 5a UWG):</strong> The Services perform deterministic technical checks (EN 16931
          calculation rules, mandatory fields, structure, matching against stored records). A check result or Ed25519
          receipt documents only which technical checks passed at the time of checking. It is not an official seal,
          accreditation (DAkkS/KoSIT), eIDAS qualified electronic signature, or tax or legal advice. The Customer
          remains responsible for tax correctness, payment decisions and GoBD-compliant archiving.
        </p>
        <p>
          (5) <strong>No support entitlement, no SLA:</strong> The Services are self-service with public documentation.
          No plan, Enterprise included, entitles the Customer to individual assistance, response times or a specific
          availability. This does not affect statutory obligations or enquiries about contracts, invoices or data
          protection through the contact channels in the <a href="/impressum">legal notice</a> (
          <a href={`mailto:${contact.primaryEmail}`}>{contact.primaryEmail}</a>).
        </p>
        <p>
          (6) The Provider may evolve the Services. Material features of a paid plan will not be removed without
          replacement during a current billing period. Brief maintenance may occur without notice.
        </p>
      </section>

      <section>
        <h2>§ 3 Conclusion of contract</h2>
        <p>(1) <strong>Free services without an account:</strong> by use.</p>
        <p>
          (2) <strong>Community workspace:</strong> on creating the workspace, after confirming business status and
          accepting these terms ({TERMS_VERSION}) and the DPA ({DPA_VERSION}).
        </p>
        <p>(3) <strong>Paid plans:</strong></p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>The plan overview is an invitation to make an offer.</li>
          <li>
            The Customer selects plan and interval, confirms business status, these terms and the DPA (required
            checkbox), and is forwarded to Stripe.
          </li>
          <li>Clicking the payment button is a binding offer.</li>
          <li>The Provider accepts by showing the confirmation page or by activating the plan, whichever comes first.</li>
          <li>
            For delayed-confirmation payment methods (e.g. SEPA Direct Debit), the plan activates once payment is
            confirmed.
          </li>
        </ul>
        <p>
          (4) The contract text is not stored per customer. Every version of these terms remains available at{' '}
          <code>/terms</code>. The accepted version is logged with a timestamp.
        </p>
        <p>(5) The contract language is German.</p>
      </section>

      <section>
        <h2>§ 4 Prices, payment, invoices</h2>
        <p>
          (1) Prices shown at checkout apply. All prices are net, plus statutory VAT. Reverse charge applies to
          customers with a valid VAT ID from another EU member state where the conditions are met.
        </p>
        <p>
          (2) Payment is in advance per interval (monthly or yearly) via the payment methods offered by Stripe.
          Invoices are issued electronically and are available in the Stripe customer portal.
        </p>
        <p>(3) <strong>Late payment:</strong></p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>If a payment fails, Stripe retries automatically and the workspace remains usable.</li>
          <li>
            If payment is still outstanding after the retries, the Provider may end the subscription. The workspace
            then falls back to Community limits. Stored data remains intact and readable. New purchase orders are
            possible only within Community limits.
          </li>
          <li>The claim to the outstanding fee remains.</li>
        </ul>
      </section>

      <section>
        <h2>§ 5 Term, cancellation, plan changes</h2>
        <p>(1) Paid plans run for the selected interval and renew automatically for the same interval unless cancelled.</p>
        <p>
          (2) The Customer may cancel at any time, effective at the end of the current interval, without giving
          reasons, self-service in the Stripe customer portal (<a href="/billing?lang=en">/billing</a>). No pro-rata
          refunds unless required by law.
        </p>
        <p>(3) The Provider may cancel paid plans with 30 days&rsquo; notice to the end of an interval.</p>
        <p>(4) Termination for cause remains unaffected. Cause for the Provider includes in particular material breach of § 6(4) or unlawful use.</p>
        <p>(5) Switching between Growth and Scale (where enabled in the portal) is prorated. Enterprise cannot be booked via a portal plan switch.</p>
        <p>(6) Either party may end free services and Community workspaces at any time. The Provider may restrict or discontinue free services with reasonable notice on the website.</p>
      </section>

      <section>
        <h2>§ 6 Fair use, limits, customer duties</h2>
        <p>(1) &ldquo;Unlimited&rdquo; in the plan overview means no fixed cap on the number of purchase orders and budgets, subject to (3).</p>
        <p>(2) Public endpoints without an account have technical abuse limits:</p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>currently {FAIR_USE.publicPer5MinPerIp} requests per 5 minutes per IP address for inspection, generator and three-way check,</li>
          <li>{FAIR_USE.publicMcpPer5MinPerIp} requests per 5 minutes for the public MCP endpoint,</li>
          <li>{FAIR_USE.publicMaxUploadMb} MB per file.</li>
        </ul>
        <p>Current values are in the documentation and may change.</p>
        <p>
          (3) <strong>Fair use in a workspace</strong> means up to {FAIR_USE.reqPerSecAvg5m} API/MCP requests per
          second averaged over 5 minutes and up to 5 million requests per calendar month per workspace. If this is
          significantly and persistently exceeded, the Provider may technically throttle that workspace&rsquo;s
          requests as far as needed for stable operation. The Customer is informed in the dashboard or by e-mail.
          Exceeding fair use has no further consequences.
        </p>
        <p>(4) The Customer must not:</p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>circumvent security mechanisms,</li>
          <li>evade rate limits by spreading load across addresses or accounts,</li>
          <li>process unlawful content,</li>
          <li>resell the hosted Services to third parties without a commercial licence (§ 8). The AGPLv3 continues to govern self-hosted copies.</li>
        </ul>
        <p>
          (5) The Customer is responsible for its API, agent and backup admin keys. Only hashes are stored and lost
          keys cannot be recovered. Actions taken with a valid key are attributed to the Customer.
        </p>
        <p>
          (6) The Customer warrants it may process the data it uploads and performs statutory archiving (in particular
          GoBD) itself. Uploaded original documents in hosted workspaces are currently stored without a WORM retention
          lock.
        </p>
      </section>

      <section>
        <h2>§ 7 Data, export, deletion</h2>
        <p>
          (1) Workspace data belongs to the Customer. For personal data, the Provider acts as processor under the{' '}
          <a href="/dpa?lang=en">DPA (/dpa)</a>, which forms part of this contract.
        </p>
        <p>(2) The Customer can export its data at any time, self-service, via API and MCP read access and dashboard exports (including DATEV EXTF v700).</p>
        <p>(3) When a paid plan ends, the workspace continues as a Community workspace with all data, and export remains available.</p>
        <p>
          (4) Once no paid subscription is active, the Customer can permanently delete its workspace at any time
          self-service in the dashboard (using an owner key and workspace-name confirmation). Production data is
          deleted immediately. Encrypted backups expire automatically within 30 days.
        </p>
      </section>

      <section>
        <h2>§ 8 Enterprise: commercial licence</h2>
        <p>
          (1) For the term of the subscription, Enterprise includes a non-exclusive, non-transferable commercial
          licence. It allows the Customer and its affiliates (§ 15 German Stock Corporation Act) to:
        </p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>
            use, modify and embed the OpenPO core and the modules in <code>ee/</code> in their own products, including
            products offered as a service or distributed, outside the terms of the GNU AGPLv3 and without having to
            disclose their own source code;
          </li>
          <li>operate the <code>ee/</code> modules with the licence key provided.</li>
        </ul>
        <p>(2) The licence ends with the subscription. Code still in use is then again subject to the open-source licences (AGPLv3/MIT), and <code>ee/</code> modules may no longer be operated.</p>
        <p>(3) Enterprise includes <strong>no</strong> development, integration, consulting or support services and <strong>no</strong> SLA (§ 2(5)). Individual arrangements require a separate, signed written agreement.</p>
        <p>(4) The licence key must be kept confidential. The Provider may revoke and replace keys that have been distributed improperly.</p>
      </section>

      <section>
        <h2>§ 9 Warranty</h2>
        <p>(1) For paid plans, statutory warranty rights under German tenancy law apply, with these changes:</p>
        <ul className="list-disc space-y-1.5 pl-6">
          <li>Strict liability for defects that existed when the contract was concluded (§ 536a(1) alt. 1 BGB) is excluded.</li>
          <li>Defects are notified through the contact address in the legal notice.</li>
        </ul>
        <p>(2) For free services, the Provider is liable for defects only if it fraudulently concealed them.</p>
        <p>(3) Standards and rule sets (e.g. XRechnung, KoSIT Schematron) change. Check results are to be assessed against the rule version stated in the report.</p>
      </section>

      <section>
        <h2>§ 10 Liability</h2>
        <p>(1) Unlimited liability: for intent and gross negligence; for injury to life, body or health; under the Product Liability Act; and within the scope of any guarantee given.</p>
        <p>
          (2) For slight negligence, the Provider is liable only for breach of a material contractual obligation
          (cardinal duty). Liability is then limited to typical, foreseeable damage, capped at the fees paid by the
          Customer in the 12 months before the damaging event. For free services the cap is €500 per incident.
        </p>
        <p>
          (3) The Services technically support invoice checking. Approval and payment decisions remain with the
          Customer. Damage from payments the Customer releases despite a displayed warning, or without checking, is
          assessed under (1) and (2). There is no further duty on the Provider to detect every fraud attempt.
        </p>
        <p>(4) These limitations also apply to the Provider&rsquo;s agents and legal representatives.</p>
      </section>

      <section>
        <h2>§ 11 Confidentiality, references</h2>
        <p>Each party keeps the other&rsquo;s non-public information confidential. Customers are named as references only with their express consent.</p>
      </section>

      <section>
        <h2>§ 12 Changes to these terms and prices</h2>
        <p>(1) The Provider may change these terms and paid-plan prices for the future. Changes are notified by e-mail to the address on file at Stripe and in the dashboard at least 6 weeks before they take effect.</p>
        <p>(2) The Customer may cancel, effective on that date, until the change takes effect, including via the portal. The notice will say so.</p>
        <p>(3) Price changes apply from the next billing interval after they take effect. Yearly plans keep their agreed price until the end of the current year.</p>
        <p>(4) Changes that only benefit the Customer or are required by law apply without notice.</p>
      </section>

      <section>
        <h2>§ 13 Final provisions</h2>
        <p>(1) German law applies, excluding the UN Convention on Contracts for the International Sale of Goods (CISG).</p>
        <p>(2) Place of jurisdiction is Dortmund where the Customer is a merchant, a public-law entity or a public-law special fund.</p>
        <p>(3) If any provision is invalid, the remainder stays valid and the statutory rule applies.</p>
      </section>
    </Guide>
  );
}
