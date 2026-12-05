import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  OPENPO_VERSION,
  computeLineNetMinor,
  computeLiquidationLegs,
  formatMinorBigInt,
  isValidIban,
  encryptSensitiveField,
  decryptSensitiveField,
  buildSepaPain001v09Xml,
  PLAN_ENTITLEMENTS,
  generateEd25519KeypairPem,
  verifySpendLeaseSignature,
  createWormStorageAdapter,
  validateEn16931Arithmetic,
} from '@openpo/core';
import { verifyEeLicenseKey } from '../../../apps/api/src/boot/ee-loader';

describe('OpenPO v2 Hardening Regression Suite (Passes 1–6)', () => {
  it('exposes canonical OpenPO v2 version and exact BigInt line-net rounding', () => {
    expect(OPENPO_VERSION).toBe('2.0.0');
    expect(computeLineNetMinor(10_000_000n, 2_000n)).toBe(20_000n);
    expect(computeLineNetMinor(2_500_000n, 1_999n)).toBe(4_998n); // 2.5 * 19.99 = 49.975 -> 49.98
  });

  it('enforces exact zero-sum liquidation across partial invoices, +1% tolerance, and final close', () => {
    // Partial invoice #1: €1,500 against €4,000 open PO
    const partial1 = computeLiquidationLegs({
      poEncumberedRemainingMinor: 400_000n,
      invoiceNetMinor: 150_000n,
      closePoOnMatch: false,
    });
    expect(partial1.releaseFromEncumbered).toBe(150_000n);
    expect(partial1.availableDelta).toBe(0n);
    expect(partial1.nextEncumberedRemaining).toBe(250_000n);
    expect(-partial1.releaseFromEncumbered + partial1.actualDelta + partial1.availableDelta).toBe(
      0n
    );

    // Final close invoice #2: €2,480 against €2,500 remaining -> releases €20 to available
    const finalClose = computeLiquidationLegs({
      poEncumberedRemainingMinor: partial1.nextEncumberedRemaining,
      invoiceNetMinor: 248_000n,
      closePoOnMatch: true,
    });
    expect(finalClose.releaseFromEncumbered).toBe(250_000n);
    expect(finalClose.actualDelta).toBe(248_000n);
    expect(finalClose.availableDelta).toBe(2_000n);
    expect(finalClose.nextEncumberedRemaining).toBe(0n);
    expect(
      -finalClose.releaseFromEncumbered + finalClose.actualDelta + finalClose.availableDelta
    ).toBe(0n);

    // +0.5% tolerance overrun on close (€1,005 vs €1,000 remaining) -> draws €5 cleanly from available
    const overrun = computeLiquidationLegs({
      poEncumberedRemainingMinor: 100_000n,
      invoiceNetMinor: 100_500n,
      closePoOnMatch: true,
    });
    expect(overrun.releaseFromEncumbered).toBe(100_000n);
    expect(overrun.availableDelta).toBe(-500n);
    expect(overrun.nextEncumberedRemaining).toBe(0n);
    expect(-overrun.releaseFromEncumbered + overrun.actualDelta + overrun.availableDelta).toBe(0n);
  });

  it('rejects negative credit notes from standard positive liquidation path', () => {
    expect(() =>
      computeLiquidationLegs({
        poEncumberedRemainingMinor: 100_000n,
        invoiceNetMinor: -50_000n,
        closePoOnMatch: false,
      })
    ).toThrow('Credit notes (BT-3=381)');
  });

  it('validates ISO 13616 IBAN checksums and binds AES-256-GCM ciphertext to workspace AAD', () => {
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(isValidIban('DE89 3704 0044 0532 0130 01')).toBe(false);

    const masterKey = crypto.randomBytes(32).toString('hex');
    const blob = encryptSensitiveField('DE89370400440532013000', masterKey, 'ws_alpha');
    expect(decryptSensitiveField(blob, masterKey, 'ws_alpha')).toBe('DE89370400440532013000');

    // Cross-tenant ciphertext swap must fail GCM tag verification
    expect(() => decryptSensitiveField(blob, masterKey, 'ws_beta')).toThrow();
  });

  it('emits DFÜ-valid SEPA pain.001.001.09 XML with creditor IBANs and exact BigInt CtrlSum', () => {
    const xml = buildSepaPain001v09Xml({
      messageId: 'OPENPO-BATCH-001',
      executionDateIso: '2026-12-03',
      debtorName: 'Acme GmbH',
      debtorIban: 'DE89 3704 0044 0532 0130 00',
      transfers: [
        {
          endToEndId: 'PO-2026-00042',
          amountMinor: 398_005n,
          currency: 'EUR',
          creditorName: 'Hetzner Online GmbH',
          creditorIban: 'DE89370400440532013000',
          remittanceText: 'INV-2026-8841 / PO-2026-00042',
        },
        {
          endToEndId: 'PO-2026-00043',
          amountMinor: 101_995n,
          currency: 'EUR',
          creditorName: 'Cloud Supplier AG',
          creditorIban: 'DE89370400440532013000',
          remittanceText: 'INV-2026-8842 / PO-2026-00043',
        },
      ],
    });

    expect(xml).toContain('urn:iso:std:iso:20022:tech:xsd:pain.001.001.09');
    expect(xml).toContain('<SvcLvl><Cd>SEPA</Cd></SvcLvl>');
    expect(xml).toContain('<ChrgBr>SLEV</ChrgBr>');
    expect(xml).toContain('<CdtrAcct>\n          <Id><IBAN>DE89370400440532013000</IBAN></Id>\n        </CdtrAcct>');
    expect(xml).toContain('<CtrlSum>5000.00</CtrlSum>');
    expect(formatMinorBigInt(398_005n, ',')).toBe('3980,05');
  });

  it('verifies offline Ed25519 EE licenses and blocks expired or forged keys', () => {
    const { publicKey, privateKey } = generateEd25519KeypairPem();
    const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'openpo-licensing',
        sub: 'enterprise-gmbh',
        features: ['sso', 'erp_sync', 'audit_sink'],
        max_entities: 10,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const sig = crypto
      .sign(null, Buffer.from(`${header}.${payload}`), privateKey)
      .toString('base64url');

    const claims = verifyEeLicenseKey(`${header}.${payload}.${sig}`, publicKey);
    expect(claims.features).toContain('erp_sync');
    expect(PLAN_ENTITLEMENTS.free.maxPosPerMonth).toBe(15);
    expect(PLAN_ENTITLEMENTS.growth.maxPosPerMonth).toBe(150);
    expect(PLAN_ENTITLEMENTS.scale.maxPosPerMonth).toBeNull();

    // Tampered payload must fail Ed25519 signature check
    const forgedPayload = Buffer.from(
      JSON.stringify({
        iss: 'openpo-licensing',
        sub: 'attacker-org',
        features: ['sso', 'erp_sync'],
        max_entities: 999,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    expect(() => verifyEeLicenseKey(`${header}.${forgedPayload}.${sig}`, publicKey)).toThrow(
      'Invalid Ed25519 EE license signature'
    );
  });

  it('verifies offline Ed25519 Spend Lease signatures and rejects expired leases', () => {
    const { publicKey, privateKey } = generateEd25519KeypairPem();
    const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const validPayload = Buffer.from(
      JSON.stringify({
        iss: 'openpo-spend-lease',
        jti: 'jti-123',
        sub: 'ws-1',
        po_id: 'po-1',
        po_number: 'PO-2026-00001',
        vendor_vat_id: 'DE812871812',
        max_amount_minor: '20000',
        currency: 'EUR',
        iat: now,
        exp: now + 900,
      })
    ).toString('base64url');
    const validSig = crypto
      .sign(null, Buffer.from(`${header}.${validPayload}`), privateKey)
      .toString('base64url');

    const verified = verifySpendLeaseSignature(`${header}.${validPayload}.${validSig}`, publicKey);
    expect(verified.po_number).toBe('PO-2026-00001');

    const expiredPayload = Buffer.from(
      JSON.stringify({
        iss: 'openpo-spend-lease',
        jti: 'jti-expired',
        sub: 'ws-1',
        po_id: 'po-1',
        po_number: 'PO-2026-00001',
        vendor_vat_id: 'DE812871812',
        max_amount_minor: '20000',
        currency: 'EUR',
        iat: now - 1200,
        exp: now - 10,
      })
    ).toString('base64url');
    const expiredSig = crypto
      .sign(null, Buffer.from(`${header}.${expiredPayload}`), privateKey)
      .toString('base64url');

    expect(() =>
      verifySpendLeaseSignature(`${header}.${expiredPayload}.${expiredSig}`, publicKey)
    ).toThrow('SPEND_LEASE_EXPIRED');
  });

  it('isolates Cloudflare R2 Bucket Lock vs S3 Compliance Object Lock headers in dual-mode WORM adapter', async () => {
    const sentInputs: any[] = [];
    const mockClient = {
      send: async (cmd: any) => {
        sentInputs.push(cmd.input);
        return {};
      },
    };

    const bytes = new Uint8Array([1, 2, 3, 4]);
    const sha256Hex = crypto.createHash('sha256').update(bytes).digest('hex');

    const r2Adapter = createWormStorageAdapter(
      {
        provider: 'r2_bucket_lock',
        bucket: 'openpo-worm-eu',
        region: 'auto',
        keyPrefix: 'invoices/',
      },
      mockClient as any
    );
    const r2Uri = await r2Adapter.putImmutable({
      key: 'ws-1/inv.xml',
      bytes,
      contentType: 'application/xml',
      sha256Hex,
      retentionYears: 8,
    });
    expect(r2Uri).toBe('s3://openpo-worm-eu/invoices/ws-1/inv.xml');
    expect(sentInputs[0].IfNoneMatch).toBe('*');
    expect(sentInputs[0].ObjectLockMode).toBeUndefined();

    const s3Adapter = createWormStorageAdapter(
      {
        provider: 's3_object_lock',
        bucket: 'openpo-worm-eu',
        region: 'eu-central-1',
        keyPrefix: 'invoices/',
      },
      mockClient as any
    );
    await s3Adapter.putImmutable({
      key: 'invoices/ws-1/inv2.xml',
      bytes,
      contentType: 'application/xml',
      sha256Hex,
      retentionYears: 8,
    });
    expect(sentInputs[1].Key).toBe('invoices/ws-1/inv2.xml');
    expect(sentInputs[1].ObjectLockMode).toBe('COMPLIANCE');
    expect(sentInputs[1].ObjectLockRetainUntilDate).toBeInstanceOf(Date);
  });

  it('blocks EN 16931 BR-CO-13/BR-CO-15 gross-inflation SEPA spoofing and negative VAT attacks', () => {
    const baseInvoice = {
      sourceFormat: 'xrechnung_ubl' as const,
      profileUrn: null,
      invoiceNumber: 'INV-2026-900',
      invoiceTypeCode: '380',
      precedingInvoiceNumber: null,
      issueDate: '2026-12-04',
      currency: 'EUR',
      buyerReference: 'ENG-INFRA',
      poReferenceRaw: 'PO-2026-00001',
      sellerVatId: 'DE812871812',
      sellerIbanHash: 'abc',
      docAllowancesMinor: 0n,
      docChargesMinor: 0n,
      totalNetMinor: 20_000n,
      totalVatMinor: 3_800n,
      totalGrossMinor: 23_800n,
      prepaidMinor: 0n, roundingMinor: 0n, duePayableMinor: 23_800n,
      sellerPostalCountry: 'DE', buyerPostalCountry: 'DE',
      rawXmlSha256: 'sha',
      lines: [
        {
          invoiceLineId: '1',
          poLineRef: 1,
          sku: 'NODE-01',
          description: 'Compute Node',
          uomCode: 'C62',
          qtyInvoicedMicro: 10_000_000n,
          unitPriceMinor: 2_000n,
          lineNetMinor: 20_000n,
        },
      ],
    };

    expect(validateEn16931Arithmetic(baseInvoice)).toEqual([]);

    // Attacker leaves Net matching PO (€200) but inflates Gross wired via SEPA to €99,999
    const grossSpoof = validateEn16931Arithmetic({
      ...baseInvoice,
      totalGrossMinor: 9_999_900n,
    });
    expect(grossSpoof.map((e) => e.code)).toContain('EN16931_GROSS_MATH_MISMATCH');

    // Attacker pads header net total above sum(lines) + charges - allowances
    const netSpoof = validateEn16931Arithmetic({
      ...baseInvoice,
      totalNetMinor: 20_400n,
      totalGrossMinor: 24_200n,
    });
    expect(netSpoof.map((e) => e.code)).toContain('EN16931_NET_MATH_MISMATCH');

    // Negative VAT on commercial invoice 380 rejected
    const negVat = validateEn16931Arithmetic({
      ...baseInvoice,
      totalVatMinor: -100n,
      totalGrossMinor: 19_900n,
    });
    expect(negVat.map((e) => e.code)).toContain('NEGATIVE_VAT_ON_INVOICE');

    // Pass 8: Per-line BR-CO-10 math mismatch, empty lines, negative allowances/charges, negative qty
    const lineMathSpoof = validateEn16931Arithmetic({
      ...baseInvoice,
      lines: [
        { ...baseInvoice.lines[0], lineNetMinor: 15_000n },
        { ...baseInvoice.lines[0], invoiceLineId: '2', lineNetMinor: 5_000n },
      ],
    });
    expect(lineMathSpoof.map((e) => e.code)).toContain('EN16931_LINE_MATH_MISMATCH');

    expect(
      validateEn16931Arithmetic({ ...baseInvoice, lines: [], totalNetMinor: 0n, totalVatMinor: 0n, totalGrossMinor: 0n }).map((e) => e.code)
    ).toContain('NO_INVOICE_LINES');

    expect(
      validateEn16931Arithmetic({ ...baseInvoice, docAllowancesMinor: -100n }).map((e) => e.code)
    ).toContain('NEGATIVE_ALLOWANCE_OR_CHARGE');

    expect(
      validateEn16931Arithmetic({
        ...baseInvoice,
        lines: [{ ...baseInvoice.lines[0], qtyInvoicedMicro: -1_000_000n }],
      }).map((e) => e.code)
    ).toContain('NEGATIVE_LINE_VALUE');
  });

  it('prevents SEPA XML entity truncation on 70-char boundary, validates dates/BIC, and enforces local_fs WORM immutability', async () => {
    const longAmpName = `${'A'.repeat(69)}&Co GmbH`;
    const xml = buildSepaPain001v09Xml({
      messageId: 'OPENPO-AMP-TEST',
      executionDateIso: '2026-12-04',
      debtorName: 'Acme & Sons',
      debtorIban: 'DE89370400440532013000',
      debtorBic: 'COBADEFFXXX',
      transfers: [
        {
          endToEndId: '!!!', // strips to empty -> must default to NOTPROVIDED
          amountMinor: 1000n,
          currency: 'EUR',
          creditorName: longAmpName,
          creditorIban: 'DE89370400440532013000',
          remittanceText: 'Invoice <1> & "2"',
        },
      ],
    });
    expect(xml).toContain(`<Nm>${'A'.repeat(69)}&amp;</Nm>`);
    expect(xml).toContain('<EndToEndId>NOTPROVIDED</EndToEndId>');
    expect(xml).toContain('<BICFI>COBADEFFXXX</BICFI>');

    expect(() =>
      buildSepaPain001v09Xml({
        messageId: 'BAD-DATE',
        executionDateIso: '2026-12-04</Dt><Inject/>',
        debtorName: 'Acme',
        debtorIban: 'DE89370400440532013000',
        transfers: [
          {
            endToEndId: 'PO-1',
            amountMinor: 100n,
            currency: 'EUR',
            creditorName: 'Vendor',
            creditorIban: 'DE89370400440532013000',
            remittanceText: 'Ref',
          },
        ],
      })
    ).toThrow('INVALID_EXECUTION_DATE');

    expect(() => decryptSensitiveField(Buffer.from('short'), '0'.repeat(64), 'ws')).toThrow(
      'INVALID_ENCRYPTED_BLOB'
    );

    const tmpWorm = await fs.mkdtemp(path.join(os.tmpdir(), 'openpo-worm-test-'));
    try {
      const adapter = createWormStorageAdapter({
        provider: 'local_fs',
        bucket: 'local',
        region: 'local',
        localDir: tmpWorm,
      });
      const bytes = new Uint8Array(Buffer.from('<Invoice/>', 'utf8'));
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      const uri = await adapter.putImmutable({
        key: 'ws-1/inv.xml',
        bytes,
        contentType: 'application/xml',
        sha256Hex: sha,
        retentionYears: 8,
      });
      expect(uri.startsWith('file://')).toBe(true);
      // Identical retry bytes succeed idempotently (safe recovery after transient DB failure)
      const uriRetry = await adapter.putImmutable({
        key: 'ws-1/inv.xml',
        bytes,
        contentType: 'application/xml',
        sha256Hex: sha,
        retentionYears: 8,
      });
      expect(uriRetry).toBe(uri);
      // Overwriting with different bytes must be rejected (immutable first-write wins)
      const tampered = new Uint8Array(Buffer.from('<Invoice tampered="1"/>', 'utf8'));
      const tamperedSha = crypto.createHash('sha256').update(tampered).digest('hex');
      await expect(
        adapter.putImmutable({
          key: 'ws-1/inv.xml',
          bytes: tampered,
          contentType: 'application/xml',
          sha256Hex: tamperedSha,
          retentionYears: 8,
        })
      ).rejects.toThrow('WORM_KEY_COLLISION_DIFFERENT_BYTES');
      // Path traversal must be rejected
      await expect(
        adapter.putImmutable({
          key: '../../escape.xml',
          bytes,
          contentType: 'application/xml',
          sha256Hex: sha,
          retentionYears: 8,
        })
      ).rejects.toThrow('WORM_INVALID_KEY_PATH');
    } finally {
      await fs.rm(tmpWorm, { recursive: true, force: true });
    }
  });
});
