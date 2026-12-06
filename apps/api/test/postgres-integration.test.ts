import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq } from 'drizzle-orm';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as schema from '@openpo/db';
import { runProdMigrations } from '../../../packages/db/src/migrate-prod';
import { sha256Iban, parseEn16931Document, buildXRechnungCiiXml } from '@openpo/einvoice';
import {
  fundBudgetPeriod,
  getBudgetBalances,
  submitRequisitionWithAntiSmurfing,
  issuePurchaseOrderV2,
  approveAndIssueRequisitionV2,
  logValidatedReceipt,
  mintSpendLeaseForPo,
  redeemSpendLease,
  ingestAndRunThreeWayMatch,
  overrideHeldInvoiceMatch,
  exportSepaBatchVerified,
  exportApprovedVouchersAtomic,
  cancelPurchaseOrder,
  scanUpcomingRenewalTraps,
  markRenewalContractsAlerted,
  purgeExpiredDemoWorkspaces,
  encryptSensitiveField,
  generateEd25519KeypairPem,
  createWormStorageAdapter,
} from '@openpo/core';
import { createOpenPoApp } from '../src/app';
import { generateAdminApiKey, generateAgentApiKey } from '../src/middleware/auth';

const DATABASE_URL = process.env.DATABASE_URL;

function buildUblInvoice(params: {
  invoiceNumber: string;
  poNumber: string;
  vatId: string;
  iban: string;
  qty: string;
  unitPrice: string;
  net: string;
  vat: string;
  gross: string;
  typeCode?: '380' | '381';
  precedingInvoiceNumber?: string;
}): string {
  const isCredit = params.typeCode === '381';
  const root = isCredit ? 'CreditNote' : 'Invoice';
  const typeTag = isCredit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode';
  const lineTag = isCredit ? 'CreditNoteLine' : 'InvoiceLine';
  const qtyTag = isCredit ? 'CreditedQuantity' : 'InvoicedQuantity';
  const billingRef = params.precedingInvoiceNumber
    ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${params.precedingInvoiceNumber}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<ubl:${root} xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:${root}-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>${params.invoiceNumber}</cbc:ID>
  <cbc:IssueDate>${new Date().toISOString().slice(0, 10)}</cbc:IssueDate>
  <cbc:${typeTag}>${params.typeCode ?? '380'}</cbc:${typeTag}>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:OrderReference><cbc:ID>${params.poNumber}</cbc:ID></cac:OrderReference>
  ${billingRef}
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme>
    <cbc:CompanyID>${params.vatId}</cbc:CompanyID>
    <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
  </cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>${params.iban}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">${params.vat}</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">${params.net}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">${params.gross}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">${params.gross}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:${lineTag}>
    <cbc:ID>1</cbc:ID>
    <cbc:${qtyTag} unitCode="C62">${params.qty}</cbc:${qtyTag}>
    <cbc:LineExtensionAmount currencyID="EUR">${params.net}</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>1</cbc:LineID></cac:OrderLineReference>
    <cac:Item><cbc:Name>Compute Node</cbc:Name><cac:SellersItemIdentification><cbc:ID>NODE-01</cbc:ID></cac:SellersItemIdentification></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">${params.unitPrice}</cbc:PriceAmount></cac:Price>
  </cac:${lineTag}>
</ubl:${root}>`;
}

describe.skipIf(!DATABASE_URL)('OpenPO v2 Live PostgreSQL Integration Suite', () => {
  let sqlClient: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let wormDir: string;
  const masterKey = crypto.randomBytes(32).toString('hex');
  const keypair = generateEd25519KeypairPem();
  const vendorVat = 'DE812871812';
  const vendorIban = 'DE89370400440532013000';
  const fraudIban = 'DE44500105175407324931';

  beforeAll(async () => {
    // Run migrations twice to verify advisory-locked idempotency
    await runProdMigrations();
    await runProdMigrations();

    sqlClient = postgres(DATABASE_URL!, { max: 5 });
    db = drizzle(sqlClient, { schema });
    wormDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openpo-pg-worm-'));
  });

  afterAll(async () => {
    await sqlClient?.end({ timeout: 5 });
    if (wormDir) await fs.rm(wormDir, { recursive: true, force: true });
  });

  it('upgrades a populated pre-16 ledger without assuming a payable amount or replaying historical exports', async () => {
    const migrationDirectory = path.resolve('packages/db/migrations');
    const before16 = (await fs.readdir(migrationDirectory)).filter((file) => /^000[0-3]_.*\.sql$/.test(file)).sort();
    const upgrade = await fs.readFile(path.join(migrationDirectory, '0004_pass16_hardening.sql'), 'utf8');
    const namespace = 'upgrade_' + crypto.randomUUID().replace(/-/g, '');
    const rollback = new Error('ISOLATED_UPGRADE_COMPLETE');
    await expect(sqlClient.begin(async (tx) => {
      await tx.unsafe(`CREATE SCHEMA ${namespace}`);
      await tx.unsafe(`SET LOCAL search_path TO ${namespace}, public`);
      for (const file of before16) await tx.unsafe(await fs.readFile(path.join(migrationDirectory, file), 'utf8'));
      const [ws] = await tx`INSERT INTO workspaces(name) VALUES ('Upgrade fixture') RETURNING id`;
      for (const status of ['matched_auto', 'exported']) {
        await tx`INSERT INTO inbound_invoices(workspace_id, source_format, invoice_number, issue_date, currency,
          total_net_minor, total_vat_minor, total_gross_minor, raw_xml_sha256, worm_archive_uri, match_status)
          VALUES (${ws.id}, 'ubl', ${status}, CURRENT_DATE, 'EUR', 10000, 1900, 11900, ${status}, 'test', ${status})`;
      }
      await tx.unsafe(upgrade);
      const rows = await tx`SELECT match_status, due_payable_minor, sepa_hold_reason, matched_vendor_iban_hash
        FROM inbound_invoices ORDER BY match_status`;
      expect(rows.map((row) => row.match_status)).toEqual(['exported', 'matched_auto']);
      for (const row of rows) {
        expect(row.due_payable_minor).toBeNull();
        expect(row.matched_vendor_iban_hash).toBeNull();
        expect(row.sepa_hold_reason).toBe('LEGACY_PAYABLE_UNVERIFIED');
      }
      throw rollback;
    })).rejects.toBe(rollback);
  });

  it('enforces PostgreSQL zero-sum double-entry and GoBD append-only immutability triggers', async () => {
    const year = new Date().getUTCFullYear();
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ name: 'Trigger Test GmbH', baseCurrency: 'EUR', planTier: 'scale' })
      .returning();

    const [period] = await db
      .insert(schema.budgetPeriods)
      .values({
        workspaceId: ws.id,
        costCenterCode: 'TRIG-01',
        name: `FY${year} Trigger Check`,
        currency: 'EUR',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        allocatedMinor: 100_000n,
        ownerUserId: crypto.randomUUID(),
      })
      .returning();

    // Unbalanced batch must be rejected by DEFERRABLE trg_budget_batch_balanced on COMMIT
    await expect(
      db.transaction(async (tx) => {
        const [batch] = await tx
          .insert(schema.budgetJournalBatches)
          .values({
            workspaceId: ws.id,
            budgetPeriodId: period.id,
            eventType: 'allocation',
            referenceType: 'budget',
            referenceId: period.id,
            idempotencyKey: `unbalanced-${crypto.randomUUID()}`,
          })
          .returning();
        await tx.insert(schema.budgetLedgerLines).values([
          { batchId: batch.id, budgetPeriodId: period.id, bucket: 'funding_source', deltaMinor: -1000n },
          { batchId: batch.id, budgetPeriodId: period.id, bucket: 'available', deltaMinor: 999n },
        ]);
      })
    ).rejects.toThrow(/Unbalanced budget journal batch/);

    // Balanced funding succeeds and becomes append-only (UPDATE & DELETE blocked by GoBD trigger)
    const funded = await fundBudgetPeriod(db, {
      workspaceId: ws.id,
      budgetPeriodId: period.id,
      amountMinor: 100_000n,
      idempotencyKey: `fund-${period.id}`,
    });
    expect(funded.alreadyFunded).toBe(false);

    await expect(
      db
        .update(schema.budgetLedgerLines)
        .set({ deltaMinor: 999_999n })
        .where(eq(schema.budgetLedgerLines.batchId, funded.batchId))
    ).rejects.toThrow(/append-only/);

    await expect(
      db.delete(schema.budgetJournalBatches).where(eq(schema.budgetJournalBatches.id, funded.batchId))
    ).rejects.toThrow(/append-only/);
  });

  it('runs the full hardened procurement, matching, credit-note, SEPA, DATEV, lease, cancellation, watchdog, and scope-revocation lifecycle', async () => {
    const year = new Date().getUTCFullYear();
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ name: 'Integration Robotics GmbH', baseCurrency: 'EUR', planTier: 'scale' })
      .returning();

    const [period] = await db
      .insert(schema.budgetPeriods)
      .values({
        workspaceId: ws.id,
        costCenterCode: 'ENG-CORE',
        name: `Engineering FY${year}`,
        currency: 'EUR',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        allocatedMinor: 100_000n, // €1,000.00
        ownerUserId: crypto.randomUUID(),
      })
      .returning();

    await fundBudgetPeriod(db, {
      workspaceId: ws.id,
      budgetPeriodId: period.id,
      amountMinor: 100_000n,
      idempotencyKey: `int-fund-${period.id}`,
    });

    await db.insert(schema.agentSpendPolicies).values({
      workspaceId: ws.id,
      agentId: 'ops-agent-int',
      maxSinglePoMinor: 25_000n,
      maxRolling24hMinor: 40_000n,
      maxSameVendor7dMinor: 35_000n,
      allowedCostCenters: ['ENG-CORE'],
    });

    const [vendor] = await db
      .insert(schema.vendors)
      .values({
        workspaceId: ws.id,
        legalName: 'Hetzner Integration GmbH',
        vatId: vendorVat,
        ibanHash: sha256Iban(vendorIban),
        ibanEncrypted: encryptSensitiveField(vendorIban, masterKey, ws.id),
        status: 'approved',
        portalEmail: 'billing@hetzner.example',
      })
      .returning();

    const adminKey = generateAdminApiKey();
    const agentKey = generateAgentApiKey();
    const [adminRow] = await db
      .insert(schema.apiKeys)
      .values({
        workspaceId: ws.id,
        keyPrefix: adminKey.keyPrefix,
        keyHash: adminKey.keyHash,
        agentId: 'finance-lead',
        requesterType: 'human',
        role: 'owner',
        scopes: ['finance:admin', 'mcp:read', 'mcp:write'],
      })
      .returning();
    await db.insert(schema.apiKeys).values({
      workspaceId: ws.id,
      keyPrefix: agentKey.keyPrefix,
      keyHash: agentKey.keyHash,
      agentId: 'ops-agent-int',
      requesterType: 'agent',
      role: 'agent',
      scopes: ['mcp:read', 'mcp:write'],
    });

    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });

    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
    });

    // 1. Auto-approved €200 requisition -> PO #1
    const req1 = await submitRequisitionWithAntiSmurfing(db, {
      workspaceId: ws.id,
      costCenterCode: 'ENG-CORE',
      vendorId: vendor.id,
      requesterType: 'agent',
      requesterId: 'ops-agent-int',
      justification: '10 compute nodes',
      currency: 'EUR',
      idempotencyKey: `req-1-${ws.id}`,
      lines: [
        {
          sku: 'NODE-01',
          description: 'Compute Node',
          qtyMicro: 10_000_000n,
          unitPriceMinor: 2_000n,
        },
      ],
    });
    expect(req1.status).toBe('approved');
    const po1 = await issuePurchaseOrderV2(db, { workspaceId: ws.id, requisitionId: req1.id });
    expect(po1.poNumber).toBe(`PO-${year}-00001`);

    // 2. Anti-smurfing escalates 2nd €200 req (200+200=400 > €350 7d same-vendor cap)
    const req2 = await submitRequisitionWithAntiSmurfing(db, {
      workspaceId: ws.id,
      costCenterCode: 'ENG-CORE',
      vendorId: vendor.id,
      requesterType: 'agent',
      requesterId: 'ops-agent-int',
      justification: 'Split order exceeding 7d vendor cap',
      currency: 'EUR',
      idempotencyKey: `req-2-${ws.id}`,
      lines: [
        {
          sku: 'NODE-01',
          description: 'Compute Node',
          qtyMicro: 10_000_000n,
          unitPriceMinor: 2_000n,
        },
      ],
    });
    expect(req2.status).toBe('pending_approval');
    expect(req2.escalationReasons.some((r) => r.startsWith('ANTI_SMURF_7D_VENDOR_CAP'))).toBe(true);

    // Approve & issue req2 atomically via single-tx helper
    const po2 = await approveAndIssueRequisitionV2(db, {
      workspaceId: ws.id,
      requisitionId: req2.id,
      approverUserId: adminRow.id,
    });
    expect(po2.poNumber).toBe(`PO-${year}-00002`);

    // 3. Mint & redeem single-use Ed25519 Spend Lease on PO #1; replay must fail
    const minted = await mintSpendLeaseForPo(db, {
      workspaceId: ws.id,
      poId: po1.id,
      privateKeyPem: keypair.privateKey,
    });
    const redeemed = await redeemSpendLease(db, {
      workspaceId: ws.id,
      token: minted.token,
      publicKeyPem: keypair.publicKey,
      vendorVatId: vendorVat,
      amountMinor: 20_000n,
      currency: 'EUR',
    });
    expect(redeemed.lease.status).toBe('redeemed');
    await expect(
      redeemSpendLease(db, {
        workspaceId: ws.id,
        token: minted.token,
        publicKeyPem: keypair.publicKey,
        vendorVatId: vendorVat,
        amountMinor: 20_000n,
        currency: 'EUR',
      })
    ).rejects.toThrow('SPEND_LEASE_ALREADY_REDEEMED_OR_REVOKED');

    // 4. Receipt logging + over-receipt guard
    await logValidatedReceipt(db, {
      workspaceId: ws.id,
      poNumber: po1.poNumber,
      recordedByType: 'agent',
      recordedById: 'ops-agent-int',
      lines: [{ lineNumber: 1, qtyAcceptedMicro: 10_000_000n, qtyRejectedMicro: 0n }],
    });
    await expect(
      logValidatedReceipt(db, {
        workspaceId: ws.id,
        poNumber: po1.poNumber,
        recordedByType: 'agent',
        recordedById: 'ops-agent-int',
        lines: [{ lineNumber: 1, qtyAcceptedMicro: 1_000_000n, qtyRejectedMicro: 0n }],
      })
    ).rejects.toThrow('OVER_RECEIPT_BLOCKED');

    // 5. Supplier portal blocks cross-PO reference spoofing BEFORE WORM write
    const spoofForm = new FormData();
    spoofForm.append(
      'invoice',
      new Blob(
        [
          buildUblInvoice({
            invoiceNumber: 'INV-SPOOF-PO',
            poNumber: po2.poNumber, // wrong PO for po1's portal token!
            vatId: vendorVat,
            iban: vendorIban,
            qty: '10',
            unitPrice: '20.00',
            net: '200.00',
            vat: '38.00',
            gross: '238.00',
          }),
        ],
        { type: 'application/xml' }
      ),
      'spoof.xml'
    );
    const spoofRes = await app.request(`/portal/o/${po1.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: spoofForm,
    });
    expect(spoofRes.status).toBe(422);
    expect(((await spoofRes.json()) as { error: string }).error).toBe('PO_REFERENCE_MISMATCH');

    // 6. Fraud IBAN swap held on exception_hold; credit note against held invoice MUST FAIL
    const fraudXml = buildUblInvoice({
      invoiceNumber: 'INV-FRAUD-01',
      poNumber: po1.poNumber,
      vatId: vendorVat,
      iban: fraudIban,
      qty: '10',
      unitPrice: '20.00',
      net: '200.00',
      vat: '38.00',
      gross: '238.00',
    });
    const fraudForm = new FormData();
    fraudForm.append('invoice', new Blob([fraudXml], { type: 'application/xml' }), 'fraud.xml');
    const fraudRes = await app.request(`/portal/o/${po1.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: fraudForm,
    });
    // Pass 16 Oracle Closure: production Supplier Portal returns neutral 202 without leaking CRITICAL_IBAN_MISMATCH
    expect(fraudRes.status).toBe(202);
    const fraudParsed = (await fraudRes.json()) as {
      status: string;
      exceptions?: unknown;
    };
    expect(fraudParsed.status).toBe('received');
    expect(fraudParsed.exceptions).toBeUndefined();

    // Internally, the DB strictly holds the invoice with CRITICAL_IBAN_MISMATCH
    const [heldInv] = await db
      .select()
      .from(schema.inboundInvoices)
      .where(eq(schema.inboundInvoices.invoiceNumber, 'INV-FRAUD-01'));
    expect(heldInv.matchStatus).toBe('exception_hold');
    const [heldMatchRow] = await db
      .select()
      .from(schema.threeWayMatches)
      .where(eq(schema.threeWayMatches.invoiceId, heldInv.id));
    expect(
      ((heldMatchRow.exceptionsJson as Array<{ code: string }>) ?? []).map((e) => e.code)
    ).toContain('CRITICAL_IBAN_MISMATCH');

    // Override on IBAN fraud MUST fail without confirmIbanVerifiedOutOfBand: true
    await expect(
      overrideHeldInvoiceMatch(db, {
        workspaceId: ws.id,
        invoiceId: heldInv.id,
        approverUserId: adminRow.id,
        overrideReason: 'Attempting override without callback check',
        closePoOnMatch: false,
      })
    ).rejects.toThrow('IBAN_FRAUD_HOLD');

    // Credit note targeting the UNMATCHED (exception_hold) invoice must fail!
    const cnAgainstHeld = await parseEn16931Document(
      Buffer.from(
        buildUblInvoice({
          invoiceNumber: 'CN-HELD-01',
          poNumber: po1.poNumber,
          vatId: vendorVat,
          iban: vendorIban,
          qty: '1',
          unitPrice: '20.00',
          net: '20.00',
          vat: '3.80',
          gross: '23.80',
          typeCode: '381',
          precedingInvoiceNumber: 'INV-FRAUD-01',
        }),
        'utf8'
      ),
      'application/xml'
    );
    const cnHeldRes = await ingestAndRunThreeWayMatch(db, {
      workspaceId: ws.id,
      invoice: cnAgainstHeld,
      wormArchiveUri: 'file:///tmp/cn-held',
    });
    expect(cnHeldRes.outcome).toBe('fail');
    expect(cnHeldRes.exceptions[0]?.actual).toContain('PRECEDING_INVOICE_NOT_MATCHED');

    // 7. Clean XRechnung matches & liquidates PO #1
    const cleanXml = buildUblInvoice({
      invoiceNumber: 'INV-CLEAN-01',
      poNumber: po1.poNumber,
      vatId: vendorVat,
      iban: vendorIban,
      qty: '10',
      unitPrice: '20.00',
      net: '200.00',
      vat: '38.00',
      gross: '238.00',
    });
    const cleanForm = new FormData();
    cleanForm.append('invoice', new Blob([cleanXml], { type: 'application/xml' }), 'clean.xml');
    const cleanRes = await app.request(`/portal/o/${po1.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: cleanForm,
    });
    expect(cleanRes.status).toBe(202);

    // Re-serialized duplicate invoice number (extra whitespace -> different SHA-256) blocked pre-WORM with 409!
    const dupNumForm = new FormData();
    dupNumForm.append(
      'invoice',
      new Blob([`${cleanXml}\n<!-- re-serialized -->`], { type: 'application/xml' }),
      'clean-dup.xml'
    );
    const dupNumRes = await app.request(`/portal/o/${po1.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: dupNumForm,
    });
    expect(dupNumRes.status).toBe(409);

    // 8. Partial Credit Note (€120) against INV-CLEAN-01 (€200) succeeds; 2nd CN (€100) exceeds remaining €80 and FAILS!
    const cn1 = await parseEn16931Document(
      Buffer.from(
        buildUblInvoice({
          invoiceNumber: 'CN-VALID-01',
          poNumber: po1.poNumber,
          vatId: vendorVat,
          iban: vendorIban,
          qty: '6',
          unitPrice: '20.00',
          net: '120.00',
          vat: '22.80',
          gross: '142.80',
          typeCode: '381',
          precedingInvoiceNumber: 'INV-CLEAN-01',
        }),
        'utf8'
      ),
      'application/xml'
    );
    const cn1Res = await ingestAndRunThreeWayMatch(db, {
      workspaceId: ws.id,
      invoice: cn1,
      wormArchiveUri: 'file:///tmp/cn-valid-1',
    });
    expect(cn1Res.outcome).toBe('pass');

    const cn2Overflow = await parseEn16931Document(
      Buffer.from(
        buildUblInvoice({
          invoiceNumber: 'CN-OVERFLOW-02',
          poNumber: po1.poNumber,
          vatId: vendorVat,
          iban: vendorIban,
          qty: '5',
          unitPrice: '20.00',
          net: '100.00',
          vat: '19.00',
          gross: '119.00',
          typeCode: '381',
          precedingInvoiceNumber: 'INV-CLEAN-01',
        }),
        'utf8'
      ),
      'application/xml'
    );
    const cn2Res = await ingestAndRunThreeWayMatch(db, {
      workspaceId: ws.id,
      invoice: cn2Overflow,
      wormArchiveUri: 'file:///tmp/cn-overflow-2',
    });
    expect(cn2Res.outcome).toBe('fail');
    expect(cn2Res.exceptions[0]?.actual).toContain('CREDIT_EXCEEDS_PARENT_INVOICE');

    // Verify exact double-entry balances: 100k alloc - 20k PO1(liquidated) - 20k PO2(encumbered) + 12k CN1 = 72k avail, 20k encumb, 8k actual
    const balMid = await getBudgetBalances(db, period.id);
    expect(balMid).toEqual({
      availableMinor: 72_000n,
      encumberedMinor: 20_000n,
      actualMinor: 8_000n,
    });

    // 9. The €142.80 linked credit makes the full €238.00 unsafe to pay automatically.
    const sepaBatch = await exportSepaBatchVerified(db, {
      workspaceId: ws.id,
      masterKeyHex: masterKey,
      debtorName: 'Integration Robotics GmbH',
      debtorIban: vendorIban,
    });
    expect(sepaBatch.count).toBe(0);
    expect(sepaBatch.withheld).toEqual([{ reason: 'LINKED_CREDIT_RECONCILIATION', count: 1 }]);
    expect(sepaBatch.xml).toBe('');
    expect(sepaBatch.xml).not.toContain('CN-VALID-01');

    // Second SEPA export returns 0 (atomic skip-locked export)
    const sepaSecond = await exportSepaBatchVerified(db, {
      workspaceId: ws.id,
      masterKeyHex: masterKey,
      debtorName: 'Integration Robotics GmbH',
      debtorIban: vendorIban,
    });
    expect(sepaSecond.count).toBe(0);

    // Pass 16 Decoupled Exports: Accounting CSV picks up BOTH INV-CLEAN-01 and CN-VALID-01 (SEPA did NOT steal INV-CLEAN-01!)
    const datevBatch = await exportApprovedVouchersAtomic(db, {
      workspaceId: ws.id,
      format: 'datev_csv',
    });
    expect(datevBatch.count).toBe(2);
    expect(datevBatch.batchId).toBeTruthy();
    expect(String(datevBatch.payload)).toContain('238,00;238,00;H;EUR;');
    expect(String(datevBatch.payload)).toContain('142,80;142,80;S;EUR;');

    // Second Accounting CSV export returns 0 (no duplicate accounting export)
    const datevSecond = await exportApprovedVouchersAtomic(db, {
      workspaceId: ws.id,
      format: 'datev_csv',
    });
    expect(datevSecond.count).toBe(0);

    // 10. Cancel PO #2 (with an active lease): releases €200 encumbrance & revokes lease
    const lease2 = await mintSpendLeaseForPo(db, {
      workspaceId: ws.id,
      poId: po2.id,
      privateKeyPem: keypair.privateKey,
    });
    const cancelled = await cancelPurchaseOrder(db, {
      workspaceId: ws.id,
      poId: po2.id,
      reason: 'Project cancelled',
    });
    expect(cancelled.releasedMinor).toBe(20_000n);
    const [revokedLease] = await db
      .select()
      .from(schema.spendLeases)
      .where(eq(schema.spendLeases.id, lease2.lease.id));
    expect(revokedLease.status).toBe('revoked');

    const balFinal = await getBudgetBalances(db, period.id);
    expect(balFinal).toEqual({
      availableMinor: 92_000n,
      encumberedMinor: 0n,
      actualMinor: 8_000n,
    });

    // 11. Renewal-Trap Watchdog detects 90-day notice contract renewing in 100 days (cancel deadline in 10 days!)
    const in100Days = new Date(Date.now() + 100 * 86_400_000).toISOString().slice(0, 10);
    await db.insert(schema.vendorContracts).values({
      workspaceId: ws.id,
      vendorId: vendor.id,
      annualValueMinor: 1_200_000n,
      renewalDate: in100Days,
      noticePeriodDays: 90,
      autoRenews: true,
    });
    const trapsBefore = await scanUpcomingRenewalTraps(db, ws.id, 60, { markAlerted: false });
    expect(trapsBefore).toHaveLength(1);
    await markRenewalContractsAlerted(
      db,
      ws.id,
      trapsBefore.map((t) => t.contractId)
    );
    const trapsAfter = await scanUpcomingRenewalTraps(db, ws.id, 60, { markAlerted: true });
    expect(trapsAfter).toHaveLength(0);

    // 12. Finance Admin key mint (read-only) + list + revoke immediately blocks MCP access
    const mintRes = await app.request('/api/v1/finance/agent-keys', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminKey.rawKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ agentId: 'readonly-bot', scopes: ['mcp:read'] }),
    });
    expect(mintRes.status).toBe(201);
    const mintedKey = (await mintRes.json()) as { id: string; apiKey: string };

    const listRes = await app.request('/api/v1/finance/agent-keys', {
      headers: { authorization: `Bearer ${adminKey.rawKey}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { keys: Array<{ id: string }> };
    expect(listBody.keys.some((k) => k.id === mintedKey.id)).toBe(true);

    const revokeRes = await app.request(`/api/v1/finance/agent-keys/${mintedKey.id}/revoke`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey.rawKey}` },
    });
    expect(revokeRes.status).toBe(200);

    const revokedMcpRes = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${mintedKey.apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(revokedMcpRes.status).toBe(401);
  });

  it('supports full self-serve Finance Admin onboarding, budget quotas, encrypted channels, /ready, and Stripe replay/out-of-order protection', async () => {
    const year = new Date().getUTCFullYear();
    const [ws] = await db
      .insert(schema.workspaces)
      .values({ name: 'Self-Serve GmbH', baseCurrency: 'EUR', planTier: 'free' })
      .returning();

    const adminKey = generateAdminApiKey();
    const [adminRow] = await db
      .insert(schema.apiKeys)
      .values({
        workspaceId: ws.id,
        keyPrefix: adminKey.keyPrefix,
        keyHash: adminKey.keyHash,
        agentId: 'cfo-owner',
        requesterType: 'human',
        role: 'owner',
        scopes: ['finance:admin', 'mcp:read', 'mcp:write'],
      })
      .returning();

    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });

    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
    });

    const authHeaders = {
      authorization: `Bearer ${adminKey.rawKey}`,
      'content-type': 'application/json',
    };

    // 1. Live DB readiness probe & security headers
    const readyRes = await app.request('/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await readyRes.json()).toMatchObject({ ok: true, db: 'connected' });

    // 2. Self-serve budget creation enforces Free-tier 1-budget cap + idempotent top-up
    const b1Res = await app.request('/api/v1/finance/budgets', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        costCenterCode: 'OPS-SELF',
        name: 'Self-Serve Ops',
        currency: 'EUR',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        allocatedMinor: '50000',
      }),
    });
    expect(b1Res.status).toBe(201);
    const b1 = (await b1Res.json()) as { budget: { id: string } };

    const b2Res = await app.request('/api/v1/finance/budgets', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        costCenterCode: 'OPS-SECOND',
        name: 'Blocked Free Budget',
        currency: 'EUR',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        allocatedMinor: '10000',
      }),
    });
    expect(b2Res.status).toBe(402);
    expect(((await b2Res.json()) as { error: string }).error).toContain(
      'PLAN_BUDGET_QUOTA_EXCEEDED'
    );

    const topup1 = await app.request(`/api/v1/finance/budgets/${b1.budget.id}/topup`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ amountMinor: '25000', idempotencyKey: `topup-${ws.id}-1` }),
    });
    expect(topup1.status).toBe(200);
    expect(((await topup1.json()) as { alreadyApplied: boolean }).alreadyApplied).toBe(false);

    const topupDup = await app.request(`/api/v1/finance/budgets/${b1.budget.id}/topup`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ amountMinor: '25000', idempotencyKey: `topup-${ws.id}-1` }),
    });
    expect(topupDup.status).toBe(200);
    expect(((await topupDup.json()) as { alreadyApplied: boolean }).alreadyApplied).toBe(true);
    expect((await getBudgetBalances(db, b1.budget.id)).availableMinor).toBe(75_000n);

    // 3. Self-serve vendor onboarding, Mod-97 IBAN validation & AES-256-GCM encryption
    const vCreateRes = await app.request('/api/v1/finance/vendors', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        legalName: 'Self-Serve Cloud GmbH',
        portalEmail: 'ar@selfserve-cloud.example',
        vatId: 'DE999888777',
      }),
    });
    expect(vCreateRes.status).toBe(201);
    const createdVendor = ((await vCreateRes.json()) as { vendor: { id: string; status: string } })
      .vendor;
    expect(createdVendor.status).toBe('pending_onboarding');

    const badIbanRes = await app.request(`/api/v1/finance/vendors/${createdVendor.id}/approve`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ iban: 'DE89370400440532013001' }), // invalid Mod-97 check digit
    });
    expect(badIbanRes.status).toBe(400);

    const goodApproveRes = await app.request(
      `/api/v1/finance/vendors/${createdVendor.id}/approve`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ iban: vendorIban }),
      }
    );
    expect(goodApproveRes.status).toBe(200);
    expect(
      ((await goodApproveRes.json()) as { vendor: { status: string; hasVerifiedIban: boolean } })
        .vendor
    ).toMatchObject({ status: 'approved', hasVerifiedIban: true });

    // 4. Agent policy upsert + self-lockout protection on admin key revocation
    const polRes = await app.request('/api/v1/finance/agent-policies/selfserve-bot', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        maxSinglePoMinor: '20000',
        maxRolling24hMinor: '50000',
        maxSameVendor7dMinor: '40000',
        allowedCostCenters: ['OPS-SELF'],
      }),
    });
    expect(polRes.status).toBe(200);

    const selfRevokeRes = await app.request(`/api/v1/finance/agent-keys/${adminRow.id}/revoke`, {
      method: 'POST',
      headers: authHeaders,
    });
    expect(selfRevokeRes.status).toBe(409);

    // 5. Encrypted notification channel, approver matrix & renewal contract -> overview hydration
    const chRes = await app.request('/api/v1/finance/notification-channels', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        channelType: 'slack',
        targetId: 'C01FINANCE',
        botToken: 'xoxb-fake-integration-token-123456',
      }),
    });
    expect(chRes.status).toBe(200);
    const chListRes = await app.request('/api/v1/finance/notification-channels', {
      headers: authHeaders,
    });
    const chListText = await chListRes.text();
    expect(chListText).toContain('C01FINANCE');
    expect(chListText).not.toContain('xoxb-fake-integration-token');

    const apprRes = await app.request('/api/v1/finance/approvers', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        channel: 'slack',
        externalUserId: 'U_CFO_01',
        maxApproveMinor: '500000',
      }),
    });
    expect(apprRes.status).toBe(200);

    const in20Days = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const contractRes = await app.request('/api/v1/finance/contracts', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        vendorId: createdVendor.id,
        annualValueMinor: '600000',
        renewalDate: in20Days,
        noticePeriodDays: 30,
      }),
    });
    expect(contractRes.status).toBe(201);

    const overviewRes = await app.request('/api/v1/finance/overview', { headers: authHeaders });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      vendors: unknown[];
      agentPolicies: unknown[];
      upcomingRenewals: unknown[];
    };
    expect(overview.vendors.length).toBeGreaterThanOrEqual(1);
    expect(overview.agentPolicies.length).toBeGreaterThanOrEqual(1);
    expect(overview.upcomingRenewals.length).toBeGreaterThanOrEqual(1);

    // 6. Stripe webhook replay deduplication & out-of-order subscription monotonicity
    const whSecret = 'whsec_pg_integration_secret';
    process.env.STRIPE_WEBHOOK_SECRET = whSecret;
    const signStripe = (payloadObj: Record<string, unknown>) => {
      const raw = JSON.stringify(payloadObj);
      const ts = Math.floor(Date.now() / 1000);
      const sig = crypto
        .createHmac('sha256', whSecret)
        .update(`${ts}.${raw}`, 'utf8')
        .digest('hex');
      return { raw, header: `t=${ts},v1=${sig}` };
    };

    const baseTs = Math.floor(Date.now() / 1000);
    const custId = `cus_int_${ws.id.slice(0, 8)}`;
    const checkoutEv = signStripe({
      id: `evt_checkout_${ws.id}`,
      type: 'checkout.session.completed',
      created: baseTs,
      data: {
        object: {
          customer: custId,
          subscription: `sub_${ws.id.slice(0, 8)}`,
          metadata: { workspace_id: ws.id, plan_tier: 'growth' },
        },
      },
    });
    const wh1 = await app.request('/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': checkoutEv.header, 'content-type': 'application/json' },
      body: checkoutEv.raw,
    });
    expect(wh1.status).toBe(200);
    expect(await wh1.json()).toEqual({ received: true, duplicate: false });

    // Exact replay must be deduplicated
    const wh1Dup = await app.request('/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': checkoutEv.header, 'content-type': 'application/json' },
      body: checkoutEv.raw,
    });
    expect(wh1Dup.status).toBe(200);
    expect(await wh1Dup.json()).toEqual({ received: true, duplicate: true });

    // Newer cancellation event (baseTs + 60) downgrades workspace to free/canceled
    const cancelEv = signStripe({
      id: `evt_cancel_${ws.id}`,
      type: 'customer.subscription.deleted',
      created: baseTs + 60,
      data: { object: { customer: custId } },
    });
    const whCancel = await app.request('/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': cancelEv.header, 'content-type': 'application/json' },
      body: cancelEv.raw,
    });
    expect(whCancel.status).toBe(200);

    // Stale out-of-order update (baseTs + 30) must NOT resurrect cancelled subscription
    const staleEv = signStripe({
      id: `evt_stale_${ws.id}`,
      type: 'customer.subscription.updated',
      created: baseTs + 30,
      data: {
        object: {
          id: `sub_${ws.id.slice(0, 8)}`,
          customer: custId,
          status: 'active',
          metadata: { plan_tier: 'scale' },
        },
      },
    });
    const whStale = await app.request('/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': staleEv.header, 'content-type': 'application/json' },
      body: staleEv.raw,
    });
    expect(whStale.status).toBe(200);

    const [wsAfter] = await db
      .select({ planTier: schema.workspaces.planTier, subscriptionStatus: schema.workspaces.subscriptionStatus })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, ws.id));
    expect(wsAfter).toEqual({ planTier: 'free', subscriptionStatus: 'canceled' });
  });

  it('enforces Pass 10 tenant-scoped idempotency, hashed portal token rotation + 410 lock, workspace timezone, and granular MCP scopes', async () => {
    const year = new Date().getUTCFullYear();
    const [wsA] = await db
      .insert(schema.workspaces)
      .values({ name: 'Tenant Alpha GmbH', baseCurrency: 'EUR', planTier: 'scale', timezone: 'Europe/Berlin' })
      .returning();
    const [wsB] = await db
      .insert(schema.workspaces)
      .values({ name: 'Tenant Beta GmbH', baseCurrency: 'EUR', planTier: 'scale', timezone: 'America/New_York' })
      .returning();

    const makeSetup = async (wsId: string, cc: string) => {
      const [p] = await db
        .insert(schema.budgetPeriods)
        .values({
          workspaceId: wsId,
          costCenterCode: cc,
          name: `${cc} FY${year}`,
          currency: 'EUR',
          periodStart: `${year}-01-01`,
          periodEnd: `${year}-12-31`,
          allocatedMinor: 50_000n,
          ownerUserId: crypto.randomUUID(),
        })
        .returning();
      const [v] = await db
        .insert(schema.vendors)
        .values({
          workspaceId: wsId,
          legalName: `Vendor ${cc}`,
          vatId: `DE${crypto.randomInt(100_000_000, 999_999_999)}`,
          ibanHash: sha256Iban(vendorIban),
          ibanEncrypted: encryptSensitiveField(vendorIban, masterKey, wsId),
          status: 'approved',
          portalEmail: 'v@example.com',
        })
        .returning();
      await db.insert(schema.agentSpendPolicies).values({
        workspaceId: wsId,
        agentId: 'shared-agent',
        maxSinglePoMinor: 25_000n,
        maxRolling24hMinor: 50_000n,
        maxSameVendor7dMinor: 50_000n,
        allowedCostCenters: [cc],
      });
      return { period: p, vendor: v };
    };

    const a = await makeSetup(wsA.id, 'ALPHA');
    const b = await makeSetup(wsB.id, 'BETA');

    // 1. Both tenants use the EXACT SAME idempotency keys with zero cross-tenant collision or leak
    const sharedFundKey = `shared-fund-${crypto.randomUUID()}`;
    const fundA = await fundBudgetPeriod(db, {
      workspaceId: wsA.id,
      budgetPeriodId: a.period.id,
      amountMinor: 50_000n,
      idempotencyKey: sharedFundKey,
    });
    const fundB = await fundBudgetPeriod(db, {
      workspaceId: wsB.id,
      budgetPeriodId: b.period.id,
      amountMinor: 50_000n,
      idempotencyKey: sharedFundKey,
    });
    expect(fundA.alreadyFunded).toBe(false);
    expect(fundB.alreadyFunded).toBe(false);
    expect(fundA.batchId).not.toBe(fundB.batchId);

    const sharedReqKey = `shared-req-${crypto.randomUUID()}`;
    const reqA = await submitRequisitionWithAntiSmurfing(db, {
      workspaceId: wsA.id,
      costCenterCode: 'ALPHA',
      vendorId: a.vendor.id,
      requesterType: 'agent',
      requesterId: 'shared-agent',
      justification: 'Tenant A order',
      currency: 'EUR',
      idempotencyKey: sharedReqKey,
      lines: [{ description: 'Item A', qtyMicro: 1_000_000n, unitPriceMinor: 5_000n }],
    });
    const reqB = await submitRequisitionWithAntiSmurfing(db, {
      workspaceId: wsB.id,
      costCenterCode: 'BETA',
      vendorId: b.vendor.id,
      requesterType: 'agent',
      requesterId: 'shared-agent',
      justification: 'Tenant B order',
      currency: 'EUR',
      idempotencyKey: sharedReqKey,
      lines: [{ description: 'Item B', qtyMicro: 1_000_000n, unitPriceMinor: 7_500n }],
    });
    expect(reqA.id).not.toBe(reqB.id);
    expect(reqA.workspaceId).toBe(wsA.id);
    expect(reqB.workspaceId).toBe(wsB.id);

    // 2. Hashed portal token persistence, rotation & terminal 410 lock on cancel
    const adminA = generateAdminApiKey();
    await db.insert(schema.apiKeys).values({
      workspaceId: wsA.id,
      keyPrefix: adminA.keyPrefix,
      keyHash: adminA.keyHash,
      agentId: 'owner-a',
      requesterType: 'human',
      role: 'owner',
      scopes: ['finance:admin'],
    });

    const poA = await issuePurchaseOrderV2(db, { workspaceId: wsA.id, requisitionId: reqA.id });
    expect(poA.supplierPortalToken).toBeTruthy();
    expect(poA.supplierPortalTokenHash).toHaveLength(64);
    expect(poA.supplierPortalTokenHash).not.toBe(poA.supplierPortalToken);

    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });
    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
    });

    // Side-effect-free GET works with original token
    const getOrig = await app.request(`/portal/o/${poA.supplierPortalToken}`);
    expect(getOrig.status).toBe(200);

    // Rotate portal token -> old token returns 404, new token returns 200
    const rotRes = await app.request(`/api/v1/finance/pos/${poA.id}/rotate-portal-token`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminA.rawKey}` },
    });
    expect(rotRes.status).toBe(200);
    const rotated = (await rotRes.json()) as { supplierPortalToken: string };
    expect(rotated.supplierPortalToken).not.toBe(poA.supplierPortalToken);

    expect((await app.request(`/portal/o/${poA.supplierPortalToken}`)).status).toBe(404);
    expect((await app.request(`/portal/o/${rotated.supplierPortalToken}`)).status).toBe(200);

    // Cancel PO -> portal link returns 410 Gone on both GET and POST
    await cancelPurchaseOrder(db, { workspaceId: wsA.id, poId: poA.id, reason: 'No longer needed' });
    expect((await app.request(`/portal/o/${rotated.supplierPortalToken}`)).status).toBe(410);
    expect(
      (await app.request(`/portal/o/${rotated.supplierPortalToken}/acknowledge`, { method: 'POST' }))
        .status
    ).toBe(410);

    // 3. Workspace IANA timezone update + granular requester-only MCP key scope enforcement
    const tzRes = await app.request('/api/v1/finance/workspace', {
      method: 'PUT',
      headers: { authorization: `Bearer ${adminA.rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ timezone: 'Europe/Zurich' }),
    });
    expect(tzRes.status).toBe(200);
    expect(((await tzRes.json()) as { workspace: { timezone: string } }).workspace.timezone).toBe(
      'Europe/Zurich'
    );

    const mintReqOnly = await app.request('/api/v1/finance/agent-keys', {
      method: 'POST',
      headers: { authorization: `Bearer ${adminA.rawKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        agentId: 'req-only-bot',
        scopes: ['budget:read', 'req:write'],
      }),
    });
    expect(mintReqOnly.status).toBe(201);
    const reqOnlyKey = ((await mintReqOnly.json()) as { apiKey: string }).apiKey;

    // Allowed: budget_check_availability (budget:read)
    const allowedBudget = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${reqOnlyKey}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'budget_check_availability',
          arguments: { cost_center_code: 'ALPHA', amount_minor: '1000', currency: 'EUR' },
        },
      }),
    });
    expect(allowedBudget.status).toBe(200);
    const budgetBody = (await allowedBudget.json()) as { result: { isError?: boolean } };
    expect(budgetBody.result.isError).toBeFalsy();

    // Denied: po_issue_to_vendor (requires po:issue)
    const deniedIssue = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${reqOnlyKey}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'po_issue_to_vendor', arguments: { requisition_id: reqA.id } },
      }),
    });
    expect(deniedIssue.status).toBe(200);
    const issueBody = (await deniedIssue.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(issueBody.result.isError).toBe(true);
    expect(issueBody.result.content[0]?.text).toContain('FORBIDDEN_SCOPE_REQUIRED');
    expect(issueBody.result.content[0]?.text).toContain('po:issue');
  });

  it('provisions a self-serve free workspace with starter budget, admin key, MCP key, and respects signup toggle (Pass 12)', async () => {
    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });
    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
      appBaseUrl: 'https://openpo.dev',
    });

    const signupRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Nordlicht Mittelstand GmbH',
        baseCurrency: 'EUR',
        timezone: 'Europe/Berlin',
        seedStarterData: true,
      }),
    });
    expect(signupRes.status).toBe(201);
    const created = (await signupRes.json()) as {
      workspace: { id: string; planTier: string; timezone: string };
      starterBudgetId: string | null;
      credentials: { adminApiKey: string; agentApiKey: string };
    };
    expect(created.workspace.planTier).toBe('free');
    expect(created.workspace.timezone).toBe('Europe/Berlin');
    expect(created.starterBudgetId).toBeTruthy();
    expect(created.credentials.adminApiKey.startsWith('opo_admin_')).toBe(true);
    expect(created.credentials.agentApiKey.startsWith('opo_live_')).toBe(true);

    // Admin key immediately unlocks finance overview + billing usage
    const overviewRes = await app.request('/api/v1/finance/overview', {
      headers: { authorization: `Bearer ${created.credentials.adminApiKey}` },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      budgets: Array<{ costCenterCode: string; availableMinor: string }>;
      agentPolicies: Array<{ agentId: string }>;
    };
    expect(overview.budgets.some((b) => b.costCenterCode === 'GENERAL' && b.availableMinor === '1000000')).toBe(
      true
    );
    expect(overview.agentPolicies.some((p) => p.agentId === 'agent-primary')).toBe(true);

    // Starter MCP key immediately works on /v1/mcp
    const mcpRes = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${created.credentials.agentApiKey}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'budget_check_availability',
          arguments: { cost_center_code: 'GENERAL', amount_minor: '5000', currency: 'EUR' },
        },
      }),
    });
    expect(mcpRes.status).toBe(200);
    const mcpBody = (await mcpRes.json()) as { result: { isError?: boolean } };
    expect(mcpBody.result.isError).toBeFalsy();

    // Pass 13: Full zero-touch browser lifecycle (Add IBAN-verified vendor -> Direct PO -> 1-click Receive -> Portal 3-way match)
    const addVendorRes = await app.request('/api/v1/finance/vendors', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${created.credentials.adminApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        legalName: 'NordCloud Rechenzentrum GmbH',
        portalEmail: 'billing@nordcloud.example',
        vatId: vendorVat,
        iban: vendorIban,
        approveImmediately: true,
      }),
    });
    expect(addVendorRes.status).toBe(201);
    const { vendor: newVendor } = (await addVendorRes.json()) as {
      vendor: { id: string; status: string; hasVerifiedIban: boolean };
    };
    expect(newVendor.status).toBe('approved');
    expect(newVendor.hasVerifiedIban).toBe(true);

    const directPoRes = await app.request('/api/v1/finance/pos', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${created.credentials.adminApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        costCenterCode: 'GENERAL',
        vendorId: newVendor.id,
        justification: 'Direct self-serve EU bare-metal order',
        currency: 'EUR',
        lines: [
          {
            description: 'EU Bare-Metal Node',
            qtyMicro: '10000000', // 10 units
            unitPriceMinor: '2000', // €20.00
          },
        ],
      }),
    });
    expect(directPoRes.status).toBe(201);
    const directPo = (await directPoRes.json()) as {
      poId: string;
      poNumber: string;
      supplierPortalToken: string;
    };
    expect(directPo.poNumber).toMatch(/^PO-\d{4}-00001$/);
    expect(directPo.supplierPortalToken).toBeTruthy();

    const recvRes = await app.request(`/api/v1/finance/pos/${directPo.poId}/receive`, {
      method: 'POST',
      headers: { authorization: `Bearer ${created.credentials.adminApiKey}` },
    });
    expect(recvRes.status).toBe(200);

    const invForm = new FormData();
    invForm.append(
      'invoice',
      new Blob(
        [
          buildUblInvoice({
            invoiceNumber: 'INV-SELF-SERVE-1',
            poNumber: directPo.poNumber,
            vatId: vendorVat,
            iban: vendorIban,
            qty: '10',
            unitPrice: '20.00',
            net: '200.00',
            vat: '38.00',
            gross: '238.00',
          }),
        ],
        { type: 'application/xml' }
      ),
      'self-serve.xml'
    );
    const portalMatchRes = await app.request(`/portal/o/${directPo.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: invForm,
    });
    expect(portalMatchRes.status).toBe(202);
    const portalMatch = (await portalMatchRes.json()) as {
      status: string;
      reference_id: string;
    };
    expect(portalMatch.status).toBe('received');
    expect(portalMatch.reference_id).toBeTruthy();

    // Respects OPENPO_ALLOW_PUBLIC_SIGNUP=false kill-switch
    const prevFlag = process.env.OPENPO_ALLOW_PUBLIC_SIGNUP;
    process.env.OPENPO_ALLOW_PUBLIC_SIGNUP = 'false';
    try {
      const blocked = await app.request('/api/v1/public/workspaces', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ companyName: 'Blocked Co' }),
      });
      expect(blocked.status).toBe(403);
    } finally {
      if (prevFlag === undefined) delete process.env.OPENPO_ALLOW_PUBLIC_SIGNUP;
      else process.env.OPENPO_ALLOW_PUBLIC_SIGNUP = prevFlag;
    }
  });

  it('provisions a 1-click interactive demo walkthrough workspace with open PO, escalated req & renewal trap (Pass 14)', async () => {
    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });
    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
      appBaseUrl: 'https://openpo.dev',
    });

    const demoRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.44' },
      body: JSON.stringify({
        companyName: 'Instant Demo GmbH',
        baseCurrency: 'EUR',
        timezone: 'Europe/Berlin',
        seedStarterData: true,
        seedDemoWalkthrough: true,
      }),
    });
    expect(demoRes.status).toBe(201);
    const demo = (await demoRes.json()) as {
      credentials: { adminApiKey: string };
      demoWalkthrough: { poNumber: string; supplierPortalPath: string; escalatedRequisitionId: string } | null;
    };
    expect(demo.demoWalkthrough).toBeTruthy();
    expect(demo.demoWalkthrough!.poNumber).toMatch(/^PO-\d{4}-00001$/);
    expect(demo.demoWalkthrough!.supplierPortalPath.startsWith('/o/')).toBe(true);

    const ovRes = await app.request('/api/v1/finance/overview', {
      headers: { authorization: `Bearer ${demo.credentials.adminApiKey}` },
    });
    expect(ovRes.status).toBe(200);
    const ov = (await ovRes.json()) as {
      openPurchaseOrders: Array<{ poNumber: string; status: string }>;
      pendingRequisitions: Array<{ id: string }>;
      upcomingRenewals: Array<{ vendorName: string }>;
    };
    expect(ov.openPurchaseOrders.some((p) => p.poNumber === demo.demoWalkthrough!.poNumber && p.status === 'received')).toBe(
      true
    );
    expect(ov.pendingRequisitions.some((r) => r.id === demo.demoWalkthrough!.escalatedRequisitionId)).toBe(
      true
    );
    expect(ov.upcomingRenewals.length).toBeGreaterThanOrEqual(1);

    // Supplier portal JSON endpoint for demo PO is live and shows Free-tier viral powered_by badge
    const demoToken = demo.demoWalkthrough!.supplierPortalPath.replace(/^\/o\//, '');
    const portalRes = await app.request(`/portal/o/${demoToken}`);
    expect(portalRes.status).toBe(200);
    const portalJson = (await portalRes.json()) as { po_number: string; powered_by: string | null };
    expect(portalJson.po_number).toBe(demo.demoWalkthrough!.poNumber);
    expect(portalJson.powered_by).toBeTruthy();
  });

  it('completes end-to-end PO-Flip XRechnung 3.0 IBAN-fraud hold + valid match -> SEPA pain.001 export on demo workspace (Pass 15)', async () => {
    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });
    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
      appBaseUrl: 'https://openpo.dev',
    });

    const demoRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.45' },
      body: JSON.stringify({
        companyName: 'PO-Flip E2E GmbH',
        baseCurrency: 'EUR',
        timezone: 'Europe/Berlin',
        seedStarterData: true,
        seedDemoWalkthrough: true,
      }),
    });
    expect(demoRes.status).toBe(201);
    const demo = (await demoRes.json()) as {
      credentials: { adminApiKey: string };
      demoWalkthrough: { poNumber: string; supplierPortalPath: string };
    };
    const demoToken = demo.demoWalkthrough.supplierPortalPath.replace(/^\/o\//, '');

    const portalRes = await app.request(`/portal/o/${demoToken}`);
    expect(portalRes.status).toBe(200);
    const po = (await portalRes.json()) as {
      buyer_name: string;
      vendor_name: string;
      po_number: string;
      currency: string;
      lines: Array<{
        line_number_bt132: number;
        sku: string | null;
        description: string;
        uom_code: string;
        qty_ordered_micro: string;
        unit_price_minor: string;
        vat_rate_bps: number;
      }>;
    };

    // 1) PO-Flip with hijacked attacker IBAN -> Gate 2 CRITICAL_IBAN_MISMATCH fraud hold (HTTP 422)
    const attackerIban = 'DE02120300000000202051';
    const fraudFlip = buildXRechnungCiiXml({
      buyerAddress: {street: 'Testweg 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE'},
      sellerAddress: {street: 'Testweg 2', city: 'Bonn', postalCode: '53111', countryCode: 'DE'},
      buyerEmail: 'buyer@example.test', sellerEmail: 'seller@example.test',
      sellerContactName: 'Test Accounting', sellerContactPhone: '+49 30 000000',
      invoiceNumber: 'FLIP-FRAUD-9001',
      issueDateIso: '2026-12-05',
      poNumber: po.po_number,
      buyerName: po.buyer_name,
      sellerName: po.vendor_name,
      sellerVatId: 'DE298765432',
      sellerIban: attackerIban,
      currency: po.currency,
      lines: po.lines.map((l) => ({
        poLineNumber: l.line_number_bt132,
        sku: l.sku,
        description: l.description,
        uomCode: l.uom_code,
        qtyMicro: l.qty_ordered_micro,
        unitPriceMinor: l.unit_price_minor,
        vatRateBps: l.vat_rate_bps,
      })),
    });
    const fraudForm = new FormData();
    fraudForm.append(
      'invoice',
      new File([fraudFlip.xml], fraudFlip.filename, { type: 'application/xml' })
    );
    const fraudUploadRes = await app.request(`/portal/o/${demoToken}/invoices`, {
      method: 'POST',
      body: fraudForm,
    });
    expect(fraudUploadRes.status).toBe(422);
    const fraudUploadJson = (await fraudUploadRes.json()) as {
      outcome: string;
      status: string;
      exceptions: Array<{ gate: number; code: string }>;
    };
    expect(fraudUploadJson.outcome).toBe('fail');
    expect(fraudUploadJson.status).toBe('received_under_review');
    expect(fraudUploadJson.exceptions.some((e) => e.gate === 2 && e.code === 'CRITICAL_IBAN_MISMATCH')).toBe(true);

    // 2) PO-Flip with verified demo vendor IBAN -> Passes all 6 gates (HTTP 200)
    const verifiedIban = 'DE89370400440532013000';
    const validFlip = buildXRechnungCiiXml({
      buyerAddress: {street: 'Testweg 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE'},
      sellerAddress: {street: 'Testweg 2', city: 'Bonn', postalCode: '53111', countryCode: 'DE'},
      buyerEmail: 'buyer@example.test', sellerEmail: 'seller@example.test',
      sellerContactName: 'Test Accounting', sellerContactPhone: '+49 30 000000',
      invoiceNumber: 'FLIP-OK-9002',
      issueDateIso: '2026-12-05',
      poNumber: po.po_number,
      buyerName: po.buyer_name,
      sellerName: po.vendor_name,
      sellerVatId: 'DE298765432',
      sellerIban: verifiedIban,
      currency: po.currency,
      lines: po.lines.map((l) => ({
        poLineNumber: l.line_number_bt132,
        sku: l.sku,
        description: l.description,
        uomCode: l.uom_code,
        qtyMicro: l.qty_ordered_micro,
        unitPriceMinor: l.unit_price_minor,
        vatRateBps: l.vat_rate_bps,
      })),
    });
    const validForm = new FormData();
    validForm.append(
      'invoice',
      new File([validFlip.xml], validFlip.filename, { type: 'application/xml' })
    );
    const validUploadRes = await app.request(`/portal/o/${demoToken}/invoices`, {
      method: 'POST',
      body: validForm,
    });
    expect(validUploadRes.status).toBe(200);
    const validUploadJson = (await validUploadRes.json()) as {
      outcome: string;
      status: string;
    };
    expect(validUploadJson.outcome).toBe('pass');
    expect(validUploadJson.status).toBe('received_verified');

    // 3) Export SEPA pain.001.001.09 XML -> wires ONLY verified invoice, never attacker IBAN
    const sepaRes = await app.request('/api/v1/finance/exports/sepa', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${demo.credentials.adminApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        debtorName: 'PO-Flip E2E GmbH',
        debtorIban: 'DE44500105175407324931',
      }),
    });
    expect(sepaRes.status).toBe(200);
    const sepaJson = (await sepaRes.json()) as { count: number; xml: string; batchId: string };
    expect(sepaJson.count).toBe(1);
    expect(sepaJson.batchId).toBeTruthy();
    expect(sepaJson.xml).toContain('pain.001.001.09');
    expect(sepaJson.xml).toContain(verifiedIban);
    expect(sepaJson.xml).not.toContain(attackerIban);
  });

  it('enforces Pass 16 P0 guarantees: BT-115 prepaid €19 SEPA, decoupled CSV+SEPA re-download, fail-closed IBAN, blocked-vendor halt, 7d watchdog cooldown, immutable audit & demo TTL purge', async () => {
    const wormStorage = createWormStorageAdapter({
      provider: 'local_fs',
      bucket: 'local',
      region: 'local',
      localDir: wormDir,
    });
    const app = createOpenPoApp({
      db,
      wormStorage,
      leasePrivateKeyPem: keypair.privateKey,
      masterKeyHex: masterKey,
      eeStatus: { mode: 'community_agpl', features: [] },
      allowedOrigins: 'http://localhost:3000',
      appBaseUrl: 'http://localhost:3000',
    });

    // 1. Create a real production workspace via public signup
    const wsRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Pass16 Audit Proof GmbH',
        baseCurrency: 'EUR',
        timezone: 'Europe/Berlin',
        seedStarterData: true,
        seedDemoWalkthrough: false,
      }),
    });
    expect(wsRes.status).toBe(201);
    const wsCreated = (await wsRes.json()) as {
      workspace: { id: string; isDemo: boolean };
      credentials: { adminApiKey: string };
    };
    expect(wsCreated.workspace.isDemo).toBe(false);
    const authHeaders = {
      authorization: `Bearer ${wsCreated.credentials.adminApiKey}`,
      'content-type': 'application/json',
    };

    // 2. Create & approve verified vendor + issue PO (€100 net) + log full receipt
    const verifiedIban = 'DE89370400440532013000';
    const vendorRes = await app.request('/api/v1/finance/vendors', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        legalName: 'Prepaid Supplier GmbH',
        portalEmail: 'ar@prepaid-supplier.example',
        vatId: 'DE298765432',
        iban: verifiedIban,
        approveImmediately: true,
      }),
    });
    expect(vendorRes.status).toBe(201);
    const { vendor } = (await vendorRes.json()) as { vendor: { id: string } };

    const poRes = await app.request('/api/v1/finance/pos', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        costCenterCode: 'GENERAL',
        vendorId: vendor.id,
        justification: 'Prepaid milestone order',
        lines: [{ description: 'Milestone 1', qtyMicro: '1000000', unitPriceMinor: '10000' }],
      }),
    });
    expect(poRes.status).toBe(201);
    const po = (await poRes.json()) as { poId: string; poNumber: string; supplierPortalToken: string };

    const recRes = await app.request(`/api/v1/finance/pos/${po.poId}/receive`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ deliveryNoteRef: 'DN-P16-1' }),
    });
    expect(recRes.status).toBe(200);

    // 3. Fail-closed check: invoice OMITTING IBAN must be placed on exception_hold (MISSING_INVOICE_IBAN_HOLD)
    const noIbanCii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>INV-NO-IBAN-01</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261205</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Milestone 1</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Prepaid Supplier GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Pass16 Audit Proof GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${po.poNumber}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>119.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
    const noIbanParsed = await parseEn16931Document(Buffer.from(noIbanCii, 'utf8'), 'application/xml');
    const noIbanMatch = await ingestAndRunThreeWayMatch(db, {
      workspaceId: wsCreated.workspace.id,
      invoice: noIbanParsed,
      wormArchiveUri: 'file:///tmp/no-iban-test',
      poNumberHint: po.poNumber,
    });
    expect(noIbanMatch.outcome).toBe('fail');
    expect(noIbanMatch.exceptions.some((e) => e.code === 'MISSING_INVOICE_IBAN_HOLD')).toBe(true);

    // 4. Prepaid €119 gross - €100 prepaid = €19 due -> Accounting CSV FIRST, then SEPA SECOND -> BOTH export & SEPA wires €19.00!
    const prepaidCii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>INV-PREPAID-19-LIVE</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261205</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Milestone 1</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Prepaid Supplier GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Pass16 Audit Proof GmbH</ram:Name>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${po.poNumber}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${verifiedIban}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>100.00</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>19.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
    const prepaidForm = new FormData();
    prepaidForm.append('invoice', new File([prepaidCii], 'prepaid.xml', { type: 'application/xml' }));
    const prepaidUpRes = await app.request(`/portal/o/${po.supplierPortalToken}/invoices`, {
      method: 'POST',
      body: prepaidForm,
    });
    expect(prepaidUpRes.status).toBe(202);

    // Export Accounting CSV FIRST
    const csvRes = await app.request('/api/v1/finance/exports/datev', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(csvRes.status).toBe(200);
    const csvJson = (await csvRes.json()) as { count: number; batchId: string; payload: string; sha256: string };
    expect(csvJson.count).toBe(1);
    expect(csvJson.payload).toContain('119,00;19,00;H;EUR;');

    const previousLiveSepa = process.env.OPENPO_LIVE_SEPA_ENABLED;
    try {
      process.env.OPENPO_LIVE_SEPA_ENABLED = 'false';
      await expect(exportSepaBatchVerified(db, {
        workspaceId: wsCreated.workspace.id, masterKeyHex: masterKey,
        debtorName: 'Pass16 test', debtorIban: verifiedIban,
      })).rejects.toThrow('LIVE_SEPA_EXPORT_PAUSED');
    } finally {
      if (previousLiveSepa === undefined) delete process.env.OPENPO_LIVE_SEPA_ENABLED;
      else process.env.OPENPO_LIVE_SEPA_ENABLED = previousLiveSepa;
    }
    const [[beforePayment], [beforeVendor]] = await Promise.all([
      db.select().from(schema.inboundInvoices).where(and(eq(schema.inboundInvoices.workspaceId, wsCreated.workspace.id), eq(schema.inboundInvoices.invoiceNumber, 'INV-PREPAID-19-LIVE'))),
      db.select().from(schema.vendors).where(eq(schema.vendors.id, vendor.id)),
    ]);
    const payout = () => exportSepaBatchVerified(db, {
      workspaceId: wsCreated.workspace.id, masterKeyHex: masterKey, debtorName: 'Test AG', debtorIban: verifiedIban,
    });
    await db.update(schema.vendors).set({ status: 'blocked' }).where(eq(schema.vendors.id, vendor.id));
    await expect(payout()).rejects.toThrow('VENDOR_NOT_APPROVED_FOR_PAYOUT');
    await db.update(schema.vendors).set({ status: 'approved', ibanHash: sha256Iban('DE44500105175407324931') }).where(eq(schema.vendors.id, vendor.id));
    await expect(payout()).rejects.toThrow('VENDOR_IBAN_CHANGED_AFTER_MATCH');
    await db.update(schema.vendors).set({ ibanHash: beforeVendor.ibanHash }).where(eq(schema.vendors.id, vendor.id));
    await db.update(schema.inboundInvoices).set({ matchedVendorIbanHash: null }).where(eq(schema.inboundInvoices.id, beforePayment.id));
    await expect(payout()).rejects.toThrow('VENDOR_IBAN_CHANGED_AFTER_MATCH');
    await db.update(schema.inboundInvoices).set({ matchedVendorIbanHash: beforePayment.matchedVendorIbanHash }).where(eq(schema.inboundInvoices.id, beforePayment.id));

    // Export SEPA SECOND -> MUST STILL export the exact same invoice with €19.00 (NOT €119.00, NOT 0!)
    const sepaRes = await app.request('/api/v1/finance/exports/sepa', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        debtorName: 'Pass16 Audit Proof GmbH',
        debtorIban: 'DE44500105175407324931',
      }),
    });
    expect(sepaRes.status).toBe(200);
    const sepaJson = (await sepaRes.json()) as { count: number; batchId: string; xml: string; sha256: string };
    expect(sepaJson.count).toBe(1);
    expect((await payout()).count).toBe(0);
    expect(sepaJson.xml).toContain('<InstdAmt Ccy="EUR">19.00</InstdAmt>');
    expect(sepaJson.xml).not.toContain('>119.00<');

    // Re-download persisted SEPA batch byte-for-byte
    const dlRes = await app.request(`/api/v1/finance/exports/${sepaJson.batchId}/download`, {
      headers: { authorization: authHeaders.authorization },
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('x-openpo-batch-sha256')).toBe(sepaJson.sha256);
    expect(await dlRes.text()).toBe(sepaJson.xml);

    // 5. Renewal Watchdog 7-day cooldown when respectCooldown=true & markAlerted=false
    const renewalDate = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    await db.insert(schema.vendorContracts).values({
      workspaceId: wsCreated.workspace.id,
      vendorId: vendor.id,
      annualValueMinor: 500_000n,
      renewalDate,
      noticePeriodDays: 30,
      autoRenews: true,
    });
    const firstScan = await scanUpcomingRenewalTraps(db, wsCreated.workspace.id, 60, {
      respectCooldown: true,
      markAlerted: false,
    });
    expect(firstScan.length).toBe(1);
    await markRenewalContractsAlerted(db, wsCreated.workspace.id, [firstScan[0].contractId]);
    // Immediately scanning again with markAlerted:false MUST respect 7-day cooldown (0 traps!)
    const secondScan = await scanUpcomingRenewalTraps(db, wsCreated.workspace.id, 60, {
      respectCooldown: true,
      markAlerted: false,
    });
    expect(secondScan.length).toBe(0);

    // 6. Append-only audit_events check: events exist & DELETE is blocked by PG trigger
    const auditRes = await app.request('/api/v1/finance/audit-events', {
      headers: { authorization: authHeaders.authorization },
    });
    expect(auditRes.status).toBe(200);
    const { events } = (await auditRes.json()) as { events: Array<{ action: string }> };
    expect(events.some((e) => e.action === 'export.sepa_pain001')).toBe(true);
    await expect(
      db.delete(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, wsCreated.workspace.id))
    ).rejects.toThrow();

    // 7. Expired Demo TTL Purge deletes expired demo cleanly while refusing billing checkout on demo
    const demoRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Ephemeral Demo GmbH',
        seedDemoWalkthrough: true,
      }),
    });
    expect(demoRes.status).toBe(201);
    const demoBody = (await demoRes.json()) as {
      workspace: { id: string; isDemo: boolean };
      credentials: { adminApiKey: string };
    };
    expect(demoBody.workspace.isDemo).toBe(true);

    // Demo workspace cannot trigger Stripe Checkout
    const badBillRes = await app.request('/api/v1/finance/billing/checkout', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${demoBody.credentials.adminApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ tier: 'growth', interval: 'month', currency: 'eur' }),
    });
    expect(badBillRes.status).toBe(409);

    // Backdate demo expiry -> purgeExpiredDemoWorkspaces cleans it up completely!
    await db
      .update(schema.workspaces)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.workspaces.id, demoBody.workspace.id));
    const purged = await purgeExpiredDemoWorkspaces(db, 10);
    expect(purged).toBeGreaterThanOrEqual(1);
    const gone = await db.query.workspaces.findFirst({
      where: eq(schema.workspaces.id, demoBody.workspace.id),
    });
    expect(gone).toBeUndefined();
  });

  it('verifies Pass 22 live DATEV EXTF v700 CP1252 SHA-256 download & 4-eyes overview pending IBAN flow', async () => {
    const app = createOpenPoApp({
      db,
      masterKeyHex: masterKey,
      leasePrivateKeyPem: keypair.privateKeyPem,
      wormStorage: createWormStorageAdapter({ mode: 'local_fs', localDir: wormDir }),
      appBaseUrl: 'https://openpo.dev',
    });

    const demoRes = await app.request('/api/v1/public/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Pass 22 EXTF & 4-Eyes GmbH',
        baseCurrency: 'EUR',
        timezone: 'Europe/Berlin',
        seedDemoWalkthrough: true,
      }),
    });
    expect(demoRes.status).toBe(201);
    const demo = (await demoRes.json()) as {
      credentials: { adminApiKey: string };
      demoWalkthrough: { poNumber: string; supplierPortalPath: string };
    };
    const h1 = { authorization: `Bearer ${demo.credentials.adminApiKey}`, 'content-type': 'application/json' };

    const ovBefore = await (await app.request('/api/v1/finance/overview', { headers: { authorization: h1.authorization } })).json();
    expect(ovBefore.readyForAccountingExportCount).toBe(0);
    expect(ovBefore.activeAdminCount).toBe(1);

    // Submit matching XRechnung 3.0 XML via Supplier Portal so 1 invoice becomes matched_auto
    const token = demo.demoWalkthrough.supplierPortalPath.replace(/^\/o\//, '');
    const matchXml = buildXRechnungCiiXml({
      invoiceNumber: `P22-EXTF-${Date.now()}`,
      issueDateIso: new Date().toISOString().slice(0, 10),
      poNumber: demo.demoWalkthrough.poNumber,
      buyerReference: demo.demoWalkthrough.poNumber,
      currency: 'EUR',
      sellerName: 'NordCloud Rechenzentrum GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerContactName: 'Buchhaltung',
      sellerContactPhone: '+49 30 000000',
      sellerEmail: 'billing@nordcloud-demo.example',
      sellerAddress: { street: 'Musterweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
      buyerName: 'Pass 22 EXTF & 4-Eyes GmbH',
      buyerEmail: 'ap@example.test',
      buyerAddress: { street: 'Friedrichstr. 100', postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
      lines: [
        {
          poLineNumber: 1,
          sku: 'SRV-EU-NVME',
          description: 'Managed EU Bare-Metal Node Cluster',
          uomCode: 'C62',
          qtyMicro: 10_000_000n,
          unitPriceMinor: 20_000n,
          vatRateBps: 1900,
        },
      ],
    });
    const form = new FormData();
    form.append('invoice', new File([matchXml.xml], 'match.xml', { type: 'application/xml' }));
    const portalRes = await app.request(`/portal/o/${token}/invoices`, { method: 'POST', body: form });
    expect(portalRes.status).toBe(200);

    const ovAfterMatch = await (await app.request('/api/v1/finance/overview', { headers: { authorization: h1.authorization } })).json();
    expect(ovAfterMatch.readyForAccountingExportCount).toBe(1);

    // Export DATEV EXTF v700 (must return 200 JSON without BigInt crash and exact CP1252 SHA-256)
    const extfRes = await app.request('/api/v1/finance/exports/datev-extf', {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ chartOfAccounts: 'SKR04', consultantNumber: 42100, clientNumber: 10005 }),
    });
    expect(extfRes.status).toBe(200);
    const extfJson = (await extfRes.json()) as { batchId: string; count: number; sha256: string; payload: string };
    expect(extfJson.count).toBe(1);
    expect(typeof extfJson.payload).toBe('string');

    const dlRes = await app.request(`/api/v1/finance/exports/${extfJson.batchId}/download`, {
      headers: { authorization: h1.authorization },
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-type')?.toLowerCase()).toContain('windows-1252');
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    const dlSha = crypto.createHash('sha256').update(dlBuf).digest('hex');
    expect(dlRes.headers.get('x-openpo-batch-sha256')).toBe(extfJson.sha256);
    expect(dlSha).toBe(extfJson.sha256);
    expect(dlBuf.subarray(0, 34).toString('latin1')).toBe('"EXTF";700;21;"Buchungsstapel";13;');

    // 4-eyes pending IBAN visibility in overview & clearing after 2nd-admin confirmation
    const bkRes = await app.request('/api/v1/finance/admin-keys', {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ label: 'second-eyes-pg', role: 'finance_admin' }),
    });
    expect(bkRes.status).toBe(201);
    const bk = (await bkRes.json()) as { adminApiKey: string };
    const h2 = { authorization: `Bearer ${bk.adminApiKey}`, 'content-type': 'application/json' };
    const vendorId = ovAfterMatch.vendors[0].id as string;
    const newIban = 'DE02120300000000202051';

    const propRes = await app.request(`/api/v1/finance/vendors/${vendorId}/approve`, {
      method: 'POST',
      headers: h1,
      body: JSON.stringify({ iban: newIban, verificationNote: 'PG callback #1' }),
    });
    expect(propRes.status).toBe(202);

    const ov1 = await (await app.request('/api/v1/finance/overview', { headers: { authorization: h1.authorization } })).json();
    expect(ov1.activeAdminCount).toBe(2);
    expect(ov1.pendingIbanChanges).toHaveLength(1);
    expect(ov1.pendingIbanChanges[0].canConfirm).toBe(false);

    const ov2 = await (await app.request('/api/v1/finance/overview', { headers: { authorization: h2.authorization } })).json();
    expect(ov2.pendingIbanChanges).toHaveLength(1);
    expect(ov2.pendingIbanChanges[0].canConfirm).toBe(true);

    const confRes = await app.request(`/api/v1/finance/vendors/${vendorId}/approve`, {
      method: 'POST',
      headers: h2,
      body: JSON.stringify({ iban: newIban, verificationNote: 'PG callback #2' }),
    });
    expect(confRes.status).toBe(200);

    const ovDone = await (await app.request('/api/v1/finance/overview', { headers: { authorization: h2.authorization } })).json();
    expect(ovDone.pendingIbanChanges).toHaveLength(0);
    expect(ovDone.vendors[0].ibanVersion).toBe(2);
  });
});
