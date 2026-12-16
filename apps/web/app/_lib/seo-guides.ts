export type SeoGuideSlug =
  | 'zugferd-pruefen'
  | 'xrechnung-pruefen'
  | 'en16931-fehlercodes'
  | 'kleinunternehmer-erechnung'
  | 'reverse-charge-erechnung'
  | 'innergemeinschaftliche-lieferung-erechnung';

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface SeoGuideSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface ErrorCodeRow {
  code: string;
  title: string;
  cause: string;
  fix: string;
}

export interface SeoGuideDefinition {
  slug: SeoGuideSlug;
  routeKey:
    | 'zugferdPruefen'
    | 'xrechnungPruefen'
    | 'en16931Fehlercodes'
    | 'kleinunternehmerErechnung'
    | 'reverseChargeErechnung'
    | 'intraCommunityErechnung';
  h1: string;
  intro: string;
  primaryCtaHref: string;
  primaryCtaLabel: string;
  secondaryCtaHref: string;
  secondaryCtaLabel: string;
  sections: SeoGuideSection[];
  errorTable?: ErrorCodeRow[];
  cliTitle: string;
  cliCode: string;
  faqs: SeoFaqItem[];
  related: Array<{ href: string; label: string }>;
}

export const EN16931_ERROR_CODE_ROWS: ErrorCodeRow[] = [
  {
    code: 'BR-CO-10',
    title: 'Summe der Positions-Nettobeträge (BT-106)',
    cause:
      'Die Summe aller Zeilen-Nettobeträge (BT-131) weicht von der angegebenen Gesamtsumme BT-106 ab — oft durch Gleitkomma-Rundung oder vergessene Zu-/Abschläge.',
    fix:
      'Alle Einzelpositionen exakt in Cent-Beträgen (Integer) summieren und eventuelle Beleg-Rabatte (BG-20) oder Zuschläge (BG-21) explizit ausweisen.',
  },
  {
    code: 'BR-CO-13',
    title: 'Steuerbasis / Netto-Gesamtbetrag (BT-109)',
    cause:
      'BT-109 entspricht nicht BT-106 minus Belegabschläge (BT-107) plus Belegzuschläge (BT-108) oder stimmt nicht mit der Summe der USt-Aufschlüsselungen (BG-23) überein.',
    fix:
      'Netto-Summen je Steuersatz (19 %, 7 %, 0 %) in BG-23 separat summieren und exakt auf BT-109 abstimmen.',
  },
  {
    code: 'BR-CO-15',
    title: 'Brutto-Gesamtbetrag inkl. USt. (BT-112)',
    cause:
      'BT-112 ist nicht gleich BT-109 + BT-110 (Gesamt-USt.) — typisch, wenn die USt. zeilenweise statt je Steuerkategorie gerundet wurde.',
    fix:
      'USt. je Steuersatz-Block (BG-23) berechnen, kaufmännisch auf 2 Nachkommastellen runden und BT-112 = BT-109 + BT-110 setzen.',
  },
  {
    code: 'BR-CO-16 / BT-115',
    title: 'Offener Zahlbetrag nach Anzahlung (BT-113 -> BT-115)',
    cause:
      'Bereits geleistete Anzahlungen (BT-113) wurden nicht vom Bruttobetrag (BT-112) abgezogen — fehlerhafte Zahlläufe überweisen sonst den vollen Bruttobetrag erneut.',
    fix:
      'Immer BT-115 = BT-112 - BT-113 (+ Rundungsbetrag BT-114) setzen und SEPA-Zahlungen ausschließlich aus BT-115 erzeugen.',
  },
  {
    code: 'BR-08 / BR-10',
    title: 'Fehlende Postanschrift Verkäufer (BG-5) oder Käufer (BG-8)',
    cause:
      'Straße, Postleitzahl, Ort oder ISO-3166-Ländercode (z. B. DE) fehlen in der Verkäufer- oder Käuferadresse.',
    fix:
      'Vollständige Postadresse mit 2-stelligem Ländercode für beide Parteien (BG-5 und BG-8) im XML ausfüllen.',
  },
  {
    code: 'BR-DE-2',
    title: 'Verkäufer-Kontakt (XRechnung Pflichtfeld BG-6)',
    cause:
      'In deutschen XRechnungen fehlen Kontaktname (BT-41), Telefonnummer (BT-42) oder E-Mail-Adresse (BT-43) des Rechnungsstellers.',
    fix:
      'Ansprechpartner/Abteilung (BT-41), Telefon (BT-42) und E-Mail (BT-43) verpflichtend in der Verkäufer-Sektion hinterlegen.',
  },
  {
    code: 'BR-DE-18',
    title: 'Fehlerhafte Skonto-Syntax in BT-20',
    cause:
      'Skonto wurde nur als Freitext notiert statt im maschinenlesbaren XRechnung-Format.',
    fix:
      'Exakte Zeile verwenden: #SKONTO#TAGE=14#PROZENT=2.00# (mit Punkt als Dezimaltrennzeichen und führendem/abschließendem #).',
  },
  {
    code: 'BT-25 (Typ 381 / 384)',
    title: 'Fehlende Referenz auf Ursprungsrechnung',
    cause:
      'Eine Gutschrift (TypeCode 381) oder Rechnungskorrektur (TypeCode 384) nennt keine vorherige Rechnungsnummer (BT-25).',
    fix:
      'Bei Dokumenttyp 381 und 384 immer die ursprüngliche Rechnungsnummer in BT-25 (PrecedingInvoiceReference) eintragen.',
  },
  {
    code: 'IBAN-MOD97 / IBAN-SWAP',
    title: 'Ungültige IBAN-Prüfziffer oder abweichende Lieferanten-IBAN',
    cause:
      'Tippfehler in BT-84 oder manipulierte Bankverbindung (CEO-/Rechnungsbetrug) weicht von der freigegebenen Stamm-IBAN ab.',
    fix:
      'IBAN nach ISO-7064 Mod-97 prüfen und jede Abweichung zur freigegebenen Lieferanten-IBAN vor Zahlung über einen bekannten Rückrufkanal bestätigen.',
  },
  {
    code: 'BR-E-10 / BR-AE-02',
    title: 'Kleinunternehmer (§ 19 UStG) & Reverse Charge (§ 13b UStG)',
    cause:
      'Bei Steuerkategorie E (Kleinunternehmer) fehlt der Befreiungsgrund (BT-120) oder es wurde fälschlich 19 % statt 0 % USt. angesetzt; bei Kategorie AE (Reverse Charge) fehlen BT-120/BT-121 (VATEX-EU-AE) oder die USt-IdNr. von Verkäufer (BT-31) und Käufer (BT-48).',
    fix:
      'Für Kleinunternehmer Kategorie E, 0 % USt., BT-120 (§ 19 UStG) und Steuernummer (BT-32, schemeID=FC) setzen; für Reverse Charge Kategorie AE, VATEX-EU-AE sowie BT-31 und BT-48 angeben.',
  },
  {
    code: 'BR-IC-02 / BR-IC-10',
    title: 'Innergemeinschaftliche EU-Lieferung (§ 4 Nr. 1b UStG · Kat. K)',
    cause:
      'Bei Steuerkategorie K fehlen Verkäufer- oder Käufer-USt-IdNr. (BT-31 / BT-48), der EU-Befreiungscode VATEX-EU-IC (BT-121) bzw. Befreiungsgrund (BT-120), oder es wurden identische Ländercodes (z. B. DE -> DE) bzw. ein Steuersatz > 0 % angegeben.',
    fix:
      'Steuerkategorie K mit 0 % USt. (BR-IC-05), VATEX-EU-IC + BT-120 (BR-IC-10), beide EU-USt-IdNr. (BT-31 & BT-48, BR-IC-02) und unterschiedliche EU-Ländercodes (z. B. DE -> NL) verwenden.',
  },
  {
    code: 'NO-EMBEDDED-XML / XXE',
    title: 'Kein eingebettetes XML im PDF oder blockierte DTD/Entity',
    cause:
      'Das PDF wurde über „Als PDF drucken“ gespeichert (wodurch factur-x.xml verloren geht) oder enthält unsichere XML-DOCTYPE-/Entity-Deklarationen.',
    fix:
      'Original-ZUGFeRD-PDF direkt aus der Faktura-Software exportieren (nicht neu drucken) und DOCTYPE-Deklarationen aus XML entfernen.',
  },
];

