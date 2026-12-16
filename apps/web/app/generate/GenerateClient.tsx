'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

interface FieldIssue {
  field: string;
  code: string;
  btCode: string;
  rule: string;
  message: string;
  messageDe: string;
}

interface GeneratedReceipt {
  schema: string;
  brand: 'openbeleg' | 'openpo';
  issuer: string;
  receiptId: string;
  issuedAt: string;
  document: {
    fileSha256: string;
    embeddedXmlSha256?: string | null;
  };
  signature: {
    alg: string;
    kid: string;
    sig: string;
  };
  [key: string]: unknown;
}

interface GeneratedResponse {
  ok: true;
  brand?: 'openbeleg' | 'openpo';
  taxRegime?: 'standard' | 'kleinunternehmer' | 'reverse_charge' | 'intra_community';
  filename: string;
  invoiceTypeCode: '380' | '381' | '384';
  xml: string;
  xmlSha256?: string;
  totals: {
    netFormatted: string;
    vatFormatted: string;
    grossFormatted: string;
    prepaidFormatted: string;
    duePayableFormatted: string;
  };
  inspection: {
    verdict: string;
    invoiceNumber: string;
    sourceFormat: string;
    checks: Array<{ code: string; title: string; status: string; detail: string }>;
  };
  receipt?: GeneratedReceipt;
  jwksUrl?: string;
}

interface LineItemDraft {
  description: string;
  qty: string;
  unitPriceEur: string;
  vatPct: string;
  uomCode: 'C62' | 'HUR' | 'DAY';
}

type TaxRegimeValue = 'standard' | 'kleinunternehmer' | 'reverse_charge' | 'intra_community';
type PresetKey =
  | 'standard'
  | 'prepaid'
  | 'kleinunternehmer'
  | 'reverseCharge'
  | 'intraCommunity'
  | 'credit'
  | 'correction';

interface FormState {
  invoiceNumber: string;
  docType: '380' | '381' | '384';
  taxRegime: TaxRegimeValue;
  vatExemptionReason: string;
  creditNoteFor: string;
  issueDateIso: string;
  paymentTermsDays: string;
  skontoDays: string;
  skontoPercent: string;
  poNumber: string;
  buyerReference: string;
  currency: string;
  prepaidEur: string;
  sellerName: string;
  sellerVatId: string;
  sellerTaxNumber: string;
  sellerIban: string;
  sellerContactName: string;
  sellerContactPhone: string;
  sellerEmail: string;
  sellerStreet: string;
  sellerPostalCode: string;
  sellerCity: string;
  sellerCountry: string;
  buyerName: string;
  buyerVatId: string;
  buyerEmail: string;
  buyerStreet: string;
  buyerPostalCode: string;
  buyerCity: string;
  buyerCountry: string;
  lines: LineItemDraft[];
}

const SELLER_STORAGE_KEY = 'openpo_saved_seller_profile_v1';

