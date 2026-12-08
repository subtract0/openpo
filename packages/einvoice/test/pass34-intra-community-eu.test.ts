import { describe, expect, it } from 'vitest';
import {
  buildXRechnungCiiXml,
  buildZugferdHybridPdf,
  DEFAULT_INTRA_COMMUNITY_REASON,
  inspectEn16931Invoice,
  validateXRechnungInput,
  verifyInvoiceLocally,
  type XRechnungPoFlipInput,
} from '../src/index';

function makeIntraCommunityInput(overrides: Partial<XRechnungPoFlipInput> = {}): XRechnungPoFlipInput {
  return {
    invoiceNumber: 'IC-2027-001',
    taxRegime: 'intra_community',
    currency: 'EUR',
    issueDateIso: '2027-02-10',
    deliveryDateIso: '2027-02-10',
    paymentTermsDays: 30,
    buyerReference: 'PO-NL-2027-01',
    poNumber: 'PO-NL-2027-01',
    sellerName: 'Nordlicht Werkzeugbau GmbH',
    sellerVatId: 'DE298765432',
    sellerIban: 'DE89370400440532013000',
    sellerEmail: 'billing@nordlicht.example',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 40 123456',
    sellerAddress: {
      street: 'Hafenstr. 12',
      postalCode: '20457',
      city: 'Hamburg',
      countryCode: 'DE',
    },
    buyerName: 'Polder Industrie B.V.',
    buyerVatId: 'NL123456789B01',
    buyerEmail: 'ap@polder-industrie.example',
    buyerAddress: {
      street: 'Keizersgracht 100',
      postalCode: '1015AA',
      city: 'Amsterdam',
      countryCode: 'NL',
    },
    lines: [
      {
        poLineNumber: 1,
        description: 'Präzisions-Fräskopf CNC (EU-Warenlieferung)',
        uomCode: 'C62',
        qtyMicro: '4000000',
        unitPriceMinor: '35000',
        vatRateBps: 0,
      },
    ],
    ...overrides,
  };
}

describe('Pass 34 — EU Intra-Community Supply (§ 4 Nr. 1b UStG · Cat. K · VATEX-EU-IC)', () => {
  it('generates XRechnung CII XML with CategoryCode K, VATEX-EU-IC, BT-120 reason and round-trips PASS in inspector & verifier', async () => {
    const input = makeIntraCommunityInput();
    const validation = validateXRechnungInput(input);
    expect(validation.ok).toBe(true);

    const built = buildXRechnungCiiXml(input);
    expect(built.taxRegime).toBe('intra_community');
    expect(built.totals.netFormatted).toBe('1400.00');
    expect(built.totals.vatFormatted).toBe('0.00');
    expect(built.totals.grossFormatted).toBe('1400.00');
    expect(built.totals.duePayableFormatted).toBe('1400.00');

    expect(built.xml).toContain('<ram:CategoryCode>K</ram:CategoryCode>');
    expect(built.xml).toContain('<ram:ExemptionReasonCode>VATEX-EU-IC</ram:ExemptionReasonCode>');
    expect(built.xml).toContain(DEFAULT_INTRA_COMMUNITY_REASON);
    expect(built.xml).toContain('<ram:ID schemeID="VA">DE298765432</ram:ID>');
    expect(built.xml).toContain('<ram:ID schemeID="VA">NL123456789B01</ram:ID>');

    const report = await inspectEn16931Invoice(
      new TextEncoder().encode(built.xml),
      'application/xml',
      { expectedIban: input.sellerIban, expectedPoNumber: input.poNumber }
    );
    expect(report.verdict).toBe('PASS');
    expect(report.totals.vatFormatted).toBe('0.00');
    expect(report.totals.duePayableFormatted).toBe('1400.00');
    expect(report.vatBreakdown).toHaveLength(1);
    expect(report.vatBreakdown[0]?.categoryCode).toBe('K');
    expect(report.vatBreakdown[0]?.exemptionReasonCode).toBe('VATEX-EU-IC');
    expect(report.checks.some((c) => c.code === 'VAT_EXEMPTION_AND_REGIME' && c.status === 'pass')).toBe(true);

    const verified = await verifyInvoiceLocally(
      new TextEncoder().encode(built.xml),
      'application/xml',
      {
        approvedVendor: {
          status: 'approved',
          vatId: 'DE298765432',
          iban: 'DE89370400440532013000',
        },
        order: {
          poNumber: 'PO-NL-2027-01',
          currency: 'EUR',
          lines: [
            {
              lineNumber: 1,
              qtyOrderedMicro: '4000000',
              unitPriceMinor: '35000',
              qtyReceivedMicro: '4000000',
            },
          ],
        },
      }
    );
    expect(verified.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(verified.payableFormatted).toBe('1400.00');
  });

  it('embeds Category K XML cleanly into a ZUGFeRD 2.3 Hybrid PDF and round-trips PASS', async () => {
    const input = makeIntraCommunityInput({ invoiceNumber: 'IC-PDF-2027-02' });
    const hybrid = await buildZugferdHybridPdf(input, { locale: 'de', brand: 'openbeleg' });
    expect(Buffer.from(hybrid.pdfBytes).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(hybrid.xml).toContain('<ram:CategoryCode>K</ram:CategoryCode>');
    expect(hybrid.xml).toContain('<ram:ExemptionReasonCode>VATEX-EU-IC</ram:ExemptionReasonCode>');

    const report = await inspectEn16931Invoice(hybrid.pdfBytes, 'application/pdf', {
      expectedIban: input.sellerIban,
    });
    expect(report.verdict).toBe('PASS');
    expect(report.sourceFormat).toBe('zugferd_cii');
    expect(report.vatBreakdown[0]?.categoryCode).toBe('K');
    expect(report.vatBreakdown[0]?.exemptionReasonCode).toBe('VATEX-EU-IC');
  });

  it('rejects non-zero VAT (BR-IC-05), missing BT-31/BT-48 (BR-IC-02), and domestic DE->DE addresses', () => {
    const nonZeroVat = validateXRechnungInput(
      makeIntraCommunityInput({
        lines: [
          {
            description: 'Wrong VAT line',
            qtyMicro: '1000000',
            unitPriceMinor: '10000',
            vatRateBps: 1900,
          },
        ],
      })
    );
    expect(nonZeroVat.ok).toBe(false);
    expect(nonZeroVat.issues.some((i) => i.code.startsWith('INTRA_COMMUNITY_REQUIRES_ZERO_VAT') && i.rule === 'BR-IC-05')).toBe(true);

    const missingIds = validateXRechnungInput(
      makeIntraCommunityInput({ sellerVatId: '', buyerVatId: '' })
    );
    expect(missingIds.ok).toBe(false);
    expect(missingIds.issues.some((i) => i.code === 'MISSING_SELLER_VAT_ID' && i.rule === 'BR-IC-02')).toBe(true);
    expect(missingIds.issues.some((i) => i.code === 'MISSING_BUYER_VAT_ID' && i.rule === 'BR-IC-02')).toBe(true);

    const domestic = validateXRechnungInput(
      makeIntraCommunityInput({
        buyerAddress: {
          street: 'Kundenweg 1',
          postalCode: '10115',
          city: 'Berlin',
          countryCode: 'DE',
        },
      })
    );
    expect(domestic.ok).toBe(false);
    expect(domestic.issues.some((i) => i.code === 'INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU')).toBe(true);
  });
});
