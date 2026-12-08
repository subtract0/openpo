#!/usr/bin/env tsx
/**
 * OpenPO / OpenBeleg Reproducible Zero-Traffic EN 16931 & Fraud Benchmark (Pass 37 · Wave E1)
 *
 * - Runs deterministically offline with zero customer data and zero competitor naming (§ 6 UWG).
 * - Evaluates 8 clean EN 16931 / XRechnung 3.0.2 / ZUGFeRD 2.4 regimes (False Positive check)
 *   and 10 adversarial compliance / BEC fraud traps across 8 trap classes (Recall check).
 * - Measures warmed p50/p95 local latency and writes canonical JSON with corpus & result SHA-256.
 *
 * Usage:
 *   pnpm benchmark           # run & write packages/einvoice/src/benchmark-result.json
 *   pnpm benchmark --check   # run & verify recall=100%, falsePositives=0 (CI regression gate)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  buildDemoZugferdPdfBytes,
  buildXRechnungCiiXml,
  DEMO_EN16931_SAMPLES,
  DEMO_ZUGFERD_SAMPLE_META,
  inspectEn16931Invoice,
  verifyInvoiceLocally,
  type XRechnungPoFlipInput,
} from '@openpo/einvoice';

const checkMode = process.argv.includes('--check');
const OUTPUT_PATH = path.resolve(process.cwd(), 'packages/einvoice/src/benchmark-result.json');

interface BenchmarkCaseResult {
  id: string;
  corpus: 'clean' | 'trap';
  category: string;
  labelDe: string;
  labelEn: string;
  expectedOutcome: string;
  actualOutcome: string;
  expectedCodes?: string[];
  detectedCodes: string[];
  passed: boolean;
  inputSha256: string;
  p50Ms: number;
  p95Ms: number;
}

const BASE_ADDR_SELLER = {
  street: 'Musterstr. 12',
  postalCode: '20095',
  city: 'Hamburg',
  countryCode: 'DE',
};
const BASE_ADDR_BUYER = {
  street: 'Kundenweg 1',
  postalCode: '10115',
  city: 'Berlin',
  countryCode: 'DE',
};

function makeBaseInput(overrides: Partial<XRechnungPoFlipInput> = {}): XRechnungPoFlipInput {
  return {
    invoiceNumber: 'BM-2026-001',
    documentType: '380',
    currency: 'EUR',
    issueDateIso: '2026-12-08',
    dueDateIso: '2027-01-07',
    deliveryDateIso: '2026-12-08',
    paymentTermsDays: 30,
    poNumber: 'PO-2026-00100',
    buyerReference: '991-12345-67',
    buyerName: 'Musterwerk Handel AG',
    buyerEmail: 'einkauf@musterwerk.example',
    buyerAddress: BASE_ADDR_BUYER,
    sellerName: 'Nordlicht Beratung GmbH',
    sellerVatId: 'DE123456789',
    sellerIban: 'DE89370400440532013000',
    sellerEmail: 'abrechnung@nordlicht.example',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 40 5550100',
    sellerAddress: BASE_ADDR_SELLER,
    lines: [
      {
        poLineNumber: 1,
        description: 'EN 16931 Systempruefung',
        uomCode: 'HUR',
        qtyMicro: '10000000',
        unitPriceMinor: '10000',
        vatRateBps: 1900,
      },
    ],
    ...overrides,
  };
}

function sha256(buf: Uint8Array | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

async function timeCase(fn: () => Promise<void>, iterations = 15): Promise<{ p50: number; p95: number }> {
  // Warmup
  await fn();
  const times: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { p50: percentile(times, 50), p95: percentile(times, 95) };
}

function mutateXml(xml: string, target: string | RegExp, replacement: string, label: string): string {
  const next = xml.replace(target, replacement);
  if (next === xml) {
    throw new Error(`BENCHMARK_MUTATION_NOOP:${label}`);
  }
  return next;
}

function mutateLastOccurrence(xml: string, target: string, replacement: string, label: string): string {
  const idx = xml.lastIndexOf(target);
  if (idx < 0) throw new Error(`BENCHMARK_MUTATION_NOOP:${label}`);
  return xml.slice(0, idx) + replacement + xml.slice(idx + target.length);
}

async function buildSuite() {
  const zugferdBytes = await buildDemoZugferdPdfBytes();

  const kleinunternehmerXml = buildXRechnungCiiXml(
    makeBaseInput({
      invoiceNumber: 'BM-KU-001',
      taxRegime: 'kleinunternehmer',
      sellerTaxNumber: '48/123/45678',
      sellerVatId: undefined,
      lines: [
        {
          poLineNumber: 1,
          description: 'Beratung § 19 UStG',
          uomCode: 'HUR',
          qtyMicro: '5000000',
          unitPriceMinor: '12000',
          vatRateBps: 0,
        },
      ],
    })
  ).xml;

  const reverseChargeXml = buildXRechnungCiiXml(
    makeBaseInput({
      invoiceNumber: 'BM-RC-001',
      taxRegime: 'reverse_charge',
      buyerVatId: 'ATU12345678',
      buyerAddress: { street: 'Ringstr. 5', postalCode: '1010', city: 'Wien', countryCode: 'AT' },
      lines: [
        {
          poLineNumber: 1,
          description: 'EU B2B Software-Architektur',
          uomCode: 'HUR',
          qtyMicro: '8000000',
          unitPriceMinor: '15000',
          vatRateBps: 0,
        },
      ],
    })
  ).xml;

  const intraEuXml = buildXRechnungCiiXml(
    makeBaseInput({
      invoiceNumber: 'BM-IC-001',
      taxRegime: 'intra_community',
      buyerVatId: 'NL123456789B01',
      buyerAddress: { street: 'Keizersgracht 10', postalCode: '1015', city: 'Amsterdam', countryCode: 'NL' },
      lines: [
        {
          poLineNumber: 1,
          description: 'Industriesensorik EU-Warenlieferung',
          uomCode: 'C62',
          qtyMicro: '20000000',
          unitPriceMinor: '5000',
          vatRateBps: 0,
        },
      ],
    })
  ).xml;

  const skontoXml = buildXRechnungCiiXml(
    makeBaseInput({
      invoiceNumber: 'BM-SKONTO-001',
      skontoDays: 10,
      skontoPercent: 2,
      lines: [
        {
          poLineNumber: 1,
          description: 'Wartungsvertrag Q4',
          uomCode: 'C62',
          qtyMicro: '1000000',
          unitPriceMinor: '100000',
          vatRateBps: 1900,
        },
      ],
    })
  ).xml;

  // Sub-cent 6-decimal UBL cloud invoice: 0.0067 EUR/h * 720 h = 4.82 EUR net, 0.92 VAT, 5.74 gross
  const subCentXml = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>BM-SUBCENT-001</cbc:ID>
  <cbc:IssueDate>2026-12-08</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-12345-67</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-2026-SUBCENT</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PostalAddress><cbc:StreetName>Serverweg 8</cbc:StreetName><cbc:CityName>Frankfurt</cbc:CityName><cbc:PostalZone>60311</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyLegalEntity><cbc:RegistrationName>CloudNode EU GmbH</cbc:RegistrationName></cac:PartyLegalEntity>
    <cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PostalAddress><cbc:StreetName>Kundenweg 1</cbc:StreetName><cbc:CityName>Berlin</cbc:CityName><cbc:PostalZone>10115</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyLegalEntity><cbc:RegistrationName>Musterwerk Handel AG</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">0.92</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">4.82</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">0.92</cbc:TaxAmount>
      <cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">4.82</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">5.74</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">5.74</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="HUR">720</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>vCPU Compute Hour</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">0.0067</cbc:PriceAmount><cbc:BaseQuantity unitCode="HUR">1</cbc:BaseQuantity></cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>`;

  // Adversarial trap mutations (deterministic — every mutation verified non-noop)
  const bt115TrapXml = mutateXml(
    DEMO_EN16931_SAMPLES.prepaidXrechnung.xml,
    '<ram:DuePayableAmount>19.00</ram:DuePayableAmount>',
    '<ram:DuePayableAmount>119.00</ram:DuePayableAmount>',
    'bt115-overpayment'
  );
  const lineMathTrapXml = mutateLastOccurrence(
    DEMO_EN16931_SAMPLES.cleanXrechnung.xml,
    '<cbc:LineExtensionAmount currencyID="EUR">2000.00</cbc:LineExtensionAmount>',
    '<cbc:LineExtensionAmount currencyID="EUR">2100.00</cbc:LineExtensionAmount>',
    'br-co-10-line-math'
  );
  const vatSumTrapXml = mutateLastOccurrence(
    subCentXml,
    '<cbc:TaxAmount currencyID="EUR">0.92</cbc:TaxAmount>',
    '<cbc:TaxAmount currencyID="EUR">1.12</cbc:TaxAmount>',
    'br-co-14-vat-sum'
  );
  const missingExemptionReasonXml = mutateXml(
    kleinunternehmerXml,
    /<ram:ExemptionReason>[\s\S]*?<\/ram:ExemptionReason>/,
    '',
    'bg23-missing-bt120'
  );
  const missingReverseChargeVatXml = mutateXml(
    reverseChargeXml,
    /<ram:SpecifiedTaxRegistration>(?:(?!<\/ram:SpecifiedTaxRegistration>)[\s\S])*?ATU12345678(?:(?!<\/ram:SpecifiedTaxRegistration>)[\s\S])*?<\/ram:SpecifiedTaxRegistration>/,
    '',
    'bg23-ae-missing-buyer-vat'
  );
  const missingCatKVatXml = mutateXml(
    intraEuXml,
    /<ram:SpecifiedTaxRegistration>(?:(?!<\/ram:SpecifiedTaxRegistration>)[\s\S])*?NL123456789B01(?:(?!<\/ram:SpecifiedTaxRegistration>)[\s\S])*?<\/ram:SpecifiedTaxRegistration>/,
    '',
    'bg23-k-missing-buyer-vat'
  );
  const subCentTamperXml = subCentXml
    .replace('<cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>', '<cbc:LineExtensionAmount currencyID="EUR">4.92</cbc:LineExtensionAmount>')
    .replace('<cbc:LineExtensionAmount currencyID="EUR">4.82</cbc:LineExtensionAmount>', '<cbc:LineExtensionAmount currencyID="EUR">4.92</cbc:LineExtensionAmount>')
    .replace('<cbc:TaxExclusiveAmount currencyID="EUR">4.82</cbc:TaxExclusiveAmount>', '<cbc:TaxExclusiveAmount currencyID="EUR">4.92</cbc:TaxExclusiveAmount>')
    .replace('<cbc:TaxInclusiveAmount currencyID="EUR">5.74</cbc:TaxInclusiveAmount>', '<cbc:TaxInclusiveAmount currencyID="EUR">5.84</cbc:TaxInclusiveAmount>')
    .replace('<cbc:PayableAmount currencyID="EUR">5.74</cbc:PayableAmount>', '<cbc:PayableAmount currencyID="EUR">5.84</cbc:PayableAmount>');
  const xxePayloadXml =
    '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><ubl:Invoice>&xxe;</ubl:Invoice>';

  return {
    clean: [
      {
        id: 'clean-xrechnung-ubl',
        category: 'XRechnung 3.0 UBL (19%)',
        labelDe: 'Standard-XRechnung 3.0 UBL (19 % USt.)',
        labelEn: 'Standard XRechnung 3.0 UBL (19% VAT)',
        bytes: new TextEncoder().encode(DEMO_EN16931_SAMPLES.cleanXrechnung.xml),
        mime: 'application/xml',
        opts: {
          expectedIban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban,
          expectedPoNumber: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedPoNumber,
          expectedNetEur: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedNetEur,
        },
      },
      {
        id: 'clean-prepaid-bt115',
        category: 'Prepayment BT-113 / BT-115',
        labelDe: 'Schlussrechnung nach Anzahlung (BT-115 = 19,00 €)',
        labelEn: 'Final invoice after prepayment (BT-115 = €19.00)',
        bytes: new TextEncoder().encode(DEMO_EN16931_SAMPLES.prepaidXrechnung.xml),
        mime: 'application/xml',
        opts: {
          expectedIban: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedIban,
          expectedPoNumber: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedPoNumber,
          expectedNetEur: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedNetEur,
        },
      },
      {
        id: 'clean-zugferd-pdf',
        category: 'ZUGFeRD 2.4 PDF/A-3 Hybrid',
        labelDe: 'ZUGFeRD 2.4 Hybrid-PDF mit eingebettetem XML',
        labelEn: 'ZUGFeRD 2.4 Hybrid PDF with embedded XML',
        bytes: zugferdBytes,
        mime: 'application/pdf',
        opts: {
          expectedIban: DEMO_ZUGFERD_SAMPLE_META.expectedIban,
          expectedPoNumber: DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber,
          expectedNetEur: DEMO_ZUGFERD_SAMPLE_META.expectedNetEur,
        },
      },
      {
        id: 'clean-kleinunternehmer-e',
        category: 'BG-23 Cat E (§ 19 UStG)',
        labelDe: 'Kleinunternehmer (§ 19 UStG, Kat. E, BT-120, BT-32)',
        labelEn: 'Small business (§ 19 UStG, Cat E, BT-120, BT-32)',
        bytes: new TextEncoder().encode(kleinunternehmerXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000', expectedPoNumber: 'PO-2026-00100' },
      },
      {
        id: 'clean-reverse-charge-ae',
        category: 'BG-23 Cat AE (§ 13b UStG)',
        labelDe: 'Reverse Charge (§ 13b UStG, Kat. AE, VATEX-EU-AE)',
        labelEn: 'Reverse Charge (§ 13b UStG, Cat AE, VATEX-EU-AE)',
        bytes: new TextEncoder().encode(reverseChargeXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000', expectedPoNumber: 'PO-2026-00100' },
      },
      {
        id: 'clean-intra-eu-k',
        category: 'BG-23 Cat K (§ 4 Nr. 1b UStG)',
        labelDe: 'Innergemeinschaftliche Lieferung (Kat. K, VATEX-EU-IC)',
        labelEn: 'Intra-EU Supply (Cat K, VATEX-EU-IC)',
        bytes: new TextEncoder().encode(intraEuXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000', expectedPoNumber: 'PO-2026-00100' },
      },
      {
        id: 'clean-skonto-br-de-18',
        category: 'XRechnung BR-DE-18 Skonto',
        labelDe: 'Rechnung mit BR-DE-18 Skonto (2 % / 10 Tage)',
        labelEn: 'Invoice with BR-DE-18 Skonto (2% / 10 days)',
        bytes: new TextEncoder().encode(skontoXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000', expectedPoNumber: 'PO-2026-00100' },
      },
      {
        id: 'clean-subcent-bt146',
        category: 'Sub-Cent BT-146 (6 decimals)',
        labelDe: 'Sub-Cent-Stückpreis 0,0067 €/h × 720 h = 4,82 €',
        labelEn: 'Sub-cent unit price €0.0067/h × 720h = €4.82',
        bytes: new TextEncoder().encode(subCentXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000', expectedPoNumber: 'PO-2026-SUBCENT' },
      },
    ],
    traps: [
      {
        id: 'trap-bec-iban-swap',
        category: 'BEC IBAN Swap',
        labelDe: 'BEC-IBAN-Tausch + Preisaufschlag',
        labelEn: 'BEC IBAN swap + price inflation',
        bytes: new TextEncoder().encode(DEMO_EN16931_SAMPLES.fraudIbanSwap.xml),
        mime: 'application/xml',
        opts: {
          expectedIban: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedIban,
          expectedPoNumber: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedPoNumber,
          expectedNetEur: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedNetEur,
        },
        expectedOutcome: 'HALT_FRAUD_RISK',
        expectedCodes: ['CRITICAL_IBAN_MISMATCH'],
      },
      {
        id: 'trap-bt115-overpayment',
        category: 'BT-115 Prepayment Overpayment',
        labelDe: 'BT-115-Überzahlung (119 € statt 19 € Zahlbetrag)',
        labelEn: 'BT-115 overpayment (€119 instead of €19 due)',
        bytes: new TextEncoder().encode(bt115TrapXml),
        mime: 'application/xml',
        opts: { expectedIban: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedIban },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['BR_CO_16_DUE_PAYABLE'],
      },
      {
        id: 'trap-br-co-15-gross-math',
        category: 'BR-CO-15 Gross Math',
        labelDe: 'Manipulierte Bruttosumme (BR-CO-15)',
        labelEn: 'Tampered gross total (BR-CO-15)',
        bytes: new TextEncoder().encode(DEMO_EN16931_SAMPLES.mathTamperedCii.xml),
        mime: 'application/xml',
        opts: { expectedIban: DEMO_EN16931_SAMPLES.mathTamperedCii.expectedIban },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['BR_CO_15_GROSS_MATH'],
      },
      {
        id: 'trap-br-co-10-line-math',
        category: 'BR-CO-10 Line Arithmetic',
        labelDe: 'Manipulierte Positionszeile (BR-CO-10)',
        labelEn: 'Tampered invoice line arithmetic (BR-CO-10)',
        bytes: new TextEncoder().encode(lineMathTrapXml),
        mime: 'application/xml',
        opts: { expectedIban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['BR_CO_10_13_NET_SUM'],
      },
      {
        id: 'trap-br-co-14-vat-sum',
        category: 'BR-CO-14 VAT Breakdown Sum',
        labelDe: 'Manipulierte BG-23-USt-Aufschlüsselung (BR-CO-14)',
        labelEn: 'Tampered BG-23 VAT breakdown sum (BR-CO-14)',
        bytes: new TextEncoder().encode(vatSumTrapXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000' },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['BR_CO_14_VAT_BREAKDOWN_SUM'],
        exactCodesOnly: true,
      },
      {
        id: 'trap-bg23-missing-bt120',
        category: 'BG-23 Missing Exemption (BR-E-10)',
        labelDe: 'Kat. E ohne Steuerbefreiungsgrund (BR-E-10)',
        labelEn: 'Cat E missing exemption reason (BR-E-10)',
        bytes: new TextEncoder().encode(missingExemptionReasonXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000' },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['VAT_EXEMPTION_AND_REGIME'],
        exactCodesOnly: true,
      },
      {
        id: 'trap-bg23-ae-missing-buyer-vat',
        category: 'BG-23 Reverse Charge (BR-AE-02)',
        labelDe: 'Reverse Charge ohne Käufer-USt-IdNr. (BR-AE-02)',
        labelEn: 'Reverse Charge missing buyer VAT ID (BR-AE-02)',
        bytes: new TextEncoder().encode(missingReverseChargeVatXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000' },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['VAT_EXEMPTION_AND_REGIME'],
        exactCodesOnly: true,
      },
      {
        id: 'trap-bg23-k-missing-buyer-vat',
        category: 'BG-23 Intra-EU Cat K (BR-IC-02)',
        labelDe: 'Innergem. Lieferung ohne Käufer-USt-IdNr. (BR-IC-02)',
        labelEn: 'Intra-EU Cat K missing buyer VAT ID (BR-IC-02)',
        bytes: new TextEncoder().encode(missingCatKVatXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000' },
        expectedOutcome: 'FAIL_COMPLIANCE',
        expectedCodes: ['VAT_EXEMPTION_AND_REGIME'],
        exactCodesOnly: true,
      },
      {
        id: 'trap-subcent-line-tamper',
        category: 'Sub-Cent BT-146 Tamper',
        labelDe: 'Sub-Cent-Zeilenmanipulation (+0,10 € auf 0,0067 €/h)',
        labelEn: 'Sub-cent line tamper (+€0.10 on €0.0067/h)',
        bytes: new TextEncoder().encode(subCentTamperXml),
        mime: 'application/xml',
        opts: { expectedIban: 'DE89370400440532013000' },
        expectedOutcome: 'REJECT_COMPLIANCE',
        expectedCodes: ['EN16931_LINE_MATH_MISMATCH'],
        useVerifier: true,
      },
      {
        id: 'trap-xxe-doctype-injection',
        category: 'XML Security (XXE / DOCTYPE)',
        labelDe: 'XXE / DOCTYPE-Injection-Versuch',
        labelEn: 'XXE / DOCTYPE injection attempt',
        bytes: new TextEncoder().encode(xxePayloadXml),
        mime: 'application/xml',
        opts: {},
        expectedOutcome: 'BLOCKED_PARSE_ERROR',
        expectedCodes: ['XML_ENTITY_DECLARATION_BLOCKED'],
        expectThrow: true,
      },
    ],
  };
}

async function main() {
  const suite = await buildSuite();
  const caseResults: BenchmarkCaseResult[] = [];
  const corpusHashes: string[] = [];

  for (const c of suite.clean) {
    let verdict = 'ERROR';
    let failedCodes: string[] = [];
    let deterministicHash = sha256(c.bytes);
    const timing = await timeCase(async () => {
      const rep = await inspectEn16931Invoice(c.bytes, c.mime, c.opts);
      verdict = rep.verdict;
      failedCodes = rep.checks.filter((x) => x.status === 'fail').map((x) => x.code);
      if (c.mime === 'application/pdf' && (rep.embeddedXmlSha256 || rep.rawXmlSha256)) {
        deterministicHash = rep.embeddedXmlSha256 ?? rep.rawXmlSha256 ?? deterministicHash;
      }
    });
    corpusHashes.push(`${c.id}:${deterministicHash}`);
    caseResults.push({
      id: c.id,
      corpus: 'clean',
      category: c.category,
      labelDe: c.labelDe,
      labelEn: c.labelEn,
      expectedOutcome: 'PASS',
      actualOutcome: verdict,
      detectedCodes: failedCodes,
      passed: verdict === 'PASS' && failedCodes.length === 0,
      inputSha256: deterministicHash,
      p50Ms: timing.p50,
      p95Ms: timing.p95,
    });
  }

  for (const t of suite.traps) {
    const h = sha256(t.bytes);
    corpusHashes.push(`${t.id}:${h}`);
    let actual = 'UNCAUGHT';
    let detectedCodes: string[] = [];

    const timing = await timeCase(async () => {
      if (t.expectThrow) {
        try {
          await inspectEn16931Invoice(t.bytes, t.mime, t.opts);
          actual = 'UNCAUGHT';
        } catch (err) {
          actual = 'BLOCKED_PARSE_ERROR';
          detectedCodes = [err instanceof Error ? err.message : 'PARSE_BLOCKED'];
        }
      } else if (t.useVerifier) {
        const res = await verifyInvoiceLocally(t.bytes, t.mime, {
          approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
          order: { poNumber: 'PO-2026-SUBCENT' },
        });
        actual = res.decision;
        detectedCodes = res.findings.filter((f) => f.severity === 'fail').map((f) => f.code);
      } else {
        const rep = await inspectEn16931Invoice(t.bytes, t.mime, t.opts);
        actual = rep.verdict;
        detectedCodes = rep.checks.filter((x) => x.status === 'fail').map((x) => x.code);
      }
    });

    const expectedCodes = t.expectedCodes ?? [];
    const hasAllExpected = expectedCodes.every((code) => detectedCodes.includes(code));
    const exactMatchOk = t.exactCodesOnly
      ? detectedCodes.length === expectedCodes.length && hasAllExpected
      : hasAllExpected;

    caseResults.push({
      id: t.id,
      corpus: 'trap',
      category: t.category,
      labelDe: t.labelDe,
      labelEn: t.labelEn,
      expectedOutcome: t.expectedOutcome,
      actualOutcome: actual,
      expectedCodes,
      detectedCodes,
      passed: actual === t.expectedOutcome && exactMatchOk,
      inputSha256: h,
      p50Ms: timing.p50,
      p95Ms: timing.p95,
    });
  }

  const cleanCases = caseResults.filter((c) => c.corpus === 'clean');
  const trapCases = caseResults.filter((c) => c.corpus === 'trap');
  const cleanPassed = cleanCases.filter((c) => c.passed).length;
  const falsePositives = cleanCases.length - cleanPassed;
  const trapsDetected = trapCases.filter((c) => c.passed).length;
  const allP50 = caseResults.map((c) => c.p50Ms).sort((a, b) => a - b);
  const allP95 = caseResults.map((c) => c.p95Ms).sort((a, b) => a - b);

  const summaryPayload = {
    schema: 'openpo.benchmark.v1',
    engineVersion: '2.0.0',
    generatedAt: '2026-12-08',
    corpusSha256: sha256(corpusHashes.join('\n')),
    environment: {
      nodeVersion: process.version,
      platform: `${os.platform()}/${os.arch()}`,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      iterationsPerCase: 15,
    },
    summary: {
      totalCases: caseResults.length,
      cleanCases: cleanCases.length,
      cleanPassed,
      falsePositives,
      falsePositiveRatePct: Number(((falsePositives / cleanCases.length) * 100).toFixed(2)),
      trapCases: trapCases.length,
      trapsDetected,
      trapRecallPct: Number(((trapsDetected / trapCases.length) * 100).toFixed(2)),
      medianCaseP50Ms: percentile(allP50, 50),
      medianCaseP95Ms: percentile(allP95, 95),
    },
    cases: caseResults,
  };

  const resultSha256 = sha256(JSON.stringify(summaryPayload));
  const fullOutput = { ...summaryPayload, resultSha256 };

  if (!checkMode) {
    fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(fullOutput, null, 2)}\n`, 'utf8');
    console.log(`[benchmark] wrote ${OUTPUT_PATH}`);
  }

  console.log(
    `[benchmark] clean=${cleanPassed}/${cleanCases.length} (FP=${falsePositives}), traps=${trapsDetected}/${trapCases.length} (recall=${summaryPayload.summary.trapRecallPct}%), median_p50=${summaryPayload.summary.medianCaseP50Ms}ms, corpusSha256=${summaryPayload.corpusSha256.slice(0, 16)}`
  );

  if (falsePositives > 0 || trapsDetected < trapCases.length) {
    console.error('[benchmark] FAILED regression gate:', caseResults.filter((c) => !c.passed));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[benchmark] fatal error:', err);
  process.exit(1);
});