const PRESETS: Record<PresetKey, FormState> = {
  standard: {
    invoiceNumber: 'MUSTER-001',
    docType: '380',
    taxRegime: 'standard',
    vatExemptionReason: '',
    creditNoteFor: '',
    issueDateIso: '2027-01-15',
    paymentTermsDays: '30',
    skontoDays: '10',
    skontoPercent: '2.00',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerVatId: '',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lines: [
      {
        description: 'Wartung & Einrichtung (Standardposition)',
        qty: '1',
        unitPriceEur: '100.00',
        vatPct: '19',
        uomCode: 'C62',
      },
    ],
  },
  prepaid: {
    invoiceNumber: 'MUSTER-002',
    docType: '380',
    taxRegime: 'standard',
    vatExemptionReason: '',
    creditNoteFor: '',
    issueDateIso: '2027-01-18',
    paymentTermsDays: '14',
    skontoDays: '',
    skontoPercent: '',
    poNumber: 'PO-2027-002',
    buyerReference: 'PO-2027-002',
    currency: 'EUR',
    prepaidEur: '100.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerVatId: '',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lines: [
      {
        description: 'Schlussrechnung nach Anzahlung (119 € − 100 € = 19 € offen)',
        qty: '1',
        unitPriceEur: '100.00',
        vatPct: '19',
        uomCode: 'C62',
      },
    ],
  },
  kleinunternehmer: {
    invoiceNumber: 'KU-2027-001',
    docType: '380',
    taxRegime: 'kleinunternehmer',
    vatExemptionReason: '',
    creditNoteFor: '',
    issueDateIso: '2027-01-19',
    paymentTermsDays: '14',
    skontoDays: '',
    skontoPercent: '',
    poNumber: '',
    buyerReference: 'KUNDEN-REF-01',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Studio Beispiel Design (Einzelunternehmen)',
    sellerVatId: '',
    sellerTaxNumber: '12/345/67890',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Alex Beispiel',
    sellerContactPhone: '+49 30 000001',
    sellerEmail: 'studio@example.test',
    sellerStreet: 'Atelierstr. 8',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerVatId: '',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lines: [
      {
        description: 'Konzeption & Gestaltung (Kleinunternehmer nach § 19 UStG)',
        qty: '5',
        unitPriceEur: '95.00',
        vatPct: '0',
        uomCode: 'HUR',
      },
    ],
  },
  reverseCharge: {
    invoiceNumber: 'RC-2027-001',
    docType: '380',
    taxRegime: 'reverse_charge',
    vatExemptionReason: '',
    creditNoteFor: '',
    issueDateIso: '2027-01-19',
    paymentTermsDays: '30',
    skontoDays: '',
    skontoPercent: '',
    poNumber: 'PO-EU-2027-09',
    buyerReference: 'PO-EU-2027-09',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Alpenwerk Handel GmbH',
    buyerVatId: 'ATU12345678',
    buyerEmail: 'ap@alpenwerk.example',
    buyerStreet: 'Ringstr. 14',
    buyerPostalCode: '1010',
    buyerCity: 'Wien',
    buyerCountry: 'AT',
    lines: [
      {
        description: 'IT-Beratung EU B2B (Reverse Charge § 13b UStG / VATEX-EU-AE)',
        qty: '1',
        unitPriceEur: '1200.00',
        vatPct: '0',
        uomCode: 'DAY',
      },
    ],
  },
  intraCommunity: {
    invoiceNumber: 'IC-2027-001',
    docType: '380',
    taxRegime: 'intra_community',
    vatExemptionReason: '',
    creditNoteFor: '',
    issueDateIso: '2027-01-19',
    paymentTermsDays: '30',
    skontoDays: '',
    skontoPercent: '',
    poNumber: 'PO-NL-2027-04',
    buyerReference: 'PO-NL-2027-04',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Delta Systems B.V.',
    buyerVatId: 'NL123456789B01',
    buyerEmail: 'ap@deltasystems.example',
    buyerStreet: 'Keizersgracht 420',
    buyerPostalCode: '1016 GC',
    buyerCity: 'Amsterdam',
    buyerCountry: 'NL',
    lines: [
      {
        description: 'Industriesteuerung Serie K (innergemeinschaftliche Lieferung § 4 Nr. 1b UStG)',
        qty: '4',
        unitPriceEur: '450.00',
        vatPct: '0',
        uomCode: 'C62',
      },
    ],
  },
  credit: {
    invoiceNumber: 'GS-001',
    docType: '381',
    taxRegime: 'standard',
    vatExemptionReason: '',
    creditNoteFor: 'MUSTER-001',
    issueDateIso: '2027-01-20',
    paymentTermsDays: '14',
    skontoDays: '',
    skontoPercent: '',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerVatId: '',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lines: [
      {
        description: 'Gutschrift / Korrektur zu Rechnung MUSTER-001',
        qty: '1',
        unitPriceEur: '20.00',
        vatPct: '19',
        uomCode: 'C62',
      },
    ],
  },
  correction: {
    invoiceNumber: 'KORR-001',
    docType: '384',
    taxRegime: 'standard',
    vatExemptionReason: '',
    creditNoteFor: 'MUSTER-001',
    issueDateIso: '2027-01-22',
    paymentTermsDays: '14',
    skontoDays: '',
    skontoPercent: '',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerTaxNumber: '',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerVatId: '',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lines: [
      {
        description: 'Rechnungskorrektur (Typ 384) zu MUSTER-001',
        qty: '1',
        unitPriceEur: '80.00',
        vatPct: '19',
        uomCode: 'C62',
      },
    ],
  },
};

function decimalToScaledString(raw: string, decimals: number): string {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return cleaned;
  const [whole, frac = ''] = cleaned.split('.');
  const padded = frac.slice(0, decimals).padEnd(decimals, '0');
  return BigInt(whole + padded).toString();
}

