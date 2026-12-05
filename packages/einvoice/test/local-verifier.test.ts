import { describe, expect, it } from 'vitest';
import { buildXRechnungCiiXml } from '../src/generator';
import { verifyInvoiceLocally } from '../src/verifier';

const baseInput = {
  invoiceNumber: 'RE-2027-019',
  issueDateIso: '2027-01-18',
  poNumber: 'PO-2027-001',
  sellerName: 'Müller & Söhne GmbH & Co. KG',
  buyerName: 'Nordlicht Handel GmbH',
  sellerEmail: 'billing@example.test',
  buyerEmail: 'ap@example.test',
  sellerContactName: 'Buchhaltung',
  sellerContactPhone: '+49 30 000000',
  sellerVatId: 'DE298765432',
  sellerIban: 'DE89370400440532013000',
  sellerAddress: { street: 'Musterweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
  buyerAddress: { street: 'Friedrichstr. 100', postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
  currency: 'EUR',
  lines: [
    {
      poLineNumber: 1,
      sku: 'PART-A',
      description: 'Precision Valve Assembly',
      qtyMicro: '1000000',
      unitPriceMinor: '10000',
      vatRateBps: 1900,
    },
  ],
};

describe('zero-DB local 3-way invoice verifier', () => {
  it('approves a matching prepaid invoice for strictly €19.00 (BT-115) without leaking raw IBAN', async () => {
    const built = buildXRechnungCiiXml({ ...baseInput, prepaidMinor: 10000n });
    const result = await verifyInvoiceLocally(Buffer.from(built.xml), 'application/xml', {
      approvedVendor: { status: 'approved', vatId: 'DE298765432', iban: 'DE89 3704 0044 0532 0130 00' },
      order: {
        poNumber: 'PO-2027-001',
        currency: 'EUR',
        lines: [
          {
            lineNumber: 1,
            sku: 'PART-A',
            qtyOrderedMicro: '1000000',
            qtyReceivedMicro: '1000000',
            unitPriceMinor: '10000',
          },
        ],
      },
    });

    expect(result.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(result.payableMinor).toBe('1900');
    expect(result.payableFormatted).toBe('19.00');
    expect(result.matchedLines[0].matchMethod).toBe('bt132');
    expect(JSON.stringify(result)).not.toContain('DE89370400440532013000');
  });

  it('halts payment (payable 0.00) on IBAN swap or blocked vendor', async () => {
    const built = buildXRechnungCiiXml({ ...baseInput, sellerIban: 'DE02500105170137075030' });
    const swap = await verifyInvoiceLocally(Buffer.from(built.xml), 'application/xml', {
      approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
    });
    expect(swap.decision).toBe('HALT_FRAUD_RISK');
    expect(swap.payableMinor).toBe('0');
    expect(swap.findings.some((f) => f.code === 'CRITICAL_IBAN_MISMATCH')).toBe(true);

    const clean = buildXRechnungCiiXml(baseInput);
    const blocked = await verifyInvoiceLocally(Buffer.from(clean.xml), 'application/xml', {
      approvedVendor: { status: 'blocked', iban: 'DE89370400440532013000' },
    });
    expect(blocked.decision).toBe('HALT_FRAUD_RISK');
    expect(blocked.payableMinor).toBe('0');
    expect(blocked.findings.some((f) => f.code === 'VENDOR_NOT_APPROVED')).toBe(true);
  });

  it('holds payment when billed quantity exceeds goods receipt or price exceeds tolerance', async () => {
    const built = buildXRechnungCiiXml({
      ...baseInput,
      lines: [
        {
          poLineNumber: 1,
          sku: 'PART-A',
          description: 'Precision Valve Assembly',
          qtyMicro: '5000000', // 5 billed
          unitPriceMinor: '10500', // +5% over 100.00
          vatRateBps: 1900,
        },
      ],
    });
    const result = await verifyInvoiceLocally(Buffer.from(built.xml), 'application/xml', {
      approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
      order: {
        poNumber: 'PO-2027-001',
        currency: 'EUR',
        lines: [
          {
            lineNumber: 1,
            sku: 'PART-A',
            qtyOrderedMicro: '5000000',
            qtyReceivedMicro: '3000000', // only 3 received!
            unitPriceMinor: '10000',
          },
        ],
      },
      toleranceBps: 100,
    });
    expect(result.decision).toBe('HOLD_FOR_REVIEW');
    expect(result.payableMinor).toBe('0');
    const codes = result.findings.filter((f) => f.severity === 'fail').map((f) => f.code);
    expect(codes).toContain('QTY_EXCEEDS_RECEIPT');
    expect(codes).toContain('PRICE_VARIANCE');
  });

  it('holds Type 381 credit notes for reconciliation with payableMinor = 0', async () => {
    const cn = buildXRechnungCiiXml({ ...baseInput, invoiceNumber: 'GS-001', creditNoteFor: 'RE-2027-019' });
    const result = await verifyInvoiceLocally(Buffer.from(cn.xml), 'application/xml', {
      approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
    });
    expect(result.decision).toBe('HOLD_FOR_REVIEW');
    expect(result.payableMinor).toBe('0');
    expect(result.invoice.isCreditNote).toBe(true);
    expect(result.invoice.precedingInvoiceNumber).toBe('RE-2027-019');
  });
});
