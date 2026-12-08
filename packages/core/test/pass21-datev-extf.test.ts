import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import * as schema from '@openpo/db';
import {
  buildDatevExtfV700Buchungsstapel,
  encodeWindows1252,
} from '../src/datev-extf';
import { exportApprovedVouchersAtomic } from '../src/hardened-services';

describe('Pass 21 — Opt-in DATEV EXTF v700 Buchungsstapel', () => {
  it('generates a spec-compliant EXTF v700 header, column row, BigInt amounts, BU-Schlüssel & CRLF', () => {
    const out = buildDatevExtfV700Buchungsstapel(
      [
        {
          invoiceNumber: 'RE-2026-1001',
          invoiceTypeCode: '380',
          issueDate: '2026-12-06',
          currency: 'EUR',
          totalNetMinor: 10000n,
          totalVatMinor: 1900n,
          totalGrossMinor: 11900n,
          poNumber: 'PO-2026-042',
          vendorName: 'Müller & Söhne GmbH',
          vendorVatId: 'DE298765432',
          rawXmlSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
        },
        {
          invoiceNumber: 'GS-2026-009',
          invoiceTypeCode: '381',
          issueDate: '2026-12-10',
          currency: 'EUR',
          totalNetMinor: 2000n,
          totalVatMinor: 140n,
          totalGrossMinor: 2140n,
          poNumber: 'PO-2026-042',
          vendorName: '=CMD|bad;vendor',
          vendorVatId: 'DE111222333',
          rawXmlSha256: '99887766554433221100aabbccddeeff99887766554433221100aabbccddeeff',
        },
      ],
      {
        consultantNumber: 42100,
        clientNumber: 10005,
        chartOfAccounts: 'SKR04',
        creditorAccount: '70123',
        generatedTimestamp: '20261206010000000',
      }
    );

    expect(out.endsWith('\r\n')).toBe(true);
    const lines = out.trimEnd().split('\r\n');
    expect(lines).toHaveLength(4);

    // Line 1: EXTF v700 31-field header
    const h = lines[0].split(';');
    expect(h).toHaveLength(31);
    expect(h[0]).toBe('"EXTF"');
    expect(h[1]).toBe('700');
    expect(h[2]).toBe('21');
    expect(h[3]).toBe('"Buchungsstapel"');
    expect(h[4]).toBe('13');
    expect(h[5]).toBe('20261206010000000');
    expect(h[10]).toBe('42100');
    expect(h[11]).toBe('10005');
    expect(h[12]).toBe('20260101');
    expect(h[14]).toBe('20261206');
    expect(h[15]).toBe('20261210');
    expect(h[20]).toBe('0'); // Festschreibung off (safe for test import)
    expect(h[21]).toBe('"EUR"');
    expect(h[26]).toBe('"04"'); // SKR04

    // Line 2: Official column names
    expect(lines[1]).toContain('Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kz;WKZ Umsatz');
    expect(lines[1]).toContain('Gegenkonto (ohne BU-Schlüssel);BU-Schlüssel;Belegdatum');

    // Line 3: Standard invoice 19% -> S, SKR04 default 5400, creditor 70123, BU 9, 0612
    const r1 = lines[2].split(';');
    expect(r1[0]).toBe('119,00');
    expect(r1[1]).toBe('"S"');
    expect(r1[6]).toBe('5400');
    expect(r1[7]).toBe('70123');
    expect(r1[8]).toBe('9');
    expect(r1[9]).toBe('0612');
    expect(r1[10]).toBe('"RE-2026-1001"');
    expect(r1[11]).toBe('"PO-2026-042"');
    expect(r1[13]).toBe('"Müller & Söhne GmbH (DE298765432)"');

    // Line 4: Credit note 381 (7% VAT) -> H, BU 8, formula injection neutralized, semicolon stripped
    const r2 = lines[3].split(';');
    expect(r2[0]).toBe('21,40');
    expect(r2[1]).toBe('"H"');
    expect(r2[8]).toBe('8');
    expect(r2[9]).toBe('1012');
    expect(r2[13].startsWith('"\'=CMD')).toBe(true);
  });

  it('defaults to SKR03 account 3400 and preserves umlauts + € in Windows-1252 encoding', () => {
    const out = buildDatevExtfV700Buchungsstapel([
      {
        invoiceNumber: 'INV-0',
        invoiceTypeCode: '380',
        issueDate: '2026-06-15',
        currency: 'EUR',
        totalNetMinor: 50000n,
        totalVatMinor: 0n,
        totalGrossMinor: 50000n,
        vendorName: 'Ärztliche Prüfstelle €',
        rawXmlSha256: '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
      },
    ]);
    const lines = out.trimEnd().split('\r\n');
    expect(lines[0].split(';')[26]).toBe('"03"');
    expect(lines[2].split(';')[6]).toBe('3400');
    expect(lines[2].split(';')[8]).toBe(''); // 0% VAT -> blank BU

    const bytes = encodeWindows1252('Müller € ß');
    expect(bytes[1]).toBe(0xfc); // ü
    expect(bytes[7]).toBe(0x80); // € in CP1252
    expect(bytes[9]).toBe(0xdf); // ß
  });

  it('computes exportApprovedVouchersAtomic EXTF SHA-256 over Windows-1252 wire bytes (Pass 22 fix)', async () => {
    const invoiceRow = {
      id: 'inv-1',
      workspaceId: 'ws-1',
      matchedPoId: 'po-1',
      vendorId: 'ven-1',
      invoiceNumber: 'RE-2026-88',
      invoiceTypeCode: '380',
      issueDate: '2026-12-06',
      currency: 'EUR',
      totalNetMinor: 10000n,
      totalVatMinor: 1900n,
      totalGrossMinor: 11900n,
      prepaidMinor: 0n,
      duePayableMinor: 11900n,
      rawXmlSha256: 'a'.repeat(64),
      wormArchiveUri: 'demo-mem://sha256/aaa',
    };
    let savedSha256 = '';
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
            return Promise.resolve([invoiceRow]);
          },
          then(resolve: any, reject: any) {
            if (tbl === schema.purchaseOrders) {
              return Promise.resolve([{ id: 'po-1', poNumber: 'PO-2026-0001' }]).then(resolve, reject);
            }
            if (tbl === schema.vendors) {
              return Promise.resolve([
                { id: 'ven-1', legalName: 'Müller & Söhne GmbH', vatId: 'DE298765432' },
              ]).then(resolve, reject);
            }
            return Promise.resolve([invoiceRow]).then(resolve, reject);
          },
        };
        return chain;
      },
      insert(table: unknown) {
        return {
          values(vals: any) {
            if (table === schema.exportBatches) {
              savedSha256 = vals.payloadSha256;
              return { returning: () => Promise.resolve([{ id: 'batch-extf-1' }]) };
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
    const mockDb = { transaction: (fn: any) => fn(tx) } as any;

    const batch = await exportApprovedVouchersAtomic(mockDb, {
      workspaceId: 'ws-1',
      format: 'datev_extf_v700',
      datevOptions: { chartOfAccounts: 'SKR04', generatedTimestamp: '20261206010000000' },
    });

    expect(typeof batch.payload).toBe('string');
    expect(() => JSON.stringify(batch)).not.toThrow();
    const cp1252Bytes = encodeWindows1252(String(batch.payload));
    const expectedCp1252Sha = crypto.createHash('sha256').update(cp1252Bytes).digest('hex');
    const utf8Sha = crypto.createHash('sha256').update(String(batch.payload), 'utf8').digest('hex');

    expect(expectedCp1252Sha).not.toBe(utf8Sha);
    expect(batch.sha256).toBe(expectedCp1252Sha);
    expect(savedSha256).toBe(expectedCp1252Sha);
    expect(batch.filename).toContain(expectedCp1252Sha.slice(0, 8));
  });

  it('Pass 34: maps BG-23 taxCategory AE (§ 13b -> BU 94), K (EU acquisition -> BU 19), E (Kleinunternehmer -> blank), Skonto col 13 & buCode override', () => {
    const out = buildDatevExtfV700Buchungsstapel(
      [
        {
          invoiceNumber: 'RC-2027-01',
          invoiceTypeCode: '380',
          issueDate: '2027-02-01',
          currency: 'EUR',
          totalNetMinor: 100000n,
          totalVatMinor: 0n,
          totalGrossMinor: 100000n,
          taxCategory: 'AE',
          vendorName: 'Alpenwerk GmbH',
          vendorVatId: 'ATU12345678',
          rawXmlSha256: '1'.repeat(64),
        },
        {
          invoiceNumber: 'IC-2027-02',
          invoiceTypeCode: '380',
          issueDate: '2027-02-02',
          currency: 'EUR',
          totalNetMinor: 140000n,
          totalVatMinor: 0n,
          totalGrossMinor: 140000n,
          taxCategory: 'K',
          skontoMinor: 2800n,
          vendorName: 'Polder Industrie B.V.',
          vendorVatId: 'NL123456789B01',
          rawXmlSha256: '2'.repeat(64),
        },
        {
          invoiceNumber: 'KU-2027-03',
          invoiceTypeCode: '380',
          issueDate: '2027-02-03',
          currency: 'EUR',
          totalNetMinor: 47500n,
          totalVatMinor: 0n,
          totalGrossMinor: 47500n,
          taxCategory: 'E',
          vendorName: 'Atelier Beispiel',
          rawXmlSha256: '3'.repeat(64),
        },
        {
          invoiceNumber: 'OVR-2027-04',
          invoiceTypeCode: '380',
          issueDate: '2027-02-04',
          currency: 'EUR',
          totalNetMinor: 10000n,
          totalVatMinor: 1900n,
          totalGrossMinor: 11900n,
          taxCategory: 'AE',
          buCode: '95',
          skontoMinor: 238n,
          vendorName: 'Override GmbH',
          rawXmlSha256: '4'.repeat(64),
        },
      ],
      { generatedTimestamp: '20270204010000000' }
    );

    const lines = out.trimEnd().split('\r\n');
    expect(lines).toHaveLength(6); // header + columns + 4 rows

    const rAe = lines[2].split(';');
    expect(rAe[8]).toBe('94'); // § 13b UStG BU-Schlüssel 94
    expect(rAe[12]).toBe(''); // no Skonto

    const rK = lines[3].split(';');
    expect(rK[8]).toBe('19'); // EU intra-community acquisition BU-Schlüssel 19
    expect(rK[12]).toBe('28,00'); // Column 13 Skonto in exact German comma format

    const rE = lines[4].split(';');
    expect(rE[8]).toBe(''); // Kleinunternehmer § 19 UStG -> blank BU

    const rOvr = lines[5].split(';');
    expect(rOvr[8]).toBe('95'); // Explicit buCode wins over taxCategory inference
    expect(rOvr[12]).toBe('2,38');
  });
});