export function GenerateClient({ initialBrand }: { initialBrand: 'openbeleg' | 'openpo' }) {
  const [locale, setLocale] = useState<'en' | 'de'>('de');
  const [brand, setBrand] = useState<'openbeleg' | 'openpo'>(initialBrand);
  const [form, setForm] = useState<FormState>(PRESETS.prepaid);
  const [loading, setLoading] = useState(false);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [pdfReportBusy, setPdfReportBusy] = useState(false);
  const [sellerSavedNotice, setSellerSavedNotice] = useState<string | null>(null);
  const [hasSavedSeller, setHasSavedSeller] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hostname.toLowerCase();
      if (h === 'openbeleg.de' || h.endsWith('.openbeleg.de')) {
        setBrand('openbeleg');
      }
      const params = new URLSearchParams(window.location.search);
      const lang = params.get('lang');
      if (lang === 'en') setLocale('en');
      else if (lang === 'de') setLocale('de');

      const rawPreset = params.get('preset')?.trim();
      const presetAliases: Record<string, PresetKey> = {
        standard: 'standard',
        prepaid: 'prepaid',
        kleinunternehmer: 'kleinunternehmer',
        reverseCharge: 'reverseCharge',
        'reverse-charge': 'reverseCharge',
        reverse_charge: 'reverseCharge',
        intraCommunity: 'intraCommunity',
        'intra-community': 'intraCommunity',
        intra_community: 'intraCommunity',
        'eu-lieferung': 'intraCommunity',
        credit: 'credit',
        correction: 'correction',
      };
      const matchedPreset = rawPreset ? presetAliases[rawPreset] : undefined;
      if (matchedPreset) {
        setForm(PRESETS[matchedPreset]);
      }

      try {
        const raw = window.localStorage.getItem(SELLER_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<FormState>;
          setHasSavedSeller(true);
          if (!matchedPreset) {
            setForm((prev) => ({
              ...prev,
              ...(saved.sellerName ? { sellerName: saved.sellerName } : {}),
              ...(saved.sellerVatId !== undefined ? { sellerVatId: saved.sellerVatId } : {}),
              ...(saved.sellerTaxNumber !== undefined ? { sellerTaxNumber: saved.sellerTaxNumber } : {}),
              ...(saved.sellerIban ? { sellerIban: saved.sellerIban } : {}),
              ...(saved.sellerContactName ? { sellerContactName: saved.sellerContactName } : {}),
              ...(saved.sellerContactPhone ? { sellerContactPhone: saved.sellerContactPhone } : {}),
              ...(saved.sellerEmail ? { sellerEmail: saved.sellerEmail } : {}),
              ...(saved.sellerStreet ? { sellerStreet: saved.sellerStreet } : {}),
              ...(saved.sellerPostalCode ? { sellerPostalCode: saved.sellerPostalCode } : {}),
              ...(saved.sellerCity ? { sellerCity: saved.sellerCity } : {}),
              ...(saved.sellerCountry ? { sellerCountry: saved.sellerCountry } : {}),
            }));
          }
        }
      } catch {
        // Ignore unavailable or malformed localStorage
      }
    }
  }, []);

  const de = locale === 'de';
  const isBeleg = brand === 'openbeleg';
  const brandName = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const criteriaHref = isBeleg ? '/kriterien' : de ? '/trust?lang=de' : '/trust';
  const verifyDisplay = isBeleg ? 'openbeleg.de/verify' : 'openpo.dev/verify';
  const xmlHash = result?.xmlSha256 ?? result?.receipt?.document.embeddedXmlSha256 ?? result?.receipt?.document.fileSha256;
  const receiptQuery = result?.receipt ? `&receipt=${encodeURIComponent(result.receipt.receiptId)}` : '';
  const verifyHref = `/verify?lang=${locale}${receiptQuery}${xmlHash ? `#sha256=${xmlHash}` : ''}`;

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateLine(index: number, patch: Partial<LineItemDraft>) {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line, idx) => (idx === index ? { ...line, ...patch } : line)),
    }));
  }

  function handleTaxRegimeChange(next: TaxRegimeValue) {
    setForm((prev) => ({
      ...prev,
      taxRegime: next,
      lines: prev.lines.map((line) => ({
        ...line,
        vatPct:
          next === 'standard'
            ? line.vatPct === '0' && prev.taxRegime !== 'standard'
              ? '19'
              : line.vatPct
            : '0',
      })),
    }));
  }

  function addLine() {
    setForm((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        {
          description: '',
          qty: '1',
          unitPriceEur: '0.00',
          vatPct: prev.taxRegime === 'standard' ? '19' : '0',
          uomCode: 'C62',
        },
      ],
    }));
  }

  function removeLine(index: number) {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.length > 1 ? prev.lines.filter((_, idx) => idx !== index) : prev.lines,
    }));
  }

  function saveSellerLocally() {
    if (typeof window === 'undefined') return;
    const profile = {
      sellerName: form.sellerName,
      sellerVatId: form.sellerVatId,
      sellerTaxNumber: form.sellerTaxNumber,
      sellerIban: form.sellerIban,
      sellerContactName: form.sellerContactName,
      sellerContactPhone: form.sellerContactPhone,
      sellerEmail: form.sellerEmail,
      sellerStreet: form.sellerStreet,
      sellerPostalCode: form.sellerPostalCode,
      sellerCity: form.sellerCity,
      sellerCountry: form.sellerCountry,
    };
    window.localStorage.setItem(SELLER_STORAGE_KEY, JSON.stringify(profile));
    setHasSavedSeller(true);
    setSellerSavedNotice(de ? 'Nur lokal in diesem Browser gespeichert ✓' : 'Saved locally in this browser ✓');
    setTimeout(() => setSellerSavedNotice(null), 2500);
  }

  function clearSavedSeller() {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(SELLER_STORAGE_KEY);
    setHasSavedSeller(false);
    setSellerSavedNotice(de ? 'Gespeicherter Absender entfernt' : 'Saved seller cleared');
    setTimeout(() => setSellerSavedNotice(null), 2000);
  }

  function buildPayload(state: FormState) {
    const rawSkontoDays = state.skontoDays.trim();
    const rawSkontoPct = state.skontoPercent.trim().replace(',', '.');
    return {
      invoiceNumber: state.invoiceNumber,
      documentType: state.docType,
      taxRegime: state.taxRegime,
      vatExemptionReason: state.vatExemptionReason.trim() || undefined,
      issueDateIso: state.issueDateIso,
      paymentTermsDays: Number(state.paymentTermsDays) || 30,
      ...(rawSkontoDays || rawSkontoPct
        ? {
            skontoDays: rawSkontoDays ? Number(rawSkontoDays) : undefined,
            skontoPercent: rawSkontoPct ? Number(rawSkontoPct) : undefined,
          }
        : {}),
      poNumber: state.poNumber.trim() || undefined,
      buyerReference: state.buyerReference.trim() || undefined,
      currency: state.currency.trim().toUpperCase() || 'EUR',
      prepaidMinor: state.docType === '381' ? '0' : decimalToScaledString(state.prepaidEur || '0', 2),
      precedingInvoiceNumber: state.docType === '381' || state.docType === '384' ? state.creditNoteFor : undefined,
      sellerName: state.sellerName,
      sellerVatId: state.sellerVatId.trim() || undefined,
      sellerTaxNumber: state.sellerTaxNumber.trim() || undefined,
      sellerIban: state.sellerIban,
      sellerContactName: state.sellerContactName,
      sellerContactPhone: state.sellerContactPhone,
      sellerEmail: state.sellerEmail,
      sellerAddress: {
        street: state.sellerStreet,
        postalCode: state.sellerPostalCode,
        city: state.sellerCity,
        countryCode: state.sellerCountry,
      },
      buyerName: state.buyerName,
      buyerVatId: state.buyerVatId.trim() || undefined,
      buyerEmail: state.buyerEmail,
      buyerAddress: {
        street: state.buyerStreet,
        postalCode: state.buyerPostalCode,
        city: state.buyerCity,
        countryCode: state.buyerCountry,
      },
      lines: state.lines.map((line, idx) => ({
        poLineNumber: state.poNumber.trim() ? idx + 1 : undefined,
        description: line.description,
        qtyMicro: decimalToScaledString(line.qty || '0', 6),
        unitPriceMinor: decimalToScaledString(line.unitPriceEur || '0', 2),
        vatRateBps: Math.round((Number(line.vatPct.replace(',', '.')) || 0) * 100),
        uomCode: line.uomCode,
      })),
    };
  }

  async function submitForm(state: FormState) {
    setLoading(true);
    setIssues([]);
    setErrorMsg(null);
    setResult(null);
    setCopied(false);

    const payload = buildPayload(state);

    try {
      const res = await fetch('/api/generate-xrechnung', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.issues)) setIssues(data.issues as FieldIssue[]);
        else setErrorMsg(data.code || data.error || 'GENERATION_FAILED');
      } else {
        setResult(data as GeneratedResponse);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  function handlePreset(kind: PresetKey) {
    const next = PRESETS[kind];
    setForm(next);
    void submitForm(next);
  }

  function downloadReceiptJson() {
    if (!result?.receipt) return;
    const blob = new Blob([JSON.stringify(result.receipt, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.receipt.receiptId}-receipt.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadVerificationReportPdf() {
    if (!result?.receipt) return;
    setPdfReportBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/receipt-pdf', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          receipt: result.receipt,
          checks: result.inspection.checks,
          locale,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.reason || data.error || 'RECEIPT_PDF_FAILED');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${result.receipt.receiptId}-pruefbericht.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setPdfReportBusy(false);
    }
  }

  async function downloadZugferdPdf() {
    setLoading(true);
    setErrorMsg(null);
    setIssues([]);
    try {
      const res = await fetch('/api/generate-xrechnung', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...buildPayload(form), format: 'zugferd_pdf', locale }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data.issues)) setIssues(data.issues as FieldIssue[]);
        else setErrorMsg(data.code || data.error || 'PDF_GENERATION_FAILED');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${form.invoiceNumber.trim().replace(/[^A-Za-z0-9._-]+/g, '_') || 'invoice'}-zugferd.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitForm(form);
  }

  function downloadXml() {
    if (!result) return;
    const blob = new Blob([result.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyXml() {
    if (!result) return;
    await navigator.clipboard.writeText(result.xml);
    setCopied(true);
  }

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />
      <main className="mx-auto max-w-5xl space-y-8 px-5 py-10 sm:px-8">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
              {de ? 'XRechnung 3.0 erstellen & prüfen' : 'Create & verify an XRechnung 3.0'}
            </h1>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setLocale('de')}
                className={`rounded border px-2.5 py-1 ${de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                DE
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                className={`rounded border px-2.5 py-1 ${!de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                EN
              </button>
            </div>
          </div>
          <p className="max-w-3xl text-sm leading-relaxed text-neutral-600">
            {de
              ? 'Erzeuge eine strukturierte XRechnung 3.0 (CII-XML) oder ein lesbares ZUGFeRD-Hybrid-PDF für Standardrechnungen (380), Schlussrechnungen mit Anzahlung (BT-113/BT-115), Gutschriften (381) oder Rechnungskorrekturen (384). Fehlende Pflichtfelder werden direkt auf das Eingabefeld zurückgeführt. Nichts wird gespeichert.'
              : 'Generate structured XRechnung 3.0 CII XML or a readable ZUGFeRD Hybrid PDF for standard invoices (380), final invoices after prepayment (BT-113/BT-115), credit notes (381), or corrected invoices (384). Missing mandatory fields map directly back to the exact input field. Nothing is stored.'}
          </p>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-xs text-neutral-800">
            <a href={criteriaHref} className="shrink-0">
              <img
                src={`/api/badge?style=seal&v=2&lang=${locale}&brand=${brand}`}
                alt={`${brandName} · EN 16931`}
                width={68}
                height={68}
              />
            </a>
            <p className="flex-1 leading-relaxed">
              {de
                ? `Neben dem goldenen ${brandName}-Siegel steht die vollständige SHA-256-Prüfsumme der eingebetteten XML-Datei. Empfänger können sie unter ${verifyDisplay} abgleichen. `
                : `The gold ${brandName} seal appears alongside the full SHA-256 hash of the embedded XML. Recipients can compare it at ${verifyDisplay}. `}
              <a href={criteriaHref} className="font-semibold text-emerald-800 underline">
                {de ? 'Prüfkriterien & White-Label →' : 'Criteria & white-label →'}
              </a>
            </p>
          </div>
        </header>

        {/* 1-Click Presets */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              {de ? 'Fertige Musterfälle (1 Klick)' : '1-click presets'}
            </h2>
            <span className="font-mono text-xs text-neutral-500">
              {de ? 'Fiktive Musterdaten · sofort herunterladbar' : 'Fictional sample records · instant XML download'}
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('standard')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Standardrechnung (380)' : 'Standard invoice (380)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'MUSTER-001 · 19 % USt · Skonto BR-DE-18' : 'MUSTER-001 · 19% VAT · BR-DE-18 Skonto'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('prepaid')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Mit Anzahlung (BT-113/115)' : 'After prepayment (BT-113/115)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'MUSTER-002 · 119 € brutto − 100 € bezahlt = 19 € offen' : 'MUSTER-002 · €119 gross − €100 paid = €19 due'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('kleinunternehmer')}
              className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-emerald-950">
                {de ? 'Kleinunternehmer (§ 19 UStG)' : 'Small business (§ 19 UStG · Cat. E)'}
              </div>
              <div className="mt-1 text-xs text-emerald-900/80">
                {de ? 'KU-2027-001 · 0 % USt (Kat. E) · Steuernr. BT-32' : 'KU-2027-001 · 0% VAT (Cat. E) · Tax No. BT-32'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('reverseCharge')}
              className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-emerald-950">
                {de ? 'Reverse Charge (§ 13b UStG)' : 'Reverse Charge (§ 13b UStG · AE)'}
              </div>
              <div className="mt-1 text-xs text-emerald-900/80">
                {de ? 'RC-2027-001 · EU B2B · VATEX-EU-AE + BT-48' : 'RC-2027-001 · EU B2B · VATEX-EU-AE + BT-48'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('intraCommunity')}
              className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-emerald-950">
                {de ? 'EU-Warenlieferung (§ 4 Nr. 1b)' : 'EU Intra-Community (Cat. K)'}
              </div>
              <div className="mt-1 text-xs text-emerald-900/80">
                {de ? 'IC-2027-001 · 0 % USt (Kat. K) · VATEX-EU-IC' : 'IC-2027-001 · 0% VAT (Cat. K) · VATEX-EU-IC'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('credit')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Gutschrift (381)' : 'Credit note (381)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'GS-001 · 23,80 € · Bezug MUSTER-001 (BT-25)' : 'GS-001 · €23.80 · Ref MUSTER-001 (BT-25)'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('correction')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Rechnungskorrektur (384)' : 'Corrected invoice (384)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'KORR-001 · 95,20 € · Bezug MUSTER-001 (BT-25)' : 'KORR-001 · €95.20 · Ref MUSTER-001 (BT-25)'}
              </div>
            </button>
          </div>
        </section>

        {/* Validation Issues */}
        {issues.length > 0 && (
          <section className="rounded-xl border border-red-300 bg-red-50 p-5">
            <h2 className="text-sm font-semibold text-red-900">
              {de ? `${issues.length} Pflichtfeld(er) prüfen:` : `Fix ${issues.length} field issue(s):`}
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-red-950">
              {issues.map((issue, i) => (
                <li key={`${issue.field}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-red-200 pt-2">
                  <span>
                    <strong className="font-mono">{issue.field}</strong> — {de ? issue.messageDe : issue.message}
                  </span>
                  <span className="font-mono text-[11px] text-red-700">
                    {issue.btCode} · {issue.rule}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 font-mono text-xs text-red-900">
            {errorMsg}
          </div>
        )}

        {/* Result Card */}
        {result && (
          <section className="space-y-4 rounded-xl border border-emerald-300 bg-emerald-50/70 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="font-mono text-xs uppercase text-emerald-800">
                  {result.filename} · BT-3 {result.invoiceTypeCode} · {result.inspection.verdict}
                </div>
                <h2 className="mt-1 text-xl font-bold text-emerald-950">
                  {de
                    ? `XRechnung 3.0 erzeugt · Zahlbetrag ${result.totals.duePayableFormatted} ${form.currency}`
                    : `XRechnung 3.0 ready · Amount due ${result.totals.duePayableFormatted} ${form.currency}`}
                </h2>
                <p className="mt-1 text-xs text-emerald-900">
                  {de
                    ? `Netto ${result.totals.netFormatted} · USt ${result.totals.vatFormatted} · Brutto ${result.totals.grossFormatted} · Anzahlung ${result.totals.prepaidFormatted}`
                    : `Net ${result.totals.netFormatted} · VAT ${result.totals.vatFormatted} · Gross ${result.totals.grossFormatted} · Prepaid ${result.totals.prepaidFormatted}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={downloadXml}
                  className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
                >
                  {de ? 'XML herunterladen' : 'Download XML'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={downloadZugferdPdf}
                  className="rounded-lg bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-60"
                >
                  {de ? 'ZUGFeRD-PDF herunterladen' : 'Download ZUGFeRD PDF'}
                </button>
                <button
                  type="button"
                  onClick={copyXml}
                  className="rounded-lg border border-emerald-800 bg-white px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                >
                  {copied ? (de ? 'Kopiert' : 'Copied') : de ? 'XML kopieren' : 'Copy XML'}
                </button>
              </div>
            </div>
            <p className="text-xs text-emerald-900/80">
              {de
                ? `Direkt über den ${brandName}-Eingangsparser rückgeprüft (Syntax, Adresspflichtfelder und BigInt-Summen). Für verbindliche B2G-Freigaben zusätzlich mit dem offiziellen KoSIT-Validator und im Empfängersystem testen.`
                : `Round-trip verified by ${brandName} parser (syntax, mandatory postal fields, and exact BigInt math). Run the official KoSIT validator and receiver import test before formal B2G submissions.`}
            </p>
            {result.receipt && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300/80 bg-white px-4 py-3 text-xs">
                <div className="min-w-0 max-w-full space-y-0.5 break-all">
                  <div className="font-mono text-[11px] font-bold uppercase text-emerald-900">
                    {de ? 'Signierter Ed25519-Prüfnachweis' : 'Signed Ed25519 Verification Receipt'} ·{' '}
                    {result.receipt.receiptId}
                  </div>
                  <div className="font-mono text-[11px] text-neutral-600">
                    Key ID: {result.receipt.signature.kid}
                    <div>XML SHA-256: <strong className="select-all">{xmlHash}</strong></div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={pdfReportBusy}
                    onClick={downloadVerificationReportPdf}
                    className="rounded-md bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {pdfReportBusy
                      ? de ? 'Erzeuge PDF…' : 'Rendering PDF…'
                      : de ? 'PDF-Prüfbericht mit QR-Code ↓' : 'PDF Report with QR Code ↓'}
                  </button>
                  <button
                    type="button"
                    onClick={downloadReceiptJson}
                    className="rounded-md border border-emerald-800/30 bg-emerald-50 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    {de ? 'Prüfnachweis (.json) ↓' : 'Receipt (.json) ↓'}
                  </button>
                  <a
                    href={verifyHref}
                    className="font-semibold text-emerald-800 underline"
                  >
                    {de ? 'Auf /verify öffnen →' : 'Open on /verify →'}
                  </a>
                </div>
              </div>
            )}
            {!result.receipt && xmlHash && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white/80 px-3 py-2 text-xs">
                <span className="min-w-0 max-w-full font-mono text-[11px] text-neutral-700">
                  XML SHA-256: <strong className="select-all break-all">{xmlHash}</strong>
                </span>
                <a
                  href={verifyHref}
                  className="font-semibold text-emerald-800 underline"
                >
                  {de ? 'Empfänger-Prüflink (/verify) öffnen →' : 'Open recipient verify link (/verify) →'}
                </a>
              </div>
            )}
            <details className="rounded-lg border border-emerald-200 bg-white p-3">
              <summary className="cursor-pointer font-mono text-xs font-semibold text-neutral-700">
                {de ? 'Erzeugtes CII-XML anzeigen' : 'Inspect generated CII XML'}
              </summary>
              <pre className="mt-3 max-h-80 overflow-auto rounded bg-neutral-950 p-3 font-mono text-[11px] text-neutral-100">
                {result.xml}
              </pre>
            </details>
          </section>
        )}

        {/* Editable Form */}
        <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
            {de ? 'Rechnungsdaten anpassen' : 'Edit invoice fields'}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Rechnungsnummer (BT-1)' : 'Invoice # (BT-1)'}</span>
              <input value={form.invoiceNumber} onChange={(e) => updateField('invoiceNumber', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Belegart (BT-3)' : 'Document type (BT-3)'}</span>
              <select value={form.docType} onChange={(e) => updateField('docType', e.target.value as '380' | '381' | '384')} className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-xs">
                <option value="380">{de ? '380 · Rechnung' : '380 · Commercial invoice'}</option>
                <option value="381">{de ? '381 · Gutschrift' : '381 · Credit note'}</option>
                <option value="384">{de ? '384 · Rechnungskorrektur' : '384 · Corrected invoice'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Steuerregelung (BT-118)' : 'Tax regime (BT-118)'}</span>
              <select
                value={form.taxRegime}
                onChange={(e) => handleTaxRegimeChange(e.target.value as TaxRegimeValue)}
                className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-xs"
              >
                <option value="standard">{de ? 'Regelbesteuerung (19 % / 7 %)' : 'Standard VAT (S / Z)'}</option>
                <option value="kleinunternehmer">{de ? 'Kleinunternehmer (§ 19 UStG · Kat. E)' : 'Small business (§ 19 UStG · Cat. E)'}</option>
                <option value="reverse_charge">{de ? 'Reverse Charge (§ 13b UStG · Kat. AE)' : 'Reverse Charge (§ 13b UStG · Cat. AE)'}</option>
                <option value="intra_community">{de ? 'Innergem. Lieferung (§ 4 Nr. 1b · Kat. K)' : 'EU Intra-Community Supply (Cat. K)'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Datum (BT-2)' : 'Issue date (BT-2)'}</span>
              <input value={form.issueDateIso} onChange={(e) => updateField('issueDateIso', e.target.value)} placeholder="2027-01-15" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">
                {form.docType === '381' || form.docType === '384'
                  ? de ? 'Bezugsrechnung (BT-25)' : 'Original invoice (BT-25)'
                  : de ? 'Anzahlung in EUR (BT-113)' : 'Prepaid EUR (BT-113)'}
              </span>
              {form.docType === '381' || form.docType === '384' ? (
                <input value={form.creditNoteFor} onChange={(e) => updateField('creditNoteFor', e.target.value)} placeholder="MUSTER-001" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              ) : (
                <input value={form.prepaidEur} onChange={(e) => updateField('prepaidEur', e.target.value)} placeholder="0.00" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              )}
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Käuferreferenz / Leitweg-ID (BT-10)' : 'Buyer reference / Leitweg-ID (BT-10)'}</span>
              <input value={form.buyerReference} onChange={(e) => updateField('buyerReference', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Bestellnummer (BT-13, optional)' : 'Purchase order (BT-13, optional)'}</span>
              <input value={form.poNumber} onChange={(e) => updateField('poNumber', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Zahlungsziel (Tage)' : 'Payment terms (days)'}</span>
              <input value={form.paymentTermsDays} onChange={(e) => updateField('paymentTermsDays', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Skonto-Frist (Tage, optional)' : 'Skonto window (days, opt.)'}</span>
              <input value={form.skontoDays} onChange={(e) => updateField('skontoDays', e.target.value)} placeholder="10" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Skonto % (BR-DE-18, optional)' : 'Skonto % (BR-DE-18, opt.)'}</span>
              <input value={form.skontoPercent} onChange={(e) => updateField('skontoPercent', e.target.value)} placeholder="2.00" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
          </div>

          <div className="grid gap-6 border-t pt-5 md:grid-cols-2">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                  {de ? 'Verkäufer (BG-4 / BR-DE-2)' : 'Seller (BG-4 / BR-DE-2)'}
                </h3>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={saveSellerLocally}
                    className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-900 hover:bg-emerald-100"
                  >
                    {de ? 'Absender lokal merken' : 'Remember seller locally'}
                  </button>
                  {hasSavedSeller && (
                    <button
                      type="button"
                      onClick={clearSavedSeller}
                      className="text-neutral-500 underline hover:text-neutral-800"
                    >
                      {de ? 'Löschen' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>
              {sellerSavedNotice && (
                <p className="text-[11px] font-medium text-emerald-800">{sellerSavedNotice}</p>
              )}
              <input value={form.sellerName} onChange={(e) => updateField('sellerName', e.target.value)} placeholder={de ? 'Firmenname' : 'Company name'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input value={form.sellerVatId} onChange={(e) => updateField('sellerVatId', e.target.value)} placeholder={de ? 'USt-IdNr. (BT-31, DE…)' : 'VAT ID (BT-31, DE…)'} className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.sellerTaxNumber} onChange={(e) => updateField('sellerTaxNumber', e.target.value)} placeholder={de ? 'Steuernr. (BT-32, § 19 UStG)' : 'Tax No. (BT-32, opt.)'} className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
              <input value={form.sellerIban} onChange={(e) => updateField('sellerIban', e.target.value)} placeholder="IBAN (BT-84)" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input value={form.sellerContactName} onChange={(e) => updateField('sellerContactName', e.target.value)} placeholder={de ? 'Kontaktname' : 'Contact name'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.sellerContactPhone} onChange={(e) => updateField('sellerContactPhone', e.target.value)} placeholder={de ? 'Telefon' : 'Phone'} className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
              <input value={form.sellerEmail} onChange={(e) => updateField('sellerEmail', e.target.value)} placeholder="E-Mail (BT-34)" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              <input value={form.sellerStreet} onChange={(e) => updateField('sellerStreet', e.target.value)} placeholder={de ? 'Straße' : 'Street'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-3 gap-2">
                <input value={form.sellerPostalCode} onChange={(e) => updateField('sellerPostalCode', e.target.value)} placeholder="PLZ" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.sellerCity} onChange={(e) => updateField('sellerCity', e.target.value)} placeholder={de ? 'Ort' : 'City'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.sellerCountry} onChange={(e) => updateField('sellerCountry', e.target.value)} placeholder="DE" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {de ? 'Käufer (BG-7)' : 'Buyer (BG-7)'}
              </h3>
              <input value={form.buyerName} onChange={(e) => updateField('buyerName', e.target.value)} placeholder={de ? 'Firmenname' : 'Company name'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input value={form.buyerEmail} onChange={(e) => updateField('buyerEmail', e.target.value)} placeholder="E-Mail (BT-49)" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.buyerVatId} onChange={(e) => updateField('buyerVatId', e.target.value)} placeholder={de ? 'Käufer USt-IdNr. (BT-48, § 13b)' : 'Buyer VAT ID (BT-48, opt.)'} className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
              <input value={form.buyerStreet} onChange={(e) => updateField('buyerStreet', e.target.value)} placeholder={de ? 'Straße' : 'Street'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-3 gap-2">
                <input value={form.buyerPostalCode} onChange={(e) => updateField('buyerPostalCode', e.target.value)} placeholder="PLZ" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.buyerCity} onChange={(e) => updateField('buyerCity', e.target.value)} placeholder={de ? 'Ort' : 'City'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.buyerCountry} onChange={(e) => updateField('buyerCountry', e.target.value)} placeholder="DE" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {de ? `Rechnungspositionen (BG-25 · ${form.lines.length})` : `Invoice line items (BG-25 · ${form.lines.length})`}
              </h3>
              <button
                type="button"
                onClick={addLine}
                className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                {de ? '+ Position hinzufügen' : '+ Add line item'}
              </button>
            </div>
            <div className="space-y-3">
              {form.lines.map((line, idx) => (
                <div key={idx} className="grid gap-2 rounded-lg border border-neutral-200 bg-neutral-50/70 p-3 md:grid-cols-12">
                  <label className="space-y-1 md:col-span-5">
                    <span className="text-[11px] text-neutral-500">{de ? `Pos. ${idx + 1} · Beschreibung` : `Line ${idx + 1} · Description`}</span>
                    <input
                      value={line.description}
                      onChange={(e) => updateLine(idx, { description: e.target.value })}
                      placeholder={de ? 'Leistung / Artikel' : 'Service / item'}
                      className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </label>
                  <label className="space-y-1 md:col-span-2">
                    <span className="text-[11px] text-neutral-500">{de ? 'Menge' : 'Qty'}</span>
                    <input
                      value={line.qty}
                      onChange={(e) => updateLine(idx, { qty: e.target.value })}
                      className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 md:col-span-1">
                    <span className="text-[11px] text-neutral-500">{de ? 'Einh.' : 'Unit'}</span>
                    <select
                      value={line.uomCode}
                      onChange={(e) => updateLine(idx, { uomCode: e.target.value as 'C62' | 'HUR' | 'DAY' })}
                      className="w-full rounded-md border border-neutral-300 bg-white px-1.5 py-1.5 font-mono text-xs"
                    >
                      <option value="C62">Stk</option>
                      <option value="HUR">Std</option>
                      <option value="DAY">Tag</option>
                    </select>
                  </label>
                  <label className="space-y-1 md:col-span-2">
                    <span className="text-[11px] text-neutral-500">{de ? 'Einzelpreis €' : 'Unit €'}</span>
                    <input
                      value={line.unitPriceEur}
                      onChange={(e) => updateLine(idx, { unitPriceEur: e.target.value })}
                      className="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1 md:col-span-1">
                    <span className="text-[11px] text-neutral-500">{de ? 'USt' : 'VAT'}</span>
                    <select
                      value={line.vatPct}
                      onChange={(e) => updateLine(idx, { vatPct: e.target.value })}
                      className="w-full rounded-md border border-neutral-300 bg-white px-1.5 py-1.5 font-mono text-xs"
                    >
                      <option value="19">19%</option>
                      <option value="7">7%</option>
                      <option value="0">0%</option>
                    </select>
                  </label>
                  <div className="flex items-end justify-end md:col-span-1">
                    {form.lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        title={de ? 'Position entfernen' : 'Remove line'}
                        className="rounded border border-red-200 bg-white px-2 py-1.5 text-xs text-red-700 hover:bg-red-50"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-emerald-800 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {loading
                  ? de ? 'Erzeuge & prüfe…' : 'Generating & checking…'
                  : de ? 'XRechnung 3.0 erzeugen' : 'Generate XRechnung 3.0'}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={downloadZugferdPdf}
                className="rounded-lg bg-neutral-900 px-5 py-2.5 text-xs font-semibold text-amber-200 hover:bg-neutral-800 disabled:opacity-60"
              >
                {de ? 'Direkt als ZUGFeRD-PDF (mit Goldsiegel) ↓' : 'Download ZUGFeRD PDF (Golden Seal) ↓'}
              </button>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-neutral-600">
              <a href={de ? '/check?lang=de' : '/check'} className="font-semibold text-emerald-800 underline">
                {de ? 'Vorhandene Rechnung prüfen →' : 'Check an existing invoice →'}
              </a>
              <a href="/developers" className="font-semibold text-neutral-800 underline">
                {de ? 'Lokale Bibliothek & CLI →' : 'Local library & CLI →'}
              </a>
            </div>
          </div>
        </form>
      </main>
      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
