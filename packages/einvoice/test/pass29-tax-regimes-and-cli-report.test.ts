import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  buildOpenBelegJwks,
  buildXRechnungCiiXml,
  buildZugferdHybridPdf,
  DEFAULT_KLEINUNTERNEHMER_REASON,
  DEFAULT_REVERSE_CHARGE_REASON,
  inspectEn16931Invoice,
  signVerificationReceipt,
  validateXRechnungInput,
  type XRechnungPoFlipInput,
} from '../src/index';

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve(__dirname, '../dist/cli.js');

const BASE_ADDRESS = {
  street: 'Musterstr. 12',
  postalCode: '10115',
  city: 'Berlin',
  countryCode: 'DE',
};

describe('Pass 29 — German Tax Regimes (§ 19 UStG Kleinunternehmer & § 13b UStG Reverse Charge) + CLI render-report', () => {
  it('generates CII D16B-ordered Kleinunternehmer (§ 19 UStG) XML & ZUGFeRD PDF with Steuernummer (BT-32) and round-trips PASS', async () => {
    const input: XRechnungPoFlipInput = {
      invoiceNumber: 'KU-2027-042',
      taxRegime: 'kleinunternehmer',
      currency: 'EUR',
      issueDateIso: '2027-02-01',
      buyerReference: 'KUNDEN-REF-42',
      buyerName: 'Nordlicht Handel GmbH',
      buyerEmail: 'ap@nordlicht.example',
      buyerAddress: BASE_ADDRESS,
      sellerName: 'Studio Beispiel Design',
      // No sellerVatId — German Kleinunternehmer supplies Steuernummer (BT-32 / schemeID="FC")
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'studio@beispiel.example',
      sellerContactName: 'Alex Beispiel',
      sellerContactPhone: '+49 30 123456',
      sellerAddress: BASE_ADDRESS,
      lines: [
        {
          description: 'Webdesign & Umsetzung (§ 19 UStG)',
          uomCode: 'HUR',
          qtyMicro: '4000000',
          unitPriceMinor: '10000',
          // Omitting vatRateBps defaults to 0 for kleinunternehmer
        },
      ],
    };

    const built = buildXRechnungCiiXml(input);
    expect(built.taxRegime).toBe('kleinunternehmer');
    expect(built.totals.netFormatted).toBe('400.00');
    expect(built.totals.vatFormatted).toBe('0.00');
    expect(built.totals.grossFormatted).toBe('400.00');
    expect(built.totals.duePayableFormatted).toBe('400.00');

    // Exact UN/CEFACT CII D16B xsd:sequence inside header ApplicableTradeTax:
    // CalculatedAmount -> TypeCode -> ExemptionReason -> BasisAmount -> CategoryCode -> RateApplicablePercent
    const headerTaxMatch = built.xml.match(
      /<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:ApplicableTradeTax>([\s\S]*?)<\/ram:ApplicableTradeTax>/
    );
    expect(headerTaxMatch).not.toBeNull();
    const headerTax = headerTaxMatch![1];
    expect(headerTax).toContain('<ram:CategoryCode>E</ram:CategoryCode>');
    expect(headerTax).toContain(`<ram:ExemptionReason>${DEFAULT_KLEINUNTERNEHMER_REASON}</ram:ExemptionReason>`);
    expect(headerTax).not.toContain('ExemptionReasonCode');
    expect(headerTax.indexOf('<ram:TypeCode>')).toBeLessThan(headerTax.indexOf('<ram:ExemptionReason>'));
    expect(headerTax.indexOf('<ram:ExemptionReason>')).toBeLessThan(headerTax.indexOf('<ram:BasisAmount>'));
    expect(headerTax.indexOf('<ram:BasisAmount>')).toBeLessThan(headerTax.indexOf('<ram:CategoryCode>'));
    expect(headerTax.indexOf('<ram:CategoryCode>')).toBeLessThan(headerTax.indexOf('<ram:RateApplicablePercent>'));

    // Steuernummer emitted with schemeID="FC", no schemeID="VA"
    expect(built.xml).toContain('<ram:ID schemeID="FC">12/345/67890</ram:ID>');
    expect(built.xml).not.toContain('schemeID="VA"');

    // ZUGFeRD Hybrid PDF builds cleanly and passes full round-trip inspection
    const pdf = await buildZugferdHybridPdf(input, { locale: 'de', brand: 'openbeleg' });
    expect(Buffer.from(pdf.pdfBytes).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const report = await inspectEn16931Invoice(pdf.pdfBytes, 'application/pdf', {
      expectedIban: input.sellerIban,
    });
    expect(report.verdict).toBe('PASS');
    expect(report.totals.duePayableFormatted).toBe('400.00');

    // Guard: non-zero VAT or missing both VAT ID and Steuernummer rejected cleanly
    const badVat = validateXRechnungInput({
      ...input,
      lines: [{ description: 'Item', qtyMicro: '1000000', unitPriceMinor: '10000', vatRateBps: 1900 }],
    });
    expect(badVat.ok).toBe(false);
    expect(badVat.issues.some((i) => i.code.startsWith('KLEINUNTERNEHMER_REQUIRES_ZERO_VAT'))).toBe(true);

    const missingTaxId = validateXRechnungInput({ ...input, sellerTaxNumber: '', sellerVatId: '' });
    expect(missingTaxId.ok).toBe(false);
    expect(missingTaxId.issues.some((i) => i.code === 'MISSING_SELLER_TAX_IDENTIFIER')).toBe(true);
  });

  it('generates CII D16B-ordered Reverse Charge (§ 13b UStG) XML & PDF with Category AE, VATEX-EU-AE, and buyer VAT ID (BT-48)', async () => {
    const input: XRechnungPoFlipInput = {
      invoiceNumber: 'RC-2027-009',
      taxRegime: 'reverse_charge',
      currency: 'EUR',
      issueDateIso: '2027-02-02',
      poNumber: 'PO-EU-9',
      buyerReference: 'PO-EU-9',
      buyerName: 'Alpenwerk Handel GmbH',
      buyerVatId: 'ATU12345678',
      buyerEmail: 'ap@alpenwerk.example',
      buyerAddress: { street: 'Ringstr. 14', postalCode: '1010', city: 'Wien', countryCode: 'AT' },
      sellerName: 'Nordlicht Beratung GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'billing@nordlicht.example',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 987654',
      sellerAddress: BASE_ADDRESS,
      lines: [
        {
          description: 'EU B2B Software Engineering (§ 13b UStG)',
          uomCode: 'DAY',
          qtyMicro: '2000000',
          unitPriceMinor: '80000',
          vatRateBps: 0,
        },
      ],
    };

    const built = buildXRechnungCiiXml(input);
    expect(built.taxRegime).toBe('reverse_charge');
    expect(built.totals.duePayableFormatted).toBe('1600.00');

    const headerTaxMatch = built.xml.match(
      /<ram:ApplicableHeaderTradeSettlement>[\s\S]*?<ram:ApplicableTradeTax>([\s\S]*?)<\/ram:ApplicableTradeTax>/
    );
    const headerTax = headerTaxMatch![1];
    expect(headerTax).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
    expect(headerTax).toContain(`<ram:ExemptionReason>${DEFAULT_REVERSE_CHARGE_REASON}</ram:ExemptionReason>`);
    expect(headerTax).toContain('<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>');
    expect(headerTax.indexOf('<ram:ExemptionReason>')).toBeLessThan(headerTax.indexOf('<ram:BasisAmount>'));
    expect(headerTax.indexOf('<ram:CategoryCode>')).toBeLessThan(headerTax.indexOf('<ram:ExemptionReasonCode>'));
    expect(headerTax.indexOf('<ram:ExemptionReasonCode>')).toBeLessThan(
      headerTax.indexOf('<ram:RateApplicablePercent>')
    );

    // Buyer VAT ID emitted under BuyerTradeParty
    expect(built.xml).toContain('<ram:ID schemeID="VA">ATU12345678</ram:ID>');

    const pdf = await buildZugferdHybridPdf(input, { locale: 'de', brand: 'openbeleg' });
    const report = await inspectEn16931Invoice(pdf.pdfBytes, 'application/pdf', {
      expectedIban: input.sellerIban,
      expectedPoNumber: 'PO-EU-9',
    });
    expect(report.verdict).toBe('PASS');

    // Guard: missing buyerVatId fails BR-AE-02
    const noBuyerVat = validateXRechnungInput({ ...input, buyerVatId: '' });
    expect(noBuyerVat.ok).toBe(false);
    expect(noBuyerVat.issues.some((i) => i.code === 'MISSING_BUYER_VAT_ID')).toBe(true);
  });

  it('CLI render-report verifies Ed25519 signature before writing PDF, round-trips via verify-receipt, and refuses tampering', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'openbeleg-pass29-cli-'));
    try {
      const { privateKey } = crypto.generateKeyPairSync('ed25519');
      const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      const jwks = buildOpenBelegJwks(privPem, 'https://openbeleg.de');
      const jwksPath = path.join(tmpDir, 'jwks.json');
      await writeFile(jwksPath, JSON.stringify(jwks, null, 2), 'utf8');

      const built = buildXRechnungCiiXml({
        invoiceNumber: 'CLI-REP-001',
        taxRegime: 'kleinunternehmer',
        currency: 'EUR',
        buyerReference: 'REF-CLI',
        buyerName: 'Kunde GmbH',
        buyerEmail: 'ap@kunde.example',
        buyerAddress: BASE_ADDRESS,
        sellerName: 'Atelier Test',
        sellerTaxNumber: '12/345/67890',
        sellerIban: 'DE89370400440532013000',
        sellerEmail: 'info@atelier.example',
        sellerContactName: 'Team',
        sellerContactPhone: '+49 30 111111',
        sellerAddress: BASE_ADDRESS,
        lines: [{ description: 'Beratung', qtyMicro: '1000000', unitPriceMinor: '25000', vatRateBps: 0 }],
      });
      const inspection = await inspectEn16931Invoice(new TextEncoder().encode(built.xml), 'application/xml');
      const receipt = signVerificationReceipt(inspection, privPem, {
        brand: 'openbeleg',
        issuerBaseUrl: 'https://openbeleg.de',
      });

      // Envelope containing both receipt + checks
      const envelopePath = path.join(tmpDir, 'inspected.json');
      await writeFile(envelopePath, JSON.stringify({ receipt, checks: inspection.checks }, null, 2), 'utf8');

      // 1. Render verified PDF report locally via CLI
      const outPdf = path.join(tmpDir, 'pruefbericht.pdf');
      const { stdout: renderOut } = await execFileAsync(process.execPath, [
        CLI_PATH,
        'render-report',
        envelopePath,
        '--out',
        outPdf,
        '--jwks',
        jwksPath,
        '--lang',
        'de',
      ]);
      const renderJson = JSON.parse(renderOut) as { ok: boolean; receiptId: string; qrUrl: string };
      expect(renderJson.ok).toBe(true);
      expect(renderJson.receiptId).toBe(receipt.receiptId);
      expect(renderJson.qrUrl).toContain('https://verify.openbeleg.de/');
      const pdfHeader = (await readFile(outPdf)).subarray(0, 5).toString('ascii');
      expect(pdfHeader).toBe('%PDF-');

      // 2. Round-trip verify rendered PDF via verify-receipt
      const { stdout: verifyOut } = await execFileAsync(process.execPath, [
        CLI_PATH,
        'verify-receipt',
        outPdf,
        '--jwks',
        jwksPath,
      ]);
      const verifyJson = JSON.parse(verifyOut) as { valid: boolean; source: string; receiptId: string };
      expect(verifyJson.valid).toBe(true);
      expect(verifyJson.source).toBe('pdf_attachment');
      expect(verifyJson.receiptId).toBe(receipt.receiptId);

      // 3. Tampered receipt MUST be rejected without writing forged PDF
      const tampered = structuredClone(receipt);
      tampered.document.duePayableFormatted = '250.01';
      const tamperedPath = path.join(tmpDir, 'tampered.json');
      const forgedPdf = path.join(tmpDir, 'forged.pdf');
      await writeFile(tamperedPath, JSON.stringify(tampered, null, 2), 'utf8');

      let failedCode = 0;
      let errText = '';
      try {
        await execFileAsync(process.execPath, [
          CLI_PATH,
          'render-report',
          tamperedPath,
          '--out',
          forgedPdf,
          '--jwks',
          jwksPath,
        ]);
      } catch (err: unknown) {
        const e = err as { code?: number; stderr?: string };
        failedCode = e.code ?? 1;
        errText = e.stderr ?? '';
      }
      expect(failedCode).toBe(2);
      expect(errText).toContain('PAYLOAD_HASH_MISMATCH_TAMPERED');
      await expect(stat(forgedPdf)).rejects.toThrow();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
