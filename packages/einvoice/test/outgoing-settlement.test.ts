import { describe, expect, it } from 'vitest';
import {
  buildXRechnungCiiXml,
  validateXRechnungInput,
  XRechnungValidationError,
} from '../src/generator';
import { decodeXmlEntities, parseEn16931Document } from '../src/parser';

const baseInvoice = {
  invoiceNumber: 'MUSTER-001',
  issueDateIso: '2026-12-05',
  poNumber: 'PO-001',
  sellerName: 'Müller & Söhne GmbH & Co. KG',
  buyerName: 'Einkauf Muster GmbH',
  sellerEmail: 'seller@example.test',
  buyerEmail: 'buyer@example.test',
  sellerContactName: 'Buchhaltung',
  sellerContactPhone: '+49 30 000000',
  sellerVatId: 'DE298765432',
  sellerIban: 'DE89370400440532013000',
  sellerAddress: { street: 'Musterweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
  buyerAddress: { street: 'Musterweg 2', postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
  currency: 'EUR',
  lines: [{ poLineNumber: 1, description: 'Beratung & Montage', qtyMicro: '1000000', unitPriceMinor: '10000' }],
};

describe('outgoing XRechnung 3.0 settlement, entities & field diagnostics', () => {
  it.each([
    [0n, 11900n, '0.00', '119.00'],
    [10000n, 1900n, '100.00', '19.00'],
    [11900n, 0n, '119.00', '0.00'],
  ])('applies %s cents already paid (BT-113 / BT-115)', async (prepaidMinor, due, prepaidFmt, dueFmt) => {
    const built = buildXRechnungCiiXml({ ...baseInvoice, prepaidMinor });
    expect(built.invoiceTypeCode).toBe('380');
    expect(built.totals.prepaidMinor).toBe(prepaidMinor);
    expect(built.totals.duePayableMinor).toBe(due);
    expect(built.totals.prepaidFormatted).toBe(prepaidFmt);
    expect(built.totals.duePayableFormatted).toBe(dueFmt);

    const parsed = await parseEn16931Document(Buffer.from(built.xml), 'application/xml');
    expect([parsed.invoiceTypeCode, parsed.prepaidMinor, parsed.duePayableMinor]).toEqual(['380', prepaidMinor, due]);
    expect(parsed.lines[0].description).toBe('Beratung & Montage');
  });

  it('issues a Type 381 credit note with BT-25 original reference and round-trips XML entities cleanly', async () => {
    const built = buildXRechnungCiiXml({
      ...baseInvoice,
      invoiceNumber: 'GS-1',
      creditNoteFor: 'MUSTER-&1',
    });
    expect(built.invoiceTypeCode).toBe('381');
    expect(built.xml).toContain('<ram:IssuerAssignedID>MUSTER-&amp;1</ram:IssuerAssignedID>');

    const parsed = await parseEn16931Document(Buffer.from(built.xml), 'application/xml');
    expect(parsed.invoiceTypeCode).toBe('381');
    expect(parsed.precedingInvoiceNumber).toBe('MUSTER-&1');
    expect(parsed.duePayableMinor).toBe(11900n);
  });

  it('decodes predefined XML entities in one pass without double-decoding', () => {
    expect(decodeXmlEntities('Müller &amp; Söhne &lt;AG&gt;')).toBe('Müller & Söhne <AG>');
    expect(decodeXmlEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
    expect(decodeXmlEntities('&#8364;19 &#x26; co')).toBe('€19 & co');
  });

  it('supports German B2B invoices without a purchase order when buyerReference (BT-10) is set', async () => {
    const { poNumber: _omitted, ...noPo } = baseInvoice;
    const built = buildXRechnungCiiXml({
      ...noPo,
      buyerReference: '991-00042-88',
      lines: [{ description: 'Monatsservice ohne Bestellung', qtyMicro: '1000000', unitPriceMinor: '10000' }],
    });
    expect(built.xml).not.toContain('<ram:BuyerOrderReferencedDocument>');
    const parsed = await parseEn16931Document(Buffer.from(built.xml), 'application/xml');
    expect(parsed.buyerReference).toBe('991-00042-88');
    expect(parsed.poReferenceRaw).toBeNull();
    expect(parsed.lines[0].poLineRef).toBeNull();
  });

  it('returns exact field-level EN 16931 diagnostics for missing or invalid fields', () => {
    const res = validateXRechnungInput({
      ...baseInvoice,
      invoiceNumber: '',
      poNumber: '',
      buyerReference: '',
      issueDateIso: '2026-02-30',
      sellerContactPhone: '',
      sellerAddress: { street: 'Musterweg 1', postalCode: '', city: 'Berlin', countryCode: 'DEU' },
      sellerIban: 'NOT-AN-IBAN',
    });
    expect(res.ok).toBe(false);
    const fields = res.issues.map((i) => i.field);
    expect(fields).toContain('invoiceNumber');
    expect(fields).toContain('buyerReference');
    expect(fields).toContain('issueDateIso');
    expect(fields).toContain('sellerContactPhone');
    expect(fields).toContain('sellerAddress.postalCode');
    expect(fields).toContain('sellerAddress.countryCode');
    expect(fields).toContain('sellerIban');

    try {
      buildXRechnungCiiXml({ ...baseInvoice, issueDateIso: '2026-02-30' });
      expect.unreachable('should throw XRechnungValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(XRechnungValidationError);
      expect((err as XRechnungValidationError).issues[0].field).toBe('issueDateIso');
    }
  });

  it.each([
    { prepaidMinor: -1n },
    { prepaidMinor: 11901n },
    { prepaidMinor: '1.99' },
    { prepaidMinor: '' },
    { creditNoteFor: ' ' },
    { creditNoteFor: baseInvoice.invoiceNumber },
    { creditNoteFor: 'OTHER', prepaidMinor: 1n },
  ])('rejects unsupported settlement %s', (fields) => {
    expect(() => buildXRechnungCiiXml({ ...baseInvoice, ...fields })).toThrow(XRechnungValidationError);
  });
});
