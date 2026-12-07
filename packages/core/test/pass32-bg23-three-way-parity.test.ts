import { describe, expect, it } from 'vitest';
import { buildXRechnungCiiXml, parseEn16931Document } from '@openpo/einvoice';
import { validateEn16931Arithmetic } from '../src/index';

const BASE_ADDRESS = {
  street: 'Musterstr. 12',
  postalCode: '10115',
  city: 'Berlin',
  countryCode: 'DE',
};

describe('Pass 32: Server-Side Three-Way Matcher BG-23 Compliance Parity', () => {
  it('accepts valid § 19 UStG Kleinunternehmer (Category E, 0% VAT, BT-120, BT-32 Steuernummer)', async () => {
    const built = buildXRechnungCiiXml({
      invoiceNumber: 'CORE-KU-2027-01',
      issueDate: '2027-01-15',
      taxRegime: 'kleinunternehmer',
      currency: 'EUR',
      buyerName: 'Musterwerk Handel AG',
      buyerEmail: 'ap@musterwerk.example',
      buyerReference: 'REF-KU-1',
      buyerAddress: BASE_ADDRESS,
      sellerName: 'Atelier Beispiel',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'info@atelier.example',
      sellerContactName: 'Alex',
      sellerContactPhone: '+49 30 123456',
      sellerAddress: BASE_ADDRESS,
      lines: [
        {
          description: 'Beratung Kleinunternehmer § 19 UStG',
          uomCode: 'HUR',
          qtyMicro: '2000000',
          unitPriceMinor: '12500',
        },
      ],
    });
    const parsed = await parseEn16931Document(new TextEncoder().encode(built.xml), 'application/xml');
    expect(parsed.sellerTaxNumber).toBe('12/345/67890');
    expect(parsed.sellerVatId).toBeNull();
    expect(validateEn16931Arithmetic(parsed)).toEqual([]);
  });

  it('rejects Category E invoice missing BT-120 exemption reason (BR-E-10) or carrying non-zero VAT (BR-E-05)', async () => {
    const built = buildXRechnungCiiXml({
      invoiceNumber: 'CORE-KU-BAD-01',
      issueDate: '2027-01-15',
      taxRegime: 'kleinunternehmer',
      currency: 'EUR',
      buyerName: 'Musterwerk Handel AG',
      buyerEmail: 'ap@musterwerk.example',
      buyerReference: 'REF-KU-BAD',
      buyerAddress: BASE_ADDRESS,
      sellerName: 'Atelier Beispiel',
      sellerTaxNumber: '12/345/67890',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'info@atelier.example',
      sellerContactName: 'Alex',
      sellerContactPhone: '+49 30 123456',
      sellerAddress: BASE_ADDRESS,
      lines: [
        {
          description: 'Leistung',
          uomCode: 'C62',
          qtyMicro: '1000000',
          unitPriceMinor: '10000',
        },
      ],
    });

    const missingReasonXml = built.xml.replace(/<ram:ExemptionReason>[^<]*<\/ram:ExemptionReason>/g, '');
    const parsedMissing = await parseEn16931Document(
      new TextEncoder().encode(missingReasonXml),
      'application/xml'
    );
    const errorsMissing = validateEn16931Arithmetic(parsedMissing);
    expect(errorsMissing.some((e) => e.code === 'BG23_MISSING_VAT_EXEMPTION_REASON')).toBe(true);

    const nonzeroVat = {
      ...parsedMissing,
      vatBreakdown: [
        {
          categoryCode: 'E',
          ratePercent: '0',
          taxableAmountMinor: 10000n,
          taxAmountMinor: 1900n,
          exemptionReason: 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.',
          exemptionReasonCode: null,
        },
      ],
    };
    const errorsNonZero = validateEn16931Arithmetic(nonzeroVat);
    expect(errorsNonZero.some((e) => e.code === 'BG23_NONZERO_VAT_ON_EXEMPT_CATEGORY')).toBe(true);
  });

  it('accepts valid Reverse Charge (AE, BT-31 + BT-48 + VATEX-EU-AE) and rejects missing BT-48 (BR-AE-02) or missing BT-31 (BR-IC-02)', async () => {
    const built = buildXRechnungCiiXml({
      invoiceNumber: 'CORE-RC-2027-01',
      issueDate: '2027-01-15',
      taxRegime: 'reverse_charge',
      currency: 'EUR',
      buyerName: 'Alpenwerk Handel GmbH',
      buyerVatId: 'ATU12345678',
      buyerEmail: 'ap@alpenwerk.example',
      buyerReference: 'REF-RC-1',
      buyerAddress: { ...BASE_ADDRESS, city: 'Wien', postalCode: '1010', countryCode: 'AT' },
      sellerName: 'Nordlicht Beratung GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerEmail: 'billing@nordlicht.example',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 987654',
      sellerAddress: BASE_ADDRESS,
      lines: [
        {
          description: 'EU B2B Reverse Charge Beratung',
          uomCode: 'DAY',
          qtyMicro: '1000000',
          unitPriceMinor: '80000',
        },
      ],
    });
    const parsedOk = await parseEn16931Document(new TextEncoder().encode(built.xml), 'application/xml');
    expect(validateEn16931Arithmetic(parsedOk)).toEqual([]);

    const missingBuyerVat = { ...parsedOk, buyerVatId: null };
    const errRc = validateEn16931Arithmetic(missingBuyerVat);
    expect(errRc.some((e) => e.code === 'BG23_MISSING_BUYER_VAT_ID' && e.expected === 'BR-AE-02:BT-48')).toBe(
      true
    );

    const missingSellerIc = {
      ...parsedOk,
      sellerVatId: null,
      vatBreakdown: parsedOk.vatBreakdown.map((v) => ({ ...v, categoryCode: 'K' })),
    };
    const errIc = validateEn16931Arithmetic(missingSellerIc);
    expect(errIc.some((e) => e.code === 'BG23_MISSING_SELLER_VAT_ID' && e.expected === 'BR-IC-02:BT-31')).toBe(
      true
    );
  });
});
