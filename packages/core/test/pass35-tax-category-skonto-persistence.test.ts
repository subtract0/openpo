import { describe, expect, it } from 'vitest';
import * as schema from '@openpo/db';
import {
  derivePrimarySkontoMinor,
  derivePrimaryTaxCategory,
  exportApprovedVouchersAtomic,
} from '../src/index';

describe('Pass 35 — Persisted BG-23 primaryTaxCategory & BR-DE-18 skontoMinor -> DATEV EXTF v700', () => {
  it('derives single canonical BG-23 category code safely and falls back to null on mixed categories', () => {
    expect(derivePrimaryTaxCategory(undefined)).toBeNull();
    expect(derivePrimaryTaxCategory([])).toBeNull();
    expect(
      derivePrimaryTaxCategory([
        {
          categoryCode: 'ae',
          ratePercent: '0.00',
          taxableAmountMinor: 100000n,
          taxAmountMinor: 0n,
          exemptionReason: 'Reverse Charge',
          exemptionReasonCode: 'VATEX-EU-AE',
        },
      ])
    ).toBe('AE');
    expect(
      derivePrimaryTaxCategory([
        {
          categoryCode: 'S',
          ratePercent: '19.00',
          taxableAmountMinor: 10000n,
          taxAmountMinor: 1900n,
          exemptionReason: null,
          exemptionReasonCode: null,
        },
        {
          categoryCode: 'S',
          ratePercent: '7.00',
          taxableAmountMinor: 5000n,
          taxAmountMinor: 350n,
          exemptionReason: null,
          exemptionReasonCode: null,
        },
      ])
    ).toBe('S');
    expect(
      derivePrimaryTaxCategory([
        {
          categoryCode: 'S',
          ratePercent: '19.00',
          taxableAmountMinor: 10000n,
          taxAmountMinor: 1900n,
          exemptionReason: null,
          exemptionReasonCode: null,
        },
        {
          categoryCode: 'E',
          ratePercent: '0.00',
          taxableAmountMinor: 5000n,
          taxAmountMinor: 0n,
          exemptionReason: 'Exempt',
          exemptionReasonCode: null,
        },
      ])
    ).toBeNull();
  });

  it('derives positive primary BR-DE-18 Skonto amount in minor units', () => {
    expect(derivePrimarySkontoMinor(undefined)).toBe(0n);
    expect(derivePrimarySkontoMinor([])).toBe(0n);
    expect(
      derivePrimarySkontoMinor([
        {
          days: 14,
          percent: '2.00',
          basisMinor: 140000n,
          discountMinor: 2800n,
          payableWithSkontoMinor: 137200n,
        },
      ])
    ).toBe(2800n);
  });

  it('wires persisted primaryTaxCategory (AE/K/E) and skontoMinor through exportApprovedVouchersAtomic into DATEV EXTF v700 and JSON', async () => {
    const invoiceRows = [
      {
        id: 'inv-ae',
        workspaceId: 'ws-35',
        matchedPoId: 'po-1',
        vendorId: 'ven-at',
        invoiceNumber: 'RC-2027-35',
        invoiceTypeCode: '380',
        issueDate: '2027-02-10',
        currency: 'EUR',
        totalNetMinor: 100000n,
        totalVatMinor: 0n,
        totalGrossMinor: 100000n,
        prepaidMinor: 0n,
        duePayableMinor: 100000n,
        primaryTaxCategory: 'AE',
        skontoMinor: 0n,
        rawXmlSha256: 'a'.repeat(64),
        wormArchiveUri: 'demo-mem://sha256/aaa',
      },
      {
        id: 'inv-k',
        workspaceId: 'ws-35',
        matchedPoId: 'po-2',
        vendorId: 'ven-nl',
        invoiceNumber: 'IC-2027-35',
        invoiceTypeCode: '380',
        issueDate: '2027-02-11',
        currency: 'EUR',
        totalNetMinor: 140000n,
        totalVatMinor: 0n,
        totalGrossMinor: 140000n,
        prepaidMinor: 0n,
        duePayableMinor: 140000n,
        primaryTaxCategory: 'K',
        skontoMinor: 2800n,
        rawXmlSha256: 'b'.repeat(64),
        wormArchiveUri: 'demo-mem://sha256/bbb',
      },
      {
        id: 'inv-e',
        workspaceId: 'ws-35',
        matchedPoId: 'po-3',
        vendorId: 'ven-de',
        invoiceNumber: 'KU-2027-35',
        invoiceTypeCode: '380',
        issueDate: '2027-02-12',
        currency: 'EUR',
        totalNetMinor: 47500n,
        totalVatMinor: 0n,
        totalGrossMinor: 47500n,
        prepaidMinor: 0n,
        duePayableMinor: 47500n,
        primaryTaxCategory: 'E',
        skontoMinor: 950n,
        rawXmlSha256: 'c'.repeat(64),
        wormArchiveUri: 'demo-mem://sha256/ccc',
      },
    ];

    const makeMockDb = () => {
      const tx = {
        select() {
          let tbl: unknown = null;
          const chain: any = {
            from(t: unknown) {
              tbl = t;
              return chain;
            },
            where() {
              return chain;
            },
            orderBy() {
              return chain;
            },
            limit() {
              return chain;
            },
            for() {
              return Promise.resolve(invoiceRows);
            },
            then(resolve: any, reject: any) {
              if (tbl === schema.purchaseOrders) {
                return Promise.resolve([
                  { id: 'po-1', poNumber: 'PO-2027-001' },
                  { id: 'po-2', poNumber: 'PO-2027-002' },
                  { id: 'po-3', poNumber: 'PO-2027-003' },
                ]).then(resolve, reject);
              }
              if (tbl === schema.vendors) {
                return Promise.resolve([
                  { id: 'ven-at', legalName: 'Alpenwerk GmbH', vatId: 'ATU12345678' },
                  { id: 'ven-nl', legalName: 'Polder Industrie B.V.', vatId: 'NL123456789B01' },
                  { id: 'ven-de', legalName: 'Atelier Beispiel', vatId: '12/345/67890' },
                ]).then(resolve, reject);
              }
              return Promise.resolve(invoiceRows).then(resolve, reject);
            },
          };
          return chain;
        },
        insert(table: unknown) {
          return {
            values() {
              if (table === schema.exportBatches) {
                return { returning: () => Promise.resolve([{ id: 'batch-35' }]) };
              }
              return Promise.resolve([]);
            },
          };
        },
        update() {
          return {
            set() {
              return { where: () => Promise.resolve([]) };
            },
          };
        },
      };
      return { transaction: (fn: any) => fn(tx) } as any;
    };

    const extf = await exportApprovedVouchersAtomic(makeMockDb(), {
      workspaceId: 'ws-35',
      format: 'datev_extf_v700',
      datevOptions: { chartOfAccounts: 'SKR04', generatedTimestamp: '20270212010000000' },
    });
    const lines = String(extf.payload).trimEnd().split('\r\n');
    expect(lines).toHaveLength(5);

    const rowAe = lines[2].split(';');
    expect(rowAe[8]).toBe('94'); // § 13b UStG BU 94 automatically from persisted primaryTaxCategory
    expect(rowAe[12]).toBe('');

    const rowK = lines[3].split(';');
    expect(rowK[8]).toBe('19'); // EU intra-community BU 19 automatically from persisted primaryTaxCategory
    expect(rowK[12]).toBe('28,00'); // Skonto Col 13 automatically from persisted skontoMinor

    const rowE = lines[4].split(';');
    expect(rowE[8]).toBe(''); // Kleinunternehmer blank BU
    expect(rowE[12]).toBe('9,50'); // Skonto Col 13

    const jsonExport = await exportApprovedVouchersAtomic(makeMockDb(), {
      workspaceId: 'ws-35',
      format: 'json',
    });
    const parsed = jsonExport.payload as Array<{
      invoiceNumber: string;
      primaryTaxCategory: string | null;
      skontoMinor: bigint;
    }>;
    expect(parsed[1]?.primaryTaxCategory).toBe('K');
    expect(parsed[1]?.skontoMinor).toBe(2800n);
  });
});