export const SEO_GUIDES: Record<SeoGuideSlug, SeoGuideDefinition> = {
  'zugferd-pruefen': {
    slug: 'zugferd-pruefen',
    routeKey: 'zugferdPruefen',
    h1: 'ZUGFeRD PDF kostenlos prüfen (2.4 / 2.5 / Factur-X)',
    intro:
      'Prüfe ZUGFeRD- und Factur-X-Hybrid-PDFs sofort im Browser, per schlüsselfreiem MCP oder lokal per CLI auf eingebettetes XML, EN-16931-Rechenregeln, BT-115-Zahlbetrag und IBAN-Abweichungen — ohne Login und ohne Dateispeicherung.',
    primaryCtaHref: '/check?lang=de',
    primaryCtaLabel: 'ZUGFeRD PDF jetzt kostenlos prüfen →',
    secondaryCtaHref: '/generate?lang=de',
    secondaryCtaLabel: 'Gültiges ZUGFeRD-PDF erstellen',
    sections: [
      {
        heading: 'Was bei einer ZUGFeRD-PDF-Prüfung tatsächlich getestet wird',
        paragraphs: [
          'Ein gültiges ZUGFeRD-2.x- oder Factur-X-Dokument ist ein Hybrid-PDF/A-3: Es kombiniert die menschenlesbare Rechnungsansicht mit einer eingebetteten maschinenlesbaren XML-Datei (factur-x.xml, zugferd-invoice.xml oder xrechnung.xml). Für die steuerliche E-Rechnungspflicht nach § 14 UStG ist der strukturierte XML-Teil maßgeblich.',
          'OpenBeleg extrahiert das eingebettete XML deterministisch im Arbeitsspeicher, berechnet einen kryptografischen SHA-256-Fingerabdruck über die Rohbytes und prüft Rechenregeln (BR-CO-10, BR-CO-13, BR-CO-15, BR-CO-16), Anzahlungen (BT-113 -> BT-115) sowie optional die Übereinstimmung mit Lieferanten-IBAN, Bestellnummer und Nettobetrag.',
        ],
      },
      {
        heading: 'Die 4 häufigsten Fehler bei ZUGFeRD-PDFs in der Praxis',
        paragraphs: [
          'Viele vermeintliche ZUGFeRD-Rechnungen scheitern beim Empfänger oder Steuerberater nicht am sichtbaren Layout, sondern am unsichtbaren XML-Anhang:',
        ],
        bullets: [
          '„Als PDF drucken“ löscht das XML: Wird ein ZUGFeRD-PDF über einen PDF-Drucker oder PDF-Komprimierer neu gespeichert, verschwindet die eingebettete factur-x.xml spurlos — zurück bleibt ein bloßes Bild-/Text-PDF.',
          'Sichtbares PDF und XML weichen ab: Manuelle Änderungen am PDF-Layout aktualisieren das XML nicht. Steuerlich zählt das eingebettete XML.',
          'Anzahlung (BT-113) übersehen: Steht im Bruttobetrag 119,00 € und wurden 100,00 € angezahlt, muss der offene Zahlbetrag BT-115 exakt 19,00 € betragen — sonst überweisen ERP- oder Bankimporte zu viel.',
          'Abweichende IBAN (IBAN-Swap): Durch Vergleich gegen die freigegebene Lieferanten-IBAN fallen manipulierte Bankverbindungen (BT-84) vor der Freigabe sofort auf.',
        ],
      },
      {
        heading: 'Ed25519-Prüfnachweis & druckbarer PDF-Prüfbericht für Buchhaltung und Empfänger',
        paragraphs: [
          'Zu jeder Einzelprüfung stellt OpenBeleg einen manipulationserkennbaren Ed25519-Prüfnachweis (openbeleg.receipt.v1) sowie einen druckbaren A4-PDF-Prüfbericht mit scanbarem QR-Code und eingebettetem JSON aus. Empfänger und Kanzleien prüfen das PDF jederzeit auf openbeleg.de/verify oder komplett offline gegen unseren öffentlichen Schlüssel unter /.well-known/openbeleg-jwks.json.',
        ],
      },
    ],
    cliTitle: 'ZUGFeRD-PDF per CLI oder schlüsselfreiem KI-Agenten (MCP) prüfen',
    cliCode: `# 1. Lokale Zero-DB-Prüfung (AGPLv3 CLI)
node packages/einvoice/dist/cli.js check rechnung-zugferd.pdf

# 2. Kostenlose HTTP-Prüfung + Ed25519-Prüfnachweis (ohne Login)
curl -sS -X POST https://openbeleg.de/api/inspect-einvoice \\
  -F "file=@rechnung-zugferd.pdf" \\
  -F "expectedIban=DE89370400440532013000"

# 3. Schlüsselfreier Streamable-HTTP-MCP für KI-Agenten (6 Tools, 0 Auth)
https://api.openbeleg.de/v1/mcp/public  ->  einvoice_inspect + einvoice_verify_three_way + einvoice_render_report_pdf`,
    faqs: [
      {
        question: 'Woran erkenne ich, ob eine PDF-Rechnung wirklich ZUGFeRD / Factur-X enthält?',
        answer:
          'Lade die Datei auf openbeleg.de/check oder verify.openbeleg.de hoch. OpenBeleg liest die PDF-Dateianhänge direkt im Arbeitsspeicher aus und zeigt sofort, ob ein gültiges factur-x.xml oder zugferd-invoice.xml eingebettet ist — oder ob es sich nur um ein reines Bild-/Text-PDF handelt.',
      },
      {
        question: 'Werden meine hochgeladenen ZUGFeRD-Rechnungen gespeichert?',
        answer:
          'Nein. Die öffentlichen Prüf- und Generator-Routen auf openbeleg.de (/check, /verify, /generate, /v1/mcp/public) verarbeiten Dateien ausschließlich zustandslos im Arbeitsspeicher und speichern weder PDFs noch XMLs oder Klartext-IBANs.',
      },
      {
        question: 'Gilt der OpenBeleg-Prüfbericht als amtliches DAkkS- oder KoSIT-Zertifikat?',
        answer:
          'Nein (§ 5a UWG). OpenBeleg liefert eine transparente, quelloffene technische EN-16931-Selbstprüfung mit kryptografischem Ed25519-Prüfnachweis zum Prüfzeitpunkt — ausdrücklich keine akkreditierte DAkkS-, eIDAS- oder KoSIT-Drittzertifizierung.',
      },
      {
        question: 'Kann ich mehrere ZUGFeRD-PDFs gleichzeitig prüfen?',
        answer:
          'Ja. Im Browser unterstützt /check bis zu 15 Dateien pro Stapel mit herunterladbarem HTML-Prüfbericht. Für größere Ordner steht lokal das quelloffene CLI-Kommando verify-batch ohne Limit zur Verfügung.',
      },
    ],
    related: [
      { href: '/xrechnung-pruefen', label: 'XRechnung 3.0.2 prüfen (UBL & CII)' },
      { href: '/en16931-fehlercodes', label: 'EN 16931 Fehlercodes & Lösungen' },
      { href: '/kriterien', label: 'Offene Prüfkriterien & Ed25519-Siegel' },
    ],
  },

  'xrechnung-pruefen': {
    slug: 'xrechnung-pruefen',
    routeKey: 'xrechnungPruefen',
    h1: 'XRechnung 3.0.2 kostenlos prüfen (UBL & CII XML)',
    intro:
      'Validiere eingehende und ausgehende XRechnung-XML-Dateien (UN/CEFACT CII und OASIS UBL 2.1) deterministisch auf EN-16931-Rechenregeln, Pflichtfelder wie BR-DE-2/BR-DE-18 und offenen Zahlbetrag BT-115 — kostenlos, ohne Login und mit Ed25519-Prüfbericht.',
    primaryCtaHref: '/check?lang=de',
    primaryCtaLabel: 'XRechnung XML jetzt kostenlos prüfen →',
    secondaryCtaHref: '/generate?lang=de',
    secondaryCtaLabel: 'XRechnung 3.0.2 XML erzeugen',
    sections: [
      {
        heading: 'UBL 2.1 vs. UN/CEFACT CII — beide XRechnung-Syntaxen abgedeckt',
        paragraphs: [
          'Der deutsche Standard XRechnung 3.0.2 (CIUS auf Basis der europäischen Norm EN 16931) erlaubt zwei XML-Syntaxen: UN/CEFACT Cross Industry Invoice (CII) und OASIS UBL 2.1 (Invoice & CreditNote). OpenBeleg erkennt beide Syntaxen automatisch, blockiert unsichere XML-Konstrukte (XXE/DOCTYPE-Schutz) und rechnet sämtliche Geldbeträge exakt in Integer-Cent-Einheiten ohne Fließkomma-Drift nach.',
        ],
      },
      {
        heading: 'Wichtige deutsche XRechnung-Pflichtregeln im Überblick',
        paragraphs: [
          'Neben den europäischen EN-16931-Rechenregeln (BR-CO-10, BR-CO-13, BR-CO-15, BR-CO-16) führen vor allem die deutschen XRechnung-Zusatzregeln häufig zu Ablehnungen in Buchhaltungs- und Behördenportalen:',
        ],
        bullets: [
          'BT-10 Käuferreferenz / Leitweg-ID: Bei B2G-Rechnungen an öffentliche Auftraggeber zwingend im Format der jeweiligen Leitweg-ID anzugeben.',
          'BR-DE-2 Verkäuferkontakt: Name/Abteilung (BT-41), Telefonnummer (BT-42) und E-Mail-Adresse (BT-43) des Verkäufers sind Pflicht.',
          'BR-DE-18 Skonto: Maschinenlesbares Skonto muss exakt dem Muster #SKONTO#TAGE=14#PROZENT=2.00# in BT-20 folgen.',
          'BT-113 / BT-115 Anzahlungen: Bereits geleistete Vorauszahlungen (BT-113) reduzieren den fälligen Zahlbetrag (BT-115) deterministisch.',
          'Typ 381 (Gutschrift) & Typ 384 (Korrektur): Erfordern die Angabe der ursprünglichen Rechnungsnummer in BT-25.',
        ],
      },
      {
        heading: 'E-Rechnungspflicht Deutschland (B2B) & ehrliche B2G-Abgrenzung',
        paragraphs: [
          'Seit 01.01.2025 müssen inländische B2B-Unternehmen strukturierte E-Rechnungen nach EN 16931 empfangen können; ab 01.01.2027 greift die Versandpflicht für Unternehmen über 800.000 € Vorjahresumsatz und ab 01.01.2028 für alle inländischen B2B-Umsätze.',
          'Transparente Abgrenzung (§ 5a UWG): OpenBeleg prüft die Kern-Rechenregeln, Pflichtfelder und Betrugssignale schnell und offen als technische Eigenprüfung. Für verbindliche Einreichungen bei Bundes- oder Landesportalen (B2G) empfiehlt sich ergänzend der offizielle KoSIT-Validator mit den jeweils aktuellen Schematron-Regeln.',
        ],
      },
    ],
    cliTitle: 'XRechnung prüfen & Prüfbericht per CLI oder MCP erzeugen',
    cliCode: `# 1. Lokale XRechnung-Prüfung (UBL & CII) inkl. 3-Wege-Kontext
node packages/einvoice/dist/cli.js check rechnung.xml

# 2. XRechnung 3.0.2 XML + ZUGFeRD-PDF aus JSON erzeugen
node packages/einvoice/dist/cli.js generate rechnung.json \\
  --out rechnung.xml --pdf rechnung-zugferd.pdf --brand openbeleg

# 3. Schlüsselfreier Streamable-HTTP-MCP für KI-Agenten (6 Tools)
https://api.openbeleg.de/v1/mcp/public`,
    faqs: [
      {
        question: 'Kann OpenBeleg sowohl XRechnung CII als auch UBL 2.1 prüfen?',
        answer:
          'Ja. Sowohl UN/CEFACT Cross Industry Invoice (CII) als auch OASIS UBL 2.1 (Rechnungen Typ 380, Gutschriften Typ 381 und Korrekturen Typ 384) werden automatisch erkannt und deterministisch geprüft.',
      },
      {
        question: 'Ersetzt OpenBeleg den offiziellen KoSIT-Validator für Behördenrechnungen (B2G)?',
        answer:
          'Nein. OpenBeleg ist eine offene technische Schnell- und Eigenprüfung für Rechenregeln, Pflichtfelder, BT-115-Zahlbetrag und IBAN-Schutz. Für formelle B2G-Abgaben über ZRE/OZG-RE sollte zusätzlich der offizielle KoSIT-Validator eingesetzt werden.',
      },
      {
        question: 'Wie wird Skonto in einer XRechnung 3.0.2 korrekt angegeben (BR-DE-18)?',
        answer:
          'Im Feld BT-20 (Zahlungsbedingungen) als exakt formatierte Zeile: #SKONTO#TAGE=14#PROZENT=2.00#. Der kostenlose OpenBeleg-Generator (/generate) erzeugt diese Syntax automatisch fehlerfrei.',
      },
      {
        question: 'Können KI-Agenten XRechnungen direkt ohne API-Key prüfen?',
        answer:
          'Ja. Über den öffentlichen Streamable-HTTP-MCP-Endpunkt https://api.openbeleg.de/v1/mcp/public stehen 6 Tools (einvoice_list_samples, einvoice_inspect, einvoice_verify_receipt, einvoice_generate, einvoice_render_report_pdf, einvoice_verify_three_way) ohne Registrierung bereit.',
      },
    ],
    related: [
      { href: '/zugferd-pruefen', label: 'ZUGFeRD PDF prüfen (2.4 / 2.5)' },
      { href: '/kleinunternehmer-erechnung', label: 'E-Rechnung als Kleinunternehmer (§ 19 UStG)' },
      { href: '/en16931-fehlercodes', label: 'EN 16931 Fehlercodes & Lösungen' },
    ],
  },

  'en16931-fehlercodes': {
    slug: 'en16931-fehlercodes',
    routeKey: 'en16931Fehlercodes',
    h1: 'EN 16931 & XRechnung Fehlercodes verstehen und lösen',
    intro:
      'Kompakte Praxis-Referenz für die häufigsten Validierungsfehler in XRechnung 3.0.2 und ZUGFeRD (BT-115, BR-CO-10, BR-CO-13, BR-CO-15, BR-08/10, BR-DE-2, BR-DE-18) — mit konkreter Ursache, Behebung und sofortigem Gegentest.',
    primaryCtaHref: '/check?lang=de',
    primaryCtaLabel: 'Korrigierte Rechnung sofort prüfen →',
    secondaryCtaHref: '/generate?lang=de',
    secondaryCtaLabel: 'Fehlerfreie E-Rechnung neu generieren',
    sections: [
      {
        heading: 'So behebst du EN-16931-Fehler systematisch in 2 Minuten',
        paragraphs: [
          'Fast alle Ablehnungen bei XRechnung und ZUGFeRD fallen in drei Gruppen: (1) Summen- und Rundungsfehler zwischen Einzelpositionen, Steuersätzen und Anzahlungen (BR-CO-10 bis BR-CO-16), (2) fehlende Adress-, Kontakt- oder Referenzfelder (BR-08/10, BR-DE-2, BT-25) und (3) fehlendes XML nach PDF-Nachbearbeitung.',
          'Die folgende Übersicht zeigt je Fehlercode die konkrete technische Ursache und den kürzesten Fix. Anschließend kannst du den korrigierten Beleg kostenlos unter /check prüfen oder über /generate eine garantiert valide Referenzdatei erzeugen.',
        ],
      },
    ],
    errorTable: EN16931_ERROR_CODE_ROWS,
    cliTitle: 'Fehlercodes automatisiert in CI oder über KI-Agenten abfangen',
    cliCode: `# Lokaler Exit-Code-Check in CI/CD (0 = PASS, != 0 = Fehler / Betrugsrisiko)
node packages/einvoice/dist/cli.js check rechnung.xml

# Generierung liefert bei fehlenden Feldern strukturierte BT-/BR-Codes zurück
curl -sS -X POST https://openbeleg.de/api/generate-xrechnung \\
  -H "content-type: application/json" -d @rechnung.json

# Oder direkt für Agenten über /v1/mcp/public -> einvoice_inspect / einvoice_generate`,
    faqs: [
      {
        question: 'Was bedeutet ein Fehler bei BR-CO-15 oder BR-CO-10 in der E-Rechnung?',
        answer:
          'BR-CO-10 prüft, ob die Summe aller Zeilen-Nettobeträge (BT-131) exakt dem Beleg-Netto BT-106 entspricht. BR-CO-15 prüft, ob der Bruttobetrag BT-112 exakt BT-109 + BT-110 (USt.) ergibt. Häufigste Ursache sind Rundungsdifferenzen von 1 Cent durch Fließkomma-Arithmetik.',
      },
      {
        question: 'Warum ist BT-115 (DuePayableAmount) besonders kritisch?',
        answer:
          'BT-115 ist der tatsächlich noch offene Zahlbetrag nach Abzug von Anzahlungen (BT-113). Wenn ein System fälschlich BT-112 (Brutto) statt BT-115 zahlt, entsteht sofort eine Überzahlung. OpenBeleg weist BT-113 und BT-115 explizit getrennt aus.',
      },
      {
        question: 'Wie repariere ich ein ZUGFeRD-PDF, das „kein eingebettetes XML“ meldet?',
        answer:
          'Ein reines PDF lässt sich nicht rückwirkend durch Umbenennen zu ZUGFeRD machen. Exportiere das Original erneut direkt aus dem Rechnungsprogramm (ohne „Als PDF drucken“) oder erstelle die E-Rechnung kostenlos neu unter openbeleg.de/generate.',
      },
      {
        question: 'Gibt die OpenBeleg-API Fehlercodes maschinenlesbar zurück?',
        answer:
          'Ja. Sowohl POST /api/inspect-einvoice und POST /api/generate-xrechnung (HTTP 422) als auch die schlüsselfreien MCP-Tools unter https://api.openbeleg.de/v1/mcp/public liefern strukturierte JSON-Fehlerobjekte mit Feldpfad und EN-16931-/BT-Code.',
      },
    ],
    related: [
      { href: '/zugferd-pruefen', label: 'ZUGFeRD PDF prüfen (2.4 / 2.5)' },
      { href: '/xrechnung-pruefen', label: 'XRechnung 3.0.2 prüfen (UBL & CII)' },
      { href: '/kleinunternehmer-erechnung', label: 'E-Rechnung als Kleinunternehmer (§ 19 UStG)' },
    ],
  },

  'kleinunternehmer-erechnung': {
    slug: 'kleinunternehmer-erechnung',
    routeKey: 'kleinunternehmerErechnung',
    h1: 'E-Rechnung als Kleinunternehmer (§ 19 UStG) kostenlos erstellen & prüfen',
    intro:
      'Erstelle sofort rechtskonforme XRechnung-3.0.2-XMLs und ZUGFeRD-Hybrid-PDFs nach § 19 UStG (EN 16931 Kategorie E, 0 % USt., Hinweis BT-120, Steuernummer BT-32 ohne USt-IdNr.) und prüfe eingehende B2B-E-Rechnungen kostenlos im Browser — ohne Login und ohne Speicherung.',
    primaryCtaHref: '/generate?lang=de&preset=kleinunternehmer',
    primaryCtaLabel: 'Kleinunternehmer-E-Rechnung (§ 19 UStG) kostenlos erstellen →',
    secondaryCtaHref: '/check?lang=de',
    secondaryCtaLabel: 'Eingehende E-Rechnung kostenlos prüfen',
    sections: [
      {
        heading: 'Empfangspflicht seit 2025 vs. Versand-Ausnahme (§ 34a UStDV)',
        paragraphs: [
          'Auch Kleinunternehmer nach § 19 UStG unterliegen seit dem 01.01.2025 der Empfangspflicht für inländische B2B-E-Rechnungen. Wenn ein Lieferant eine XRechnung (XML) oder ein ZUGFeRD-PDF schickt, reicht ein einfaches E-Mail-Postfach zum Empfang — zum lesbaren Prüfen und Nachrechnen genügt der kostenlose OpenBeleg-Prüfer (/check).',
          'Beim Ausstellen eigener Rechnungen sind Kleinunternehmer nach § 34a UStDV grundsätzlich von der B2B-E-Rechnungsversandpflicht ausgenommen und dürfen weiter klassische PDF- oder Papierrechnungen stellen. Viele Geschäftskunden, Agenturen und öffentliche Auftraggeber verlangen in ihren Einkaufsportalen dennoch freiwillig XRechnung oder ZUGFeRD — genau dafür stellt OpenBeleg die fertige §-19-Vorlage bereit.',
        ],
      },
      {
        heading: 'So muss eine Kleinunternehmer-E-Rechnung in EN 16931 technisch kodiert sein',
        paragraphs: [
          'Fehlerhafte XML-Dateien entstehen häufig, wenn Standard-Tools einfach „0 %“ wählen oder eine USt-IdNr. erzwingen. Für § 19 UStG verlangt EN 16931 / XRechnung 3.0.2 eine eindeutige Kombination:',
        ],
        bullets: [
          'Steuerkategorie E (BT-118 / BT-151) mit 0,00 % Steuersatz (BR-E-05) — nicht Kategorie S oder O (kein VATEX-EU-O).',
          'Verpflichtender Befreiungsgrund in BT-120 (BR-E-10): z. B. „Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.“',
          'Steuernummer (BT-32, schemeID="FC") reicht nach BR-DE-16 aus — eine USt-IdNr. (BT-31) ist für Kleinunternehmer ohne innergemeinschaftliche Umsätze nicht erforderlich.',
          'Pflichtangaben wie Verkäufer- und Käuferadresse (BR-08/10), Kontakt (BR-DE-2) und offener Zahlbetrag (BT-115) werden im OpenBeleg-Generator automatisch vollständig im korrekten UN/CEFACT-CII-Schema erzeugt und direkt mit einem Ed25519-Prüfnachweis geprüft.',
        ],
      },
      {
        heading: 'Kostenlose Vorlage, PDF-Prüfbericht & ehrliche Abgrenzung (§ 5a UWG)',
        paragraphs: [
          'Im Generator (/generate?lang=de&preset=kleinunternehmer) ist die §-19-Vorlage mit Steuernummer (BT-32) bereits vorbefüllt. Sie können eine XRechnung 3.0.2 als XML oder ein ZUGFeRD-PDF herunterladen. Auf der letzten PDF-Seite steht neben dem goldenen OpenBeleg-Siegel die vollständige SHA-256-Prüfsumme der XML-Datei.',
          'Hinweis: OpenBeleg ist eine offene technische Prüfstelle und ersetzt keine individuelle Steuerberatung und kein amtliches DAkkS-/KoSIT-Zertifikat (§ 5a UWG).',
        ],
      },
    ],
    cliTitle: 'Kleinunternehmer-E-Rechnung (§ 19 UStG) per HTTP API oder MCP erzeugen & prüfen',
    cliCode: `# 1. XRechnung 3.0.2 (§ 19 UStG, Kategorie E, Steuernummer BT-32) per API erzeugen
curl -sS -X POST https://openbeleg.de/api/generate-xrechnung \\
  -H "content-type: application/json" \\
  -d '{"invoiceNumber":"KU-2027-001","buyerReference":"KUNDEN-REF-01","taxRegime":"kleinunternehmer","sellerName":"Studio Beispiel","sellerTaxNumber":"12/345/67890","sellerIban":"DE89370400440532013000","sellerEmail":"studio@example.test","sellerContactName":"Alex Beispiel","sellerContactPhone":"+49 30 000001","sellerAddress":{"street":"Atelierstr. 8","postalCode":"10115","city":"Berlin","countryCode":"DE"},"buyerName":"Nordlicht GmbH","buyerEmail":"ap@example.test","buyerAddress":{"street":"Friedrichstr. 100","postalCode":"10117","city":"Berlin","countryCode":"DE"},"currency":"EUR","lines":[{"description":"Gestaltung (§ 19 UStG)","qtyMicro":"1000000","unitPriceMinor":"45000","vatRateBps":0}]}'

# 2. Oder per schlüsselfreiem MCP (0 Auth):
https://api.openbeleg.de/v1/mcp/public  ->  einvoice_generate (tax_regime: "kleinunternehmer")`,
    faqs: [
      {
        question: 'Müssen Kleinunternehmer ab 2025 E-Rechnungen empfangen oder versenden?',
        answer:
          'Empfangen ja: Seit dem 01.01.2025 müssen auch Kleinunternehmer inländische B2B-E-Rechnungen (XRechnung / ZUGFeRD) empfangen können. Versenden nein: Nach § 34a UStDV sind Kleinunternehmer von der B2B-Versandpflicht ausgenommen, können aber auf Kundenwunsch jederzeit freiwillig E-Rechnungen ausstellen.',
      },
      {
        question: 'Welche EN-16931-Steuerkategorie gilt für Kleinunternehmer nach § 19 UStG?',
        answer:
          'Für deutsche Kleinunternehmer wird Steuerkategorie E („Exempt from tax“) mit 0 % Steuersatz (BR-E-05) und dem verpflichtenden Hinweis in BT-120 („Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.“, BR-E-10) verwendet.',
      },
      {
        question: 'Brauche ich als Kleinunternehmer eine USt-IdNr. (BT-31) für XRechnung oder ZUGFeRD?',
        answer:
          'Nein. Nach XRechnung-Regel BR-DE-16 genügt die deutsche Steuernummer in BT-32 (CII schemeID="FC"). Eine USt-IdNr. (BT-31) ist nur erforderlich, wenn Sie innergemeinschaftliche Reverse-Charge-Leistungen erbringen oder freiwillig eine USt-IdNr. nutzen.',
      },
      {
        question: 'Prüft OpenBeleg automatisch, ob BT-120 und die Steuernummer BT-32 korrekt im XML stehen?',
        answer:
          'Ja. OpenBeleg prüft bei Kategorie E deterministisch 0,00 € USt. (BR-E-05), das Vorhandensein des Befreiungsgrunds BT-120 (BR-E-10) sowie die getrennte Ausweisung der Steuernummer BT-32 — sowohl im Browser (/check), über die HTTP-API als auch über den schlüsselfreien MCP-Server.',
      },
    ],
    related: [
      { href: '/generate?lang=de&preset=kleinunternehmer', label: '§-19-Generator direkt öffnen (vorbefüllt)' },
      { href: '/reverse-charge-erechnung', label: 'Reverse-Charge-E-Rechnung (§ 13b UStG / EU-B2B)' },
      { href: '/en16931-fehlercodes', label: 'EN 16931 Fehlercodes & Lösungen' },
    ],
  },

  'reverse-charge-erechnung': {
    slug: 'reverse-charge-erechnung',
    routeKey: 'reverseChargeErechnung',
    h1: 'Reverse-Charge-E-Rechnung (§ 13b UStG / EU-B2B) kostenlos erstellen & prüfen',
    intro:
      'Erstelle normkonforme XRechnung-3.0.2-XMLs und ZUGFeRD-Hybrid-PDFs mit Steuerschuldnerschaft des Leistungsempfängers (EN 16931 Kategorie AE, VATEX-EU-AE, 0 % USt., USt-IdNr. BT-31 & BT-48) und prüfe eingehende EU-B2B- oder §-13b-Rechnungen kostenlos im Browser — ohne Login und ohne Dateispeicherung.',
    primaryCtaHref: '/generate?lang=de&preset=reverse-charge',
    primaryCtaLabel: 'Reverse-Charge-E-Rechnung (§ 13b UStG) kostenlos erstellen →',
    secondaryCtaHref: '/check?lang=de',
    secondaryCtaLabel: 'Eingehende §-13b-Rechnung kostenlos prüfen',
    sections: [
      {
        heading: 'Wann Reverse Charge (§ 13b UStG) bei E-Rechnungen greift',
        paragraphs: [
          'Beim Reverse-Charge-Verfahren (§ 13b UStG bzw. Art. 196 MwStSystRL) schuldet nicht der leistende Unternehmer, sondern der unternehmerische Leistungsempfänger die Umsatzsteuer. Typische Fälle in der Praxis sind grenzüberschreitende B2B-Dienstleistungen innerhalb der EU (z. B. IT-Beratung, Agentur- oder SaaS-Leistungen an Firmen in Österreich, Frankreich oder den Niederlanden) sowie inländische Bauleistungen nach § 13b Abs. 2 Nr. 4 UStG.',
          'Auf der Rechnung wird deshalb 0,00 € Umsatzsteuer ausgewiesen — ergänzt um den Pflichthinweis auf die Steuerschuldnerschaft des Leistungsempfängers und die Umsatzsteuer-Identifikationsnummern beider Unternehmen.',
        ],
      },
      {
        heading: 'Exakte EN-16931-Kodierung für Kategorie AE (BR-AE-02, BR-AE-05, BR-AE-10)',
        paragraphs: [
          'Standard-Fakturatools erzeugen bei „0 % MwSt.“ oft fälschlich Kategorie Z (Zero rated) oder S statt AE, wodurch Buchhaltungs- und Steuerberater-Importe die Rechnung abweisen. EN 16931 und XRechnung 3.0.2 verlangen vier exakte Angaben:',
        ],
        bullets: [
          'Steuerkategorie AE („VAT Reverse Charge“, BT-118 / BT-151) mit genau 0,00 % Steuersatz und 0,00 € Steuerbetrag (BR-AE-05).',
          'Verpflichtender Befreiungsgrund BT-120 („Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)“) plus EU-Code BT-121 = VATEX-EU-AE (BR-AE-10).',
          'Sowohl die USt-IdNr. des Verkäufers (BT-31, schemeID="VA") als auch die USt-IdNr. des Käufers (BT-48, schemeID="VA", z. B. ATU12345678) sind Pflicht (BR-AE-02).',
          'Exakte UN/CEFACT-CII-Elementreihenfolge in ApplicableTradeTax (CalculatedAmount -> TypeCode -> ExemptionReason -> BasisAmount -> CategoryCode -> ExemptionReasonCode -> RateApplicablePercent), damit Schema- und Schematron-Prüfer das XML fehlerfrei akzeptieren.',
        ],
      },
      {
        heading: 'Vorbefüllte Vorlage, Stapelprüfung & ehrliche Abgrenzung (§ 5a UWG)',
        paragraphs: [
          'Über /generate?lang=de&preset=reverse-charge ist eine komplette EU-B2B-Vorlage (§ 13b UStG) mit BT-31, BT-48 und VATEX-EU-AE sofort einsatzbereit. In der Einzel- und Stapelprüfung (/check) sowie lokal über das Open-Source-CLI (verify / verify-batch) erkennt OpenBeleg fehlende Käufer-USt-IdNr. (BR-AE-02) oder fehlende Befreiungsgründe (BR-AE-10) deterministisch und weist fehlerhafte Belege vor dem Zahllauf ab.',
          'Hinweis (§ 5a UWG): OpenBeleg führt eine offene technische EN-16931-Selbstprüfung mit Ed25519-Prüfnachweis durch — keine Steuerberatung, keine USt-IdNr.-Liveabfrage beim BZSt/VIES und kein amtliches DAkkS-/KoSIT-Zertifikat.',
        ],
      },
    ],
    cliTitle: 'Reverse-Charge-E-Rechnung (§ 13b UStG) per HTTP API oder schlüsselfreiem MCP erzeugen',
    cliCode: `# 1. XRechnung 3.0.2 (§ 13b UStG, Kategorie AE, VATEX-EU-AE, BT-31 & BT-48) per API erzeugen
curl -sS -X POST https://openbeleg.de/api/generate-xrechnung \\
  -H "content-type: application/json" \\
  -d '{"invoiceNumber":"RC-2027-001","buyerReference":"PO-EU-2027-09","taxRegime":"reverse_charge","sellerName":"Müller & Söhne GmbH","sellerVatId":"DE298765432","sellerIban":"DE89370400440532013000","sellerEmail":"rechnung@example.test","sellerContactName":"Buchhaltung","sellerContactPhone":"+49 30 000000","sellerAddress":{"street":"Musterweg 1","postalCode":"10115","city":"Berlin","countryCode":"DE"},"buyerName":"Alpenwerk Handel GmbH","buyerVatId":"ATU12345678","buyerEmail":"ap@alpenwerk.example","buyerAddress":{"street":"Ringstr. 14","postalCode":"1010","city":"Wien","countryCode":"AT"},"currency":"EUR","lines":[{"description":"IT-Beratung EU B2B (§ 13b UStG)","uomCode":"DAY","qtyMicro":"1000000","unitPriceMinor":"120000","vatRateBps":0}]}'

# 2. Oder direkt über schlüsselfreien MCP (0 Auth):
https://api.openbeleg.de/v1/mcp/public  ->  einvoice_generate (tax_regime: "reverse_charge")`,
    faqs: [
      {
        question: 'Welcher EN-16931-Code gilt für Reverse Charge (§ 13b UStG) in XRechnung und ZUGFeRD?',
        answer:
          'Für Reverse Charge wird die Steuerkategorie AE („VAT Reverse Charge“) mit 0 % Steuersatz, dem Befreiungscode VATEX-EU-AE in BT-121 und dem gesetzlichen Hinweis „Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG)“ in BT-120 verwendet.',
      },
      {
        question: 'Warum lehnt der Prüfer meine Reverse-Charge-Rechnung mit BR-AE-02 ab?',
        answer:
          'Regel BR-AE-02 schreibt bei Kategorie AE verpflichtend die USt-IdNr. des Verkäufers (BT-31) UND die USt-IdNr. des Käufers (BT-48) vor. Fehlt eine der beiden Nummern im XML, meldet OpenBeleg deterministisch FAIL_COMPLIANCE / REJECT_COMPLIANCE.',
      },
      {
        question: 'Kann ich bei Reverse Charge auch Skonto (BR-DE-18) und ZUGFeRD-PDF kombinieren?',
        answer:
          'Ja. Im Generator (/generate?lang=de&preset=reverse-charge) lassen sich Reverse Charge (§ 13b UStG), maschinenlesbares Skonto (BR-DE-18) und mehrseitige ZUGFeRD-Hybrid-PDFs samt Ed25519-Prüfbericht frei kombinieren.',
      },
      {
        question: 'Prüft OpenBeleg die Käufer-USt-IdNr. automatisch beim BZSt oder EU-VIES?',
        answer:
          'Nein. OpenBeleg prüft zustandslos und ohne Weitergabe an Dritte das Vorhandensein und die EN-16931-Strukturregeln (BR-AE-02/05/10). Eine qualifizierte USt-IdNr.-Bestätigung nach § 18e UStG erfolgt separat direkt über das BZSt oder EU-VIES.',
      },
    ],
    related: [
      { href: '/generate?lang=de&preset=reverse-charge', label: '§-13b-Generator direkt öffnen (vorbefüllt)' },
      { href: '/innergemeinschaftliche-lieferung-erechnung', label: 'Innergemeinschaftliche EU-Lieferung (§ 4 Nr. 1b UStG · Kat. K)' },
      { href: '/kleinunternehmer-erechnung', label: 'E-Rechnung als Kleinunternehmer (§ 19 UStG)' },
      { href: '/en16931-fehlercodes', label: 'EN 16931 Fehlercodes & Lösungen' },
    ],
  },

  'innergemeinschaftliche-lieferung-erechnung': {
    slug: 'innergemeinschaftliche-lieferung-erechnung',
    routeKey: 'intraCommunityErechnung',
    h1: 'Innergemeinschaftliche Lieferung als E-Rechnung (§ 4 Nr. 1b UStG · Kat. K) erstellen & prüfen',
    intro:
      'Erstelle normkonforme XRechnung-3.0.2-XMLs und ZUGFeRD-2.3-Hybrid-PDFs für steuerfreie innergemeinschaftliche EU-Warenlieferungen (EN 16931 Kategorie K, VATEX-EU-IC, 0 % USt., USt-IdNr. BT-31 & BT-48) — kostenlos, ohne Login, ohne Dateispeicherung und mit sofortigem Ed25519-Prüfnachweis.',
    primaryCtaHref: '/generate?lang=de&preset=intra-community',
    primaryCtaLabel: 'EU-Lieferung (Kat. K · VATEX-EU-IC) kostenlos erstellen →',
    secondaryCtaHref: '/check?lang=de',
    secondaryCtaLabel: 'Eingehende EU-Rechnung kostenlos prüfen',
    sections: [
      {
        heading: 'Unterschied: Innergemeinschaftliche Lieferung (Kat. K) vs. Reverse Charge (Kat. AE)',
        paragraphs: [
          'In der Praxis werden steuerfreie EU-Warenlieferungen (§ 4 Nr. 1b i. V. m. § 6a UStG) und grenzüberschreitende B2B-Dienstleistungen (§ 13b UStG) häufig verwechselt. Für körperliche Warenlieferungen von Deutschland an ein Unternehmen in einem anderen EU-Mitgliedstaat (z. B. Niederlande, Frankreich, Österreich oder Polen) schreibt EN 16931 zwingend die Steuerkategorie K („VAT exempt for EEA intra-community supply of goods and services“) statt AE vor.',
          'Während Reverse-Charge-Dienstleistungen in der Buchhaltung auf Kategorie AE (DATEV BU-Schlüssel 94) gebucht werden, gehört eine steuerfreie EU-Warenlieferung in Kategorie K (beim Käufer als innergemeinschaftlicher Erwerb mit DATEV BU-Schlüssel 19).',
        ],
      },
      {
        heading: 'Exakte EN-16931-Pflichtfelder für Kategorie K (BR-IC-02, BR-IC-05, BR-IC-10)',
        paragraphs: [
          'Damit XRechnung-3.0.2- und ZUGFeRD-Prüfer sowie ERP-/DATEV-Importe die EU-Lieferung fehlerfrei akzeptieren, prüft und erzeugt OpenBeleg alle vier Pflichtbausteine deterministisch:',
        ],
        bullets: [
          'Steuerkategorie K (BT-118 / BT-151) mit exakt 0,00 % Umsatzsteuer und 0,00 € Steuerbetrag (BR-IC-05).',
          'Gesetzlicher Befreiungsgrund BT-120 („Steuerfreie innergemeinschaftliche Lieferung gemäß § 4 Nr. 1b i. V. m. § 6a UStG.“) samt offiziellem EU-Code BT-121 = VATEX-EU-IC (BR-IC-10).',
          'Sowohl die deutsche USt-IdNr. des Verkäufers (BT-31, schemeID="VA") als auch die ausländische EU-USt-IdNr. des Käufers (BT-48, schemeID="VA", z. B. NL123456789B01) sind Pflicht (BR-IC-02).',
          'Grenzüberschreitender Adressschutz: Verkäufer-Land (BG-5 / BT-55) und Käufer-Land (BG-8 / BT-40) müssen sich unterscheiden — eine versehentliche DE→DE-Inlandsrechnung unter Kategorie K blockt der Generator sofort mit INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU.',
        ],
      },
      {
        heading: 'Vorbefüllte Vorlage, automatische DATEV-Zuordnung & §-5a-UWG-Abgrenzung',
        paragraphs: [
          'Im Generator (/generate?lang=de&preset=intra-community) ist ein vollständiges DE→NL-Beispiel inklusive VATEX-EU-IC, ZUGFeRD-Hybrid-PDF-Steuerhinweis und 1-Klick-Ed25519-Prüfbericht sofort startklar. In gehosteten OpenPO-Workspaces übernimmt der DATEV-EXTF-v700-Export erkannte Kategorie-K-Eingangsrechnungen automatisch mit BU-Schlüssel 19 (sowie optionalem Skonto in Spalte 13).',
          'Hinweis (§ 5a UWG): OpenBeleg führt eine offene technische EN-16931-Selbstprüfung mit Ed25519-Prüfnachweis durch — keine Steuerberatung, keine qualifizierte BZSt-/VIES-Liveabfrage der USt-IdNr., kein Nachweis der Gelangensbestätigung (§ 17a UStDV) und kein amtliches DAkkS-/KoSIT-Zertifikat.',
        ],
      },
    ],
    cliTitle: 'EU-Lieferung (Kat. K / VATEX-EU-IC) per HTTP API, MIT-SDK oder MCP erzeugen',
    cliCode: `# 1. XRechnung 3.0.2 (§ 4 Nr. 1b UStG, Kategorie K, VATEX-EU-IC) per HTTP API erzeugen
curl -sS -X POST https://openbeleg.de/api/generate-xrechnung \\
  -H "content-type: application/json" \\
  -d '{"invoiceNumber":"IC-2027-001","buyerReference":"PO-NL-2027-01","taxRegime":"intra_community","sellerName":"Nordlicht Werkzeugbau GmbH","sellerVatId":"DE298765432","sellerIban":"DE89370400440532013000","sellerEmail":"billing@nordlicht.example","sellerContactName":"Buchhaltung","sellerContactPhone":"+49 40 123456","sellerAddress":{"street":"Hafenstr. 12","postalCode":"20457","city":"Hamburg","countryCode":"DE"},"buyerName":"Polder Industrie B.V.","buyerVatId":"NL123456789B01","buyerEmail":"ap@polder-industrie.example","buyerAddress":{"street":"Keizersgracht 100","postalCode":"1015AA","city":"Amsterdam","countryCode":"NL"},"currency":"EUR","lines":[{"description":"CNC Fräskopf (EU-Warenlieferung)","uomCode":"C62","qtyMicro":"4000000","unitPriceMinor":"35000","vatRateBps":0}]}'

# 2. Oder per schlüsselfreiem MCP (0 Auth) bzw. MIT-SDK (@openpo/sdk):
https://api.openbeleg.de/v1/mcp/public  ->  einvoice_generate (tax_regime: "intra_community")
import { generateEinvoicePublic } from '@openpo/sdk';`,
    faqs: [
      {
        question: 'Welcher EN-16931-Code gilt für eine innergemeinschaftliche Lieferung in XRechnung und ZUGFeRD?',
        answer:
          'Für steuerfreie innergemeinschaftliche Warenlieferungen (§ 4 Nr. 1b i. V. m. § 6a UStG) gilt Steuerkategorie K mit 0 % Steuersatz (BR-IC-05), Befreiungscode VATEX-EU-IC (BT-121) und dem Hinweis in BT-120 (BR-IC-10).',
      },
      {
        question: 'Wann verwende ich Kategorie K und wann Kategorie AE (Reverse Charge)?',
        answer:
          'Kategorie K gilt für steuerfreie innergemeinschaftliche Warenlieferungen in ein anderes EU-Land (§ 4 Nr. 1b UStG). Kategorie AE gilt für Reverse-Charge-Dienstleistungen oder Bauleistungen nach § 13b UStG.',
      },
      {
        question: 'Warum blockt der Generator meine Kategorie-K-Rechnung bei DE→DE-Adressen?',
        answer:
          'Eine innergemeinschaftliche Lieferung setzt zwingend eine Warenbewegung zwischen zwei unterschiedlichen EU-Mitgliedstaaten voraus. Bei identischen Ländercodes verhindert OpenBeleg Fehlrechnungen sofort mit INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU.',
      },
      {
        question: 'Ersetzt OpenBeleg die Gelangensbestätigung oder die BZSt-/VIES-USt-IdNr.-Prüfung?',
        answer:
          'Nein. OpenBeleg prüft und erzeugt die normkonforme EN-16931-Rechnungsstruktur (BR-IC-02/05/10). Die qualifizierte USt-IdNr.-Bestätigung (§ 18e UStG) und der Buch-/Belegnachweis (Gelangensbestätigung nach § 17a UStDV) bleiben separate Pflichten des Unternehmens.',
      },
    ],
    related: [
      { href: '/generate?lang=de&preset=intra-community', label: 'EU-Lieferung-Generator direkt öffnen (vorbefüllt)' },
      { href: '/reverse-charge-erechnung', label: 'Reverse-Charge-E-Rechnung (§ 13b UStG · Kat. AE)' },
      { href: '/kleinunternehmer-erechnung', label: 'E-Rechnung als Kleinunternehmer (§ 19 UStG)' },
      { href: '/en16931-fehlercodes', label: 'EN 16931 Fehlercodes & Lösungen' },
    ],
  },
};

export function buildFaqPageJsonLd(faqs: SeoFaqItem[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
