import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { sha256Iban } from '@openpo/einvoice';
import {
  getBudgetBalances,
  cancelPurchaseOrder,
  exportApprovedVouchersAtomic,
  scanUpcomingRenewalTraps,
  approveAndIssueRequisitionV2,
  submitRequisitionWithAntiSmurfing,
  issuePurchaseOrderV2,
  logValidatedReceipt,
  overrideHeldInvoiceMatch,
  exportSepaBatchVerified,
  assertBudgetQuotaAvailable,
  isValidIban,
  normalizeIban,
  encryptSensitiveField,
  isValidIanaTimezone,
  sha256Hex,
  recordAuditEvent,
  encodeWindows1252,
  deleteWorkspaceSelfServe,
} from '@openpo/core';
import { generateAdminApiKey, generateAgentApiKey } from '../middleware/auth';
import { GRANULAR_MCP_SCOPES } from '../mcp/security';

export interface HumanAdminPrincipal {
  workspaceId: string;
  userId: string;
  role: 'owner' | 'finance_admin';
}

const jsonSafe = (data: unknown) =>
  JSON.parse(JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

const isoDateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const positiveMinorStr = z
  .string()
  .regex(/^\d+$/, 'Expected non-negative integer minor units')
  .refine((v) => BigInt(v) > 0n, 'Must be > 0');

export function createFinanceAdminRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  masterKeyHex: string;
  authenticateHuman: (authHeader: string) => Promise<HumanAdminPrincipal | null>;
}) {
  const { db } = deps;
  const router = new Hono<{ Variables: { admin: HumanAdminPrincipal } }>();

  router.use('/api/v1/finance/*', async (c, next) => {
    const admin = await deps.authenticateHuman(c.req.header('authorization') ?? '');
    if (!admin) return c.json({ error: 'UNAUTHORIZED_FINANCE_SESSION' }, 401);
    c.set('admin', admin);
    return next();
  });

  // ── GET /api/v1/finance/overview (Single hydrated snapshot for dashboard) ──
  router.get('/api/v1/finance/overview', async (c) => {
    const { workspaceId, userId, role: currentRole } = c.get('admin');
    const ibanProposalCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      workspace,
      periods,
      pendingReqs,
      openPos,
      heldInvoices,
      renewals,
      vendorRows,
      agentPolicies,
      agentKeys,
      recentExports,
      recentAuditEvents,
      recentIbanProposals,
      exportReadyRows,
      latestConsents,
    ] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, workspaceId) }),
      db
        .select()
        .from(schema.budgetPeriods)
        .where(eq(schema.budgetPeriods.workspaceId, workspaceId)),
      db
        .select()
        .from(schema.requisitions)
        .where(
          and(
            eq(schema.requisitions.workspaceId, workspaceId),
            eq(schema.requisitions.status, 'pending_approval')
          )
        )
        .orderBy(desc(schema.requisitions.createdAt))
        .limit(50),
      db
        .select({
          id: schema.purchaseOrders.id,
          poNumber: schema.purchaseOrders.poNumber,
          status: schema.purchaseOrders.status,
          currency: schema.purchaseOrders.currency,
          totalNetMinor: schema.purchaseOrders.totalNetMinor,
          encumberedRemainingMinor: schema.purchaseOrders.encumberedRemainingMinor,
          issuedAt: schema.purchaseOrders.issuedAt,
        })
        .from(schema.purchaseOrders)
        .where(
          and(
            eq(schema.purchaseOrders.workspaceId, workspaceId),
            inArray(schema.purchaseOrders.status, [
              'issued',
              'acknowledged',
              'partially_received',
              'received',
            ])
          )
        )
        .orderBy(desc(schema.purchaseOrders.issuedAt))
        .limit(50),
      db
        .select({
          invoice: schema.inboundInvoices,
          match: schema.threeWayMatches,
        })
        .from(schema.inboundInvoices)
        .leftJoin(
          schema.threeWayMatches,
          eq(schema.threeWayMatches.invoiceId, schema.inboundInvoices.id)
        )
        .where(
          and(
            eq(schema.inboundInvoices.workspaceId, workspaceId),
            eq(schema.inboundInvoices.matchStatus, 'exception_hold')
          )
        )
        .orderBy(desc(schema.inboundInvoices.createdAt))
        .limit(50),
      scanUpcomingRenewalTraps(db, workspaceId, 60, { markAlerted: false, respectCooldown: false }),
      db
        .select({
          id: schema.vendors.id,
          legalName: schema.vendors.legalName,
          vatId: schema.vendors.vatId,
          status: schema.vendors.status,
          paymentTermsDays: schema.vendors.paymentTermsDays,
          portalEmail: schema.vendors.portalEmail,
          ibanVersion: schema.vendors.ibanVersion,
          hasVerifiedIban: sql<boolean>`(${schema.vendors.ibanEncrypted} IS NOT NULL AND ${schema.vendors.ibanHash} IS NOT NULL)`,
          createdAt: schema.vendors.createdAt,
        })
        .from(schema.vendors)
        .where(eq(schema.vendors.workspaceId, workspaceId))
        .orderBy(desc(schema.vendors.createdAt))
        .limit(100),
      db
        .select()
        .from(schema.agentSpendPolicies)
        .where(eq(schema.agentSpendPolicies.workspaceId, workspaceId))
        .limit(100),
      db
        .select({
          id: schema.apiKeys.id,
          keyPrefix: schema.apiKeys.keyPrefix,
          agentId: schema.apiKeys.agentId,
          requesterType: schema.apiKeys.requesterType,
          role: schema.apiKeys.role,
          scopes: schema.apiKeys.scopes,
          revokedAt: schema.apiKeys.revokedAt,
          lastUsedAt: schema.apiKeys.lastUsedAt,
          createdAt: schema.apiKeys.createdAt,
        })
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.workspaceId, workspaceId))
        .orderBy(desc(schema.apiKeys.createdAt))
        .limit(100),
      db
        .select({
          id: schema.exportBatches.id,
          exportKind: schema.exportBatches.exportKind,
          itemCount: schema.exportBatches.itemCount,
          totalAmountMinor: schema.exportBatches.totalAmountMinor,
          currency: schema.exportBatches.currency,
          payloadSha256: schema.exportBatches.payloadSha256,
          filename: schema.exportBatches.filename,
          createdAt: schema.exportBatches.createdAt,
        })
        .from(schema.exportBatches)
        .where(eq(schema.exportBatches.workspaceId, workspaceId))
        .orderBy(desc(schema.exportBatches.createdAt))
        .limit(25),
      db
        .select({
          id: schema.auditEvents.id,
          actorType: schema.auditEvents.actorType,
          actorId: schema.auditEvents.actorId,
          action: schema.auditEvents.action,
          targetType: schema.auditEvents.targetType,
          targetId: schema.auditEvents.targetId,
          reason: schema.auditEvents.reason,
          createdAt: schema.auditEvents.createdAt,
        })
        .from(schema.auditEvents)
        .where(eq(schema.auditEvents.workspaceId, workspaceId))
        .orderBy(desc(schema.auditEvents.createdAt))
        .limit(30),
      db
        .select({
          id: schema.auditEvents.id,
          actorId: schema.auditEvents.actorId,
          targetId: schema.auditEvents.targetId,
          reason: schema.auditEvents.reason,
          metadataJson: schema.auditEvents.metadataJson,
          createdAt: schema.auditEvents.createdAt,
        })
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.workspaceId, workspaceId),
            eq(schema.auditEvents.action, 'vendor.iban_change_proposed'),
            gte(schema.auditEvents.createdAt, ibanProposalCutoff)
          )
        )
        .orderBy(desc(schema.auditEvents.createdAt))
        .limit(30),
      db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(schema.inboundInvoices)
        .where(
          and(
            eq(schema.inboundInvoices.workspaceId, workspaceId),
            inArray(schema.inboundInvoices.matchStatus, ['matched_auto', 'matched_override']),
            isNull(schema.inboundInvoices.accountingExportedAt)
          )
        ),
      Promise.resolve(
        db
          .select({
            termsVersion: schema.billingConsents.termsVersion,
            dpaVersion: schema.billingConsents.dpaVersion,
            acceptedAt: schema.billingConsents.acceptedAt,
          })
          .from(schema.billingConsents)
          .where(eq(schema.billingConsents.workspaceId, workspaceId))
          .orderBy(desc(schema.billingConsents.acceptedAt))
          .limit(1)
      ).catch(() => []),
    ]);

    const activeAdminCount = agentKeys.filter(
      (k) =>
        k.requesterType === 'human' &&
        (k.role === 'owner' || k.role === 'finance_admin') &&
        !k.revokedAt
    ).length;
    const keyLabelById = new Map(agentKeys.map((k) => [k.id, k.agentId]));
    const vendorById = new Map(vendorRows.map((v) => [v.id, v]));
    const seenProposalKeys = new Set<string>();
    const pendingIbanChanges = recentIbanProposals.flatMap((ev) => {
      const vendor = vendorById.get(ev.targetId);
      const meta = (ev.metadataJson ?? {}) as Record<string, unknown>;
      if (!vendor || meta.baseIbanVersion !== vendor.ibanVersion) return [];
      const prefix = String(meta.newIbanHashPrefix ?? '');
      const dedupeKey = `${ev.targetId}:${ev.actorId}:${prefix}`;
      if (seenProposalKeys.has(dedupeKey)) return [];
      seenProposalKeys.add(dedupeKey);
      return [
        {
          id: String(ev.id),
          vendorId: ev.targetId,
          vendorLegalName: vendor.legalName,
          proposedBy: ev.actorId,
          proposedByLabel: keyLabelById.get(ev.actorId) ?? ev.actorId.slice(0, 8),
          newIbanHashPrefix: prefix,
          baseIbanVersion: vendor.ibanVersion,
          reason: ev.reason,
          createdAt: ev.createdAt,
          expiresAt: new Date(new Date(ev.createdAt).getTime() + 24 * 60 * 60 * 1000),
          canConfirm: ev.actorId !== userId,
        },
      ];
    });
    const readyForAccountingExportCount = Number(exportReadyRows[0]?.count ?? 0);

    const budgets = await db.transaction(async (tx) =>
      Promise.all(
        periods.map(async (p) => ({
          id: p.id,
          costCenterCode: p.costCenterCode,
          name: p.name,
          currency: p.currency.trim(),
          periodStart: p.periodStart,
          periodEnd: p.periodEnd,
          allocatedMinor: p.allocatedMinor,
          ...(await getBudgetBalances(tx, p.id)),
        }))
      )
    );

    return c.json(
      jsonSafe({
        workspace: {
          name: workspace?.name ?? 'OpenPO Workspace',
          planTier: workspace?.planTier ?? 'free',
          baseCurrency: workspace?.baseCurrency?.trim() ?? 'EUR',
          timezone: workspace?.timezone ?? 'Europe/Berlin',
          isDemo: Boolean(workspace?.isDemo),
          sepaExportEnabled: Boolean(workspace?.isDemo) || process.env.OPENPO_LIVE_SEPA_ENABLED !== 'false',
          expiresAt: workspace?.expiresAt ?? null,
          autoApproveMaxMinor: workspace?.autoApproveMaxMinor ?? 25000n,
        },
        budgets,
        pendingRequisitions: pendingReqs,
        openPurchaseOrders: openPos,
        heldInvoices,
        upcomingRenewals: renewals,
        vendors: vendorRows,
        agentPolicies,
        agentKeys,
        exportBatches: recentExports,
        auditEvents: recentAuditEvents,
        pendingIbanChanges,
        activeAdminCount,
        readyForAccountingExportCount,
        legalConsent: latestConsents[0] ?? null,
        currentUserId: userId,
        currentRole,
      })
    );
  });

  // ── POST /api/v1/finance/budgets (Quota-enforced cost center + initial funding) ──
  router.post('/api/v1/finance/budgets', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const body = z
      .object({
        costCenterCode: z
          .string()
          .min(2)
          .max(40)
          .regex(/^[A-Za-z0-9._-]+$/, 'Alphanumeric, dot, dash, underscore only'),
        name: z.string().min(2).max(120),
        currency: z.string().length(3).default('EUR'),
        periodStart: isoDateStr,
        periodEnd: isoDateStr,
        allocatedMinor: positiveMinorStr,
      })
      .parse(await c.req.json());

    if (body.periodStart > body.periodEnd) {
      return c.json({ error: 'INVALID_PERIOD_RANGE' }, 400);
    }

    const amount = BigInt(body.allocatedMinor);
    try {
      const created = await db.transaction(async (tx) => {
        await assertBudgetQuotaAvailable(tx, workspaceId);

        const [period] = await tx
          .insert(schema.budgetPeriods)
          .values({
            workspaceId,
            costCenterCode: body.costCenterCode.trim().toUpperCase(),
            name: body.name.trim(),
            currency: body.currency.trim().toUpperCase(),
            periodStart: body.periodStart,
            periodEnd: body.periodEnd,
            allocatedMinor: amount,
            ownerUserId: userId,
          })
          .returning();

        const [batch] = await tx
          .insert(schema.budgetJournalBatches)
          .values({
            workspaceId,
            budgetPeriodId: period.id,
            eventType: 'allocation',
            referenceType: 'budget',
            referenceId: period.id,
            idempotencyKey: `budget-init:${period.id}`,
          })
          .returning();

        await tx.insert(schema.budgetLedgerLines).values([
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'funding_source',
            deltaMinor: -amount,
          },
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'available',
            deltaMinor: amount,
          },
        ]);

        return { budget: period, batchId: batch.id };
      });
      return c.json(jsonSafe(created), 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'BUDGET_CREATE_FAILED';
      if (msg.startsWith('PLAN_BUDGET_QUOTA_EXCEEDED')) {
        return c.json({ error: msg }, 402);
      }
      throw err;
    }
  });

  // ── POST /api/v1/finance/budgets/:id/topup (Idempotent double-entry budget top-up) ──
  router.post('/api/v1/finance/budgets/:id/topup', async (c) => {
    const { workspaceId } = c.get('admin');
    const budgetPeriodId = c.req.param('id');
    const body = z
      .object({
        amountMinor: positiveMinorStr,
        idempotencyKey: z.string().min(6).max(128),
      })
      .parse(await c.req.json());

    const amount = BigInt(body.amountMinor);
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.budgetJournalBatches)
        .where(
          and(
            eq(schema.budgetJournalBatches.workspaceId, workspaceId),
            eq(schema.budgetJournalBatches.idempotencyKey, body.idempotencyKey)
          )
        )
        .limit(1);

      if (existing) {
        return { batchId: existing.id, alreadyApplied: true };
      }

      const [period] = await tx
        .select()
        .from(schema.budgetPeriods)
        .where(
          and(
            eq(schema.budgetPeriods.id, budgetPeriodId),
            eq(schema.budgetPeriods.workspaceId, workspaceId)
          )
        )
        .for('update');

      if (!period) return null;

      await tx
        .update(schema.budgetPeriods)
        .set({ allocatedMinor: period.allocatedMinor + amount })
        .where(eq(schema.budgetPeriods.id, period.id));

      const [batch] = await tx
        .insert(schema.budgetJournalBatches)
        .values({
          workspaceId,
          budgetPeriodId: period.id,
          eventType: 'allocation',
          referenceType: 'budget',
          referenceId: period.id,
          idempotencyKey: body.idempotencyKey,
        })
        .returning();

      await tx.insert(schema.budgetLedgerLines).values([
        {
          batchId: batch.id,
          budgetPeriodId: period.id,
          bucket: 'funding_source',
          deltaMinor: -amount,
        },
        {
          batchId: batch.id,
          budgetPeriodId: period.id,
          bucket: 'available',
          deltaMinor: amount,
        },
      ]);

      return {
        batchId: batch.id,
        alreadyApplied: false,
        allocatedMinor: period.allocatedMinor + amount,
      };
    });

    if (!result) return c.json({ error: 'BUDGET_PERIOD_NOT_FOUND' }, 404);
    return c.json(jsonSafe(result));
  });

  // ── GET /api/v1/finance/vendors & onboarding approval/block desk ──────────
  router.get('/api/v1/finance/vendors', async (c) => {
    const { workspaceId } = c.get('admin');
    const vendors = await db
      .select({
        id: schema.vendors.id,
        legalName: schema.vendors.legalName,
        vatId: schema.vendors.vatId,
        bic: schema.vendors.bic,
        status: schema.vendors.status,
        paymentTermsDays: schema.vendors.paymentTermsDays,
        portalEmail: schema.vendors.portalEmail,
        hasVerifiedIban: sql<boolean>`(${schema.vendors.ibanEncrypted} IS NOT NULL AND ${schema.vendors.ibanHash} IS NOT NULL)`,
        createdAt: schema.vendors.createdAt,
      })
      .from(schema.vendors)
      .where(eq(schema.vendors.workspaceId, workspaceId))
      .orderBy(desc(schema.vendors.createdAt))
      .limit(200);
    return c.json({ vendors });
  });

  router.post('/api/v1/finance/vendors', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        legalName: z.string().min(2).max(160),
        portalEmail: z.string().email(),
        vatId: z.string().min(4).max(32).optional(),
        iban: z.string().min(15).max(40).optional(),
        bic: z.string().min(8).max(11).optional(),
        paymentTermsDays: z.number().int().min(0).max(180).default(30),
        approveImmediately: z.boolean().default(false),
      })
      .parse(await c.req.json());

    let ibanHash: string | null = null;
    let ibanEncrypted: Buffer | null = null;
    if (body.iban) {
      const normalized = normalizeIban(body.iban);
      if (!isValidIban(normalized)) {
        return c.json({ error: 'INVALID_IBAN_CHECKSUM' }, 400);
      }
      ibanHash = sha256Iban(normalized);
      ibanEncrypted = encryptSensitiveField(normalized, deps.masterKeyHex, workspaceId);
    }

    if (body.approveImmediately && !ibanEncrypted) {
      return c.json({ error: 'VERIFIED_IBAN_REQUIRED_FOR_APPROVAL' }, 400);
    }

    const [created] = await db
      .insert(schema.vendors)
      .values({
        workspaceId,
        legalName: body.legalName.trim(),
        portalEmail: body.portalEmail.trim(),
        vatId: body.vatId?.trim().toUpperCase() ?? null,
        ibanHash,
        ibanEncrypted,
        bic: body.bic?.trim().toUpperCase() ?? null,
        paymentTermsDays: body.paymentTermsDays,
        status: body.approveImmediately ? 'approved' : 'pending_onboarding',
      })
      .returning({
        id: schema.vendors.id,
        legalName: schema.vendors.legalName,
        vatId: schema.vendors.vatId,
        status: schema.vendors.status,
        portalEmail: schema.vendors.portalEmail,
        paymentTermsDays: schema.vendors.paymentTermsDays,
      });

    return c.json({ vendor: { ...created, hasVerifiedIban: Boolean(ibanEncrypted) } }, 201);
  });

  router.post('/api/v1/finance/vendors/:id/approve', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const vendorId = c.req.param('id');
    const body = z
      .object({
        iban: z.string().min(15).max(40).optional(),
        vatId: z.string().min(4).max(32).optional(),
        bic: z.string().min(8).max(11).optional(),
        paymentTermsDays: z.number().int().min(0).max(180).optional(),
        verificationNote: z.string().max(240).optional(),
      })
      .parse(await c.req.json());

    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.vendors)
        .where(and(eq(schema.vendors.id, vendorId), eq(schema.vendors.workspaceId, workspaceId)))
        .limit(1)
        .for('update');

      if (!existing) return c.json({ error: 'VENDOR_NOT_FOUND' }, 404);

      let nextIbanHash = existing.ibanHash;
      let nextIbanEncrypted = existing.ibanEncrypted;
      let ibanChanged = false;
      if (body.iban) {
        const normalized = normalizeIban(body.iban);
        if (!isValidIban(normalized)) {
          return c.json({ error: 'INVALID_IBAN_CHECKSUM' }, 400);
        }
        const computedHash = sha256Iban(normalized);
        ibanChanged = Boolean(existing.ibanHash && existing.ibanHash !== computedHash);
        nextIbanHash = computedHash;
        nextIbanEncrypted = encryptSensitiveField(normalized, deps.masterKeyHex, workspaceId);
      }

      if (!nextIbanHash || !nextIbanEncrypted) {
        return c.json({ error: 'VERIFIED_IBAN_REQUIRED_FOR_APPROVAL' }, 400);
      }

      // Pass 21: Dual-control (4-eyes) protection for changing an already-verified vendor IBAN
      let fourEyesProposedBy: string | null = null;
      if (ibanChanged) {
        const activeHumans = await tx
          .select({ id: schema.apiKeys.id })
          .from(schema.apiKeys)
          .where(
            and(
              eq(schema.apiKeys.workspaceId, workspaceId),
              eq(schema.apiKeys.requesterType, 'human'),
              inArray(schema.apiKeys.role, ['owner', 'finance_admin']),
              isNull(schema.apiKeys.revokedAt)
            )
          );

        if (activeHumans.length >= 2) {
          const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
          const recentProposals = await tx
            .select()
            .from(schema.auditEvents)
            .where(
              and(
                eq(schema.auditEvents.workspaceId, workspaceId),
                eq(schema.auditEvents.action, 'vendor.iban_change_proposed'),
                eq(schema.auditEvents.targetId, vendorId),
                ne(schema.auditEvents.actorId, userId),
                gte(schema.auditEvents.createdAt, cutoff)
              )
            )
            .orderBy(desc(schema.auditEvents.createdAt))
            .limit(10);

          const matchingProposal = recentProposals.find((ev) => {
            const meta = (ev.metadataJson ?? {}) as Record<string, unknown>;
            return (
              meta.newIbanHash === nextIbanHash &&
              meta.baseIbanVersion === existing.ibanVersion
            );
          });

          if (!matchingProposal) {
            await recordAuditEvent(tx, {
              workspaceId,
              actorType: 'human',
              actorId: userId,
              action: 'vendor.iban_change_proposed',
              targetType: 'vendor',
              targetId: vendorId,
              reason: body.verificationNote?.trim() || null,
              metadata: {
                legalName: existing.legalName,
                previousIbanHashPrefix: existing.ibanHash?.slice(0, 12) ?? null,
                newIbanHashPrefix: nextIbanHash.slice(0, 12),
                newIbanHash: nextIbanHash,
                baseIbanVersion: existing.ibanVersion,
              },
            });

            return c.json(
              {
                pendingSecondApproval: true,
                status: 'pending_second_approval',
                vendorId,
                proposedBy: userId,
                newIbanHashPrefix: nextIbanHash.slice(0, 12),
                activeAdminCount: activeHumans.length,
                message:
                  '4-eyes IBAN protection: a second distinct active admin key must confirm this exact IBAN within 24 hours.',
              },
              202
            );
          }
          fourEyesProposedBy = matchingProposal.actorId;
        } else {
          const note = body.verificationNote?.trim() ?? '';
          if (note.length < 8) {
            return c.json(
              {
                error: 'IBAN_ROTATION_REQUIRES_CALLBACK_NOTE',
                message:
                  'Rotating a verified vendor IBAN in a single-admin workspace requires a verificationNote (at least 8 characters, e.g. phone callback confirmation), or mint a backup admin key for 4-eyes approval.',
              },
              400
            );
          }
        }
      }

      const nextIbanVersion = ibanChanged ? existing.ibanVersion + 1 : existing.ibanVersion;
      const [updated] = await tx
        .update(schema.vendors)
        .set({
          status: 'approved',
          ibanHash: nextIbanHash,
          ibanEncrypted: nextIbanEncrypted,
          ibanVersion: nextIbanVersion,
          ...(body.vatId !== undefined ? { vatId: body.vatId.trim().toUpperCase() } : {}),
          ...(body.bic !== undefined ? { bic: body.bic.trim().toUpperCase() } : {}),
          ...(body.paymentTermsDays !== undefined
            ? { paymentTermsDays: body.paymentTermsDays }
            : {}),
        })
        .where(and(eq(schema.vendors.id, vendorId), eq(schema.vendors.workspaceId, workspaceId)))
        .returning({
          id: schema.vendors.id,
          legalName: schema.vendors.legalName,
          vatId: schema.vendors.vatId,
          status: schema.vendors.status,
          ibanVersion: schema.vendors.ibanVersion,
          paymentTermsDays: schema.vendors.paymentTermsDays,
        });

      await recordAuditEvent(tx, {
        workspaceId,
        actorType: 'human',
        actorId: userId,
        action: ibanChanged ? 'vendor.iban_rotated' : 'vendor.approved',
        targetType: 'vendor',
        targetId: vendorId,
        reason: body.verificationNote?.trim() || null,
        metadata: {
          legalName: updated.legalName,
          previousIbanHashPrefix: existing.ibanHash?.slice(0, 12) ?? null,
          newIbanHashPrefix: nextIbanHash.slice(0, 12),
          ibanVersion: nextIbanVersion,
          ...(fourEyesProposedBy
            ? { fourEyesConfirmed: true, proposedBy: fourEyesProposedBy, confirmedBy: userId }
            : {}),
        },
      });

      return c.json({
        vendor: { ...updated, hasVerifiedIban: true },
        ...(fourEyesProposedBy ? { fourEyesConfirmed: true, proposedBy: fourEyesProposedBy } : {}),
      });
    });
  });

  router.post('/api/v1/finance/vendors/:id/block', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const vendorId = c.req.param('id');
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(schema.vendors)
        .set({ status: 'blocked' })
        .where(and(eq(schema.vendors.id, vendorId), eq(schema.vendors.workspaceId, workspaceId)))
        .returning({
          id: schema.vendors.id,
          legalName: schema.vendors.legalName,
          status: schema.vendors.status,
        });
      if (!updated) return c.json({ error: 'VENDOR_NOT_FOUND' }, 404);

      await recordAuditEvent(tx, {
        workspaceId,
        actorType: 'human',
        actorId: userId,
        action: 'vendor.blocked',
        targetType: 'vendor',
        targetId: vendorId,
        metadata: { legalName: updated.legalName },
      });

      return c.json({ vendor: updated });
    });
  });

  // ── PUT /api/v1/finance/agent-policies/:agentId (Self-serve spend guardrails) ──
  router.put('/api/v1/finance/agent-policies/:agentId', async (c) => {
    const { workspaceId } = c.get('admin');
    const agentId = c.req.param('agentId').trim();
    if (agentId.length < 2 || agentId.length > 64) {
      return c.json({ error: 'INVALID_AGENT_ID' }, 400);
    }
    const body = z
      .object({
        maxSinglePoMinor: positiveMinorStr,
        maxRolling24hMinor: positiveMinorStr,
        maxSameVendor7dMinor: positiveMinorStr,
        allowedCostCenters: z.array(z.string().min(1).max(40)).min(1),
        active: z.boolean().default(true),
      })
      .parse(await c.req.json());

    const normalizedCenters = body.allowedCostCenters.map((cc) => cc.trim().toUpperCase());
    const [policy] = await db
      .insert(schema.agentSpendPolicies)
      .values({
        workspaceId,
        agentId,
        maxSinglePoMinor: BigInt(body.maxSinglePoMinor),
        maxRolling24hMinor: BigInt(body.maxRolling24hMinor),
        maxSameVendor7dMinor: BigInt(body.maxSameVendor7dMinor),
        allowedCostCenters: normalizedCenters,
        active: body.active,
      })
      .onConflictDoUpdate({
        target: [schema.agentSpendPolicies.workspaceId, schema.agentSpendPolicies.agentId],
        set: {
          maxSinglePoMinor: BigInt(body.maxSinglePoMinor),
          maxRolling24hMinor: BigInt(body.maxRolling24hMinor),
          maxSameVendor7dMinor: BigInt(body.maxSameVendor7dMinor),
          allowedCostCenters: normalizedCenters,
          active: body.active,
        },
      })
      .returning();

    return c.json(jsonSafe({ policy }));
  });

  // ── Notification Channels & Human Approver Matrix (Multi-Tenant Encrypted) ─
  router.get('/api/v1/finance/notification-channels', async (c) => {
    const { workspaceId } = c.get('admin');
    const channels = await db
      .select({
        id: schema.workspaceNotificationChannels.id,
        channelType: schema.workspaceNotificationChannels.channelType,
        targetId: schema.workspaceNotificationChannels.targetId,
        active: schema.workspaceNotificationChannels.active,
      })
      .from(schema.workspaceNotificationChannels)
      .where(eq(schema.workspaceNotificationChannels.workspaceId, workspaceId));
    return c.json({ channels });
  });

  router.put('/api/v1/finance/notification-channels', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        channelType: z.enum(['slack', 'telegram']),
        targetId: z.string().min(1).max(128),
        botToken: z.string().min(8).max(512),
        active: z.boolean().default(true),
      })
      .parse(await c.req.json());

    const encryptedBotToken = encryptSensitiveField(
      body.botToken.trim(),
      deps.masterKeyHex,
      workspaceId
    );

    const [saved] = await db
      .insert(schema.workspaceNotificationChannels)
      .values({
        workspaceId,
        channelType: body.channelType,
        targetId: body.targetId.trim(),
        encryptedBotToken,
        active: body.active,
      })
      .onConflictDoUpdate({
        target: [
          schema.workspaceNotificationChannels.workspaceId,
          schema.workspaceNotificationChannels.channelType,
        ],
        set: {
          targetId: body.targetId.trim(),
          encryptedBotToken,
          active: body.active,
        },
      })
      .returning({
        id: schema.workspaceNotificationChannels.id,
        channelType: schema.workspaceNotificationChannels.channelType,
        targetId: schema.workspaceNotificationChannels.targetId,
        active: schema.workspaceNotificationChannels.active,
      });

    return c.json({ channel: saved });
  });

  router.put('/api/v1/finance/approvers', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        channel: z.enum(['slack', 'telegram']),
        externalUserId: z.string().min(1).max(128),
        userId: z.string().uuid().optional(),
        maxApproveMinor: positiveMinorStr.nullable().optional(),
        active: z.boolean().default(true),
      })
      .parse(await c.req.json());

    const userId = body.userId ?? crypto.randomUUID();
    const maxApproveMinor =
      body.maxApproveMinor !== undefined && body.maxApproveMinor !== null
        ? BigInt(body.maxApproveMinor)
        : null;

    const [approver] = await db
      .insert(schema.workspaceApprovers)
      .values({
        workspaceId,
        userId,
        channel: body.channel,
        externalUserId: body.externalUserId.trim(),
        maxApproveMinor,
        active: body.active,
      })
      .onConflictDoUpdate({
        target: [
          schema.workspaceApprovers.workspaceId,
          schema.workspaceApprovers.channel,
          schema.workspaceApprovers.externalUserId,
        ],
        set: {
          maxApproveMinor,
          active: body.active,
        },
      })
      .returning();

    return c.json(jsonSafe({ approver }));
  });

  // ── POST /api/v1/finance/contracts (Register SaaS Renewal-Trap Watchdog) ──
  router.post('/api/v1/finance/contracts', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        vendorId: z.string().uuid(),
        annualValueMinor: positiveMinorStr,
        renewalDate: isoDateStr,
        noticePeriodDays: z.number().int().min(0).max(365).default(30),
        autoRenews: z.boolean().default(true),
      })
      .parse(await c.req.json());

    const [vendor] = await db
      .select({ id: schema.vendors.id })
      .from(schema.vendors)
      .where(and(eq(schema.vendors.id, body.vendorId), eq(schema.vendors.workspaceId, workspaceId)))
      .limit(1);
    if (!vendor) return c.json({ error: 'VENDOR_NOT_FOUND' }, 404);

    const [contract] = await db
      .insert(schema.vendorContracts)
      .values({
        workspaceId,
        vendorId: vendor.id,
        annualValueMinor: BigInt(body.annualValueMinor),
        renewalDate: body.renewalDate,
        noticePeriodDays: body.noticePeriodDays,
        autoRenews: body.autoRenews,
      })
      .returning();

    return c.json(jsonSafe({ contract }), 201);
  });

  // ── PUT /api/v1/finance/workspace (Configure IANA timezone for fiscal year sequencing) ─
  router.put('/api/v1/finance/workspace', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        timezone: z.string().min(2).max(64).refine(isValidIanaTimezone, 'Invalid IANA timezone'),
      })
      .parse(await c.req.json());
    const [updated] = await db
      .update(schema.workspaces)
      .set({ timezone: body.timezone.trim() })
      .where(eq(schema.workspaces.id, workspaceId))
      .returning({ id: schema.workspaces.id, name: schema.workspaces.name, timezone: schema.workspaces.timezone });
    if (!updated) return c.json({ error: 'WORKSPACE_NOT_FOUND' }, 404);
    return c.json({ workspace: updated });
  });

  // ── POST /api/v1/finance/requisitions/:id/decide ──────────────────────────
  router.post('/api/v1/finance/requisitions/:id/decide', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const id = c.req.param('id');
    const body = z.object({ decision: z.enum(['approve', 'reject']) }).parse(await c.req.json());

    if (body.decision === 'approve') {
      try {
        // Pass 7/10 Fix: Atomic approval + PO issuance under Global Lock Hierarchy; raw portal token returned ONCE
        const po = await approveAndIssueRequisitionV2(db, {
          workspaceId,
          requisitionId: id,
          approverUserId: userId,
        });
        return c.json(
          jsonSafe({
            status: 'approved',
            poNumber: po.poNumber,
            poId: po.id,
            supplierPortalToken: po.supplierPortalToken,
          })
        );
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'PO_ISSUE_FAILED' }, 409);
      }
    }

    const [updated] = await db
      .update(schema.requisitions)
      .set({
        status: 'rejected',
        approvedByUserId: userId,
        approvedAt: new Date(),
      })
      .where(
        and(
          eq(schema.requisitions.id, id),
          eq(schema.requisitions.workspaceId, workspaceId),
          eq(schema.requisitions.status, 'pending_approval')
        )
      )
      .returning();

    if (!updated) return c.json({ error: 'REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND' }, 409);
    return c.json({ status: 'rejected' });
  });

  // ── POST /api/v1/finance/pos (Direct human self-serve PO issuance) ─────────
  router.post('/api/v1/finance/pos', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const body = z
      .object({
        costCenterCode: z.string().trim().min(1).max(64),
        vendorId: z.string().uuid(),
        justification: z.string().trim().min(2).max(240),
        currency: z.string().trim().length(3).default('EUR'),
        idempotencyKey: z.string().trim().min(4).max(120).optional(),
        lines: z
          .array(
            z.object({
              description: z.string().trim().min(1).max(240),
              sku: z.string().trim().max(80).optional(),
              uomCode: z.string().trim().max(16).optional(),
              qtyMicro: positiveMinorStr,
              unitPriceMinor: positiveMinorStr,
            })
          )
          .min(1)
          .max(50),
      })
      .parse(await c.req.json());

    try {
      const req = await submitRequisitionWithAntiSmurfing(db, {
        workspaceId,
        costCenterCode: body.costCenterCode.toUpperCase(),
        vendorId: body.vendorId,
        requesterType: 'human',
        requesterId: userId,
        justification: body.justification,
        currency: body.currency.toUpperCase(),
        idempotencyKey: body.idempotencyKey ?? `finance-po:${crypto.randomUUID()}`,
        lines: body.lines.map((l) => ({
          description: l.description,
          sku: l.sku,
          uomCode: l.uomCode ?? 'C62',
          qtyMicro: BigInt(l.qtyMicro),
          unitPriceMinor: BigInt(l.unitPriceMinor),
        })),
      });

      const po =
        req.status === 'pending_approval'
          ? await approveAndIssueRequisitionV2(db, {
              workspaceId,
              requisitionId: req.id,
              approverUserId: userId,
            })
          : await issuePurchaseOrderV2(db, {
              workspaceId,
              requisitionId: req.id,
            });

      return c.json(
        jsonSafe({
          poId: po.id,
          poNumber: po.poNumber,
          status: po.status,
          totalNetMinor: po.totalNetMinor,
          currency: po.currency,
          supplierPortalToken: po.supplierPortalToken,
          supplierPortalPath: `/o/${po.supplierPortalToken}`,
        }),
        201
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PO_ISSUE_FAILED';
      const status = msg.startsWith('PLAN_QUOTA_EXCEEDED') ? 402 : 400;
      return c.json({ error: msg }, status);
    }
  });

  // ── POST /api/v1/finance/pos/:id/receive (1-click full or partial receipt) ─
  router.post('/api/v1/finance/pos/:id/receive', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const poId = c.req.param('id');

    const [po] = await db
      .select({
        id: schema.purchaseOrders.id,
        poNumber: schema.purchaseOrders.poNumber,
        status: schema.purchaseOrders.status,
      })
      .from(schema.purchaseOrders)
      .where(and(eq(schema.purchaseOrders.id, poId), eq(schema.purchaseOrders.workspaceId, workspaceId)))
      .limit(1);

    if (!po) return c.json({ error: 'OPEN_PO_NOT_FOUND' }, 404);

    const poLines = await db
      .select()
      .from(schema.purchaseOrderLines)
      .where(eq(schema.purchaseOrderLines.poId, po.id));

    const poLineIds = poLines.map((l) => l.id);
    const existingReceipts =
      poLineIds.length > 0
        ? await db
            .select({
              poLineId: schema.receiptLines.poLineId,
              accepted: sql<string>`COALESCE(SUM(${schema.receiptLines.qtyAcceptedMicro}), 0)`,
            })
            .from(schema.receiptLines)
            .where(inArray(schema.receiptLines.poLineId, poLineIds))
            .groupBy(schema.receiptLines.poLineId)
        : [];
    const receivedByLine = new Map(existingReceipts.map((r) => [r.poLineId, BigInt(r.accepted)]));

    const remainingLines = poLines
      .map((l) => ({
        lineNumber: l.lineNumber,
        remainingMicro: l.qtyOrderedMicro - (receivedByLine.get(l.id) ?? 0n),
      }))
      .filter((l) => l.remainingMicro > 0n);

    if (remainingLines.length === 0) {
      return c.json({ error: 'PO_ALREADY_FULLY_RECEIVED' }, 409);
    }

    try {
      const result = await logValidatedReceipt(db, {
        workspaceId,
        poNumber: po.poNumber,
        recordedByType: 'human',
        recordedById: userId,
        lines: remainingLines.map((l) => ({
          lineNumber: l.lineNumber,
          qtyAcceptedMicro: l.remainingMicro,
          qtyRejectedMicro: 0n,
        })),
      });
      return c.json(jsonSafe(result), 200);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'RECEIPT_FAILED' }, 409);
    }
  });

  // ── POST /api/v1/finance/pos/:id/rotate-portal-token (Re-issue hashed link) ─
  router.post('/api/v1/finance/pos/:id/rotate-portal-token', async (c) => {
    const { workspaceId } = c.get('admin');
    const poId = c.req.param('id');
    const rawPortalToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawPortalToken);
    const [updated] = await db
      .update(schema.purchaseOrders)
      .set({ supplierPortalTokenHash: tokenHash })
      .where(
        and(
          eq(schema.purchaseOrders.id, poId),
          eq(schema.purchaseOrders.workspaceId, workspaceId),
          inArray(schema.purchaseOrders.status, [
            'issued',
            'acknowledged',
            'partially_received',
            'received',
          ])
        )
      )
      .returning({ id: schema.purchaseOrders.id, poNumber: schema.purchaseOrders.poNumber });
    if (!updated) return c.json({ error: 'OPEN_PO_NOT_FOUND' }, 404);
    return c.json({
      poId: updated.id,
      poNumber: updated.poNumber,
      supplierPortalToken: rawPortalToken,
    });
  });

  // ── POST /api/v1/finance/pos/:id/cancel ───────────────────────────────────
  router.post('/api/v1/finance/pos/:id/cancel', async (c) => {
    const { workspaceId } = c.get('admin');
    const poId = c.req.param('id');
    const body = z.object({ reason: z.string().min(4).max(240) }).parse(await c.req.json());
    try {
      const result = await cancelPurchaseOrder(db, { workspaceId, poId, reason: body.reason });
      return c.json(jsonSafe(result));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'CANCEL_FAILED' }, 409);
    }
  });

  // ── POST /api/v1/finance/invoices/:id/override ────────────────────────────
  router.post('/api/v1/finance/invoices/:id/override', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const invoiceId = c.req.param('id');
    const body = z
      .object({
        overrideReason: z.string().min(8).max(300),
        closePoOnMatch: z.boolean().default(true),
        confirmIbanVerifiedOutOfBand: z.boolean().default(false),
        verifiedCallbackContact: z.string().max(160).optional(),
      })
      .parse(await c.req.json());

    try {
      const res = await overrideHeldInvoiceMatch(db, {
        workspaceId,
        invoiceId,
        approverUserId: userId,
        ...body,
      });
      return c.json(jsonSafe(res));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'OVERRIDE_FAILED' }, 409);
    }
  });

  // ── POST /api/v1/finance/exports/sepa & /datev + Immutable Batch History ──
  router.post('/api/v1/finance/exports/sepa', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const body = z
      .object({
        debtorName: z.string().min(2),
        debtorIban: z.string().min(15),
        debtorBic: z.string().optional(),
      })
      .parse(await c.req.json());

    try {
      const batch = await exportSepaBatchVerified(db, {
        workspaceId,
        masterKeyHex: deps.masterKeyHex,
        createdById: userId,
        ...body,
      });
      return c.json(batch);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'SEPA_EXPORT_FAILED' }, 422);
    }
  });

  router.post('/api/v1/finance/exports/datev', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const batch = await exportApprovedVouchersAtomic(db, {
      workspaceId,
      format: 'datev_csv',
      createdById: userId,
    });
    return c.json(batch);
  });

  // Pass 21: Opt-in DATEV EXTF v700 Buchungsstapel (SKR03 / SKR04, CP1252 download)
  router.post('/api/v1/finance/exports/datev-extf', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const body = z
      .object({
        consultantNumber: z.number().int().min(1001).max(9999999).optional(),
        clientNumber: z.number().int().min(1).max(99999).optional(),
        chartOfAccounts: z.enum(['SKR03', 'SKR04']).optional(),
        expenseAccount: z.string().regex(/^\d{4,9}$/).optional(),
        creditorAccount: z.string().regex(/^\d{4,9}$/).optional(),
        batchLabel: z.string().trim().min(1).max(30).optional(),
      })
      .parse(await c.req.json().catch(() => ({})));

    const batch = await exportApprovedVouchersAtomic(db, {
      workspaceId,
      format: 'datev_extf_v700',
      createdById: userId,
      datevOptions: body,
    });
    return c.json(
      jsonSafe({
        ...batch,
        encoding: 'windows-1252',
        advisory:
          'Structural DATEV EXTF v700 draft — validate via test import in DATEV Unternehmen online / Kanzlei-Rechnungswesen before live booking.',
      })
    );
  });

  router.get('/api/v1/finance/exports', async (c) => {
    const { workspaceId } = c.get('admin');
    const batches = await db
      .select({
        id: schema.exportBatches.id,
        exportKind: schema.exportBatches.exportKind,
        itemCount: schema.exportBatches.itemCount,
        totalAmountMinor: schema.exportBatches.totalAmountMinor,
        currency: schema.exportBatches.currency,
        payloadSha256: schema.exportBatches.payloadSha256,
        filename: schema.exportBatches.filename,
        createdAt: schema.exportBatches.createdAt,
      })
      .from(schema.exportBatches)
      .where(eq(schema.exportBatches.workspaceId, workspaceId))
      .orderBy(desc(schema.exportBatches.createdAt))
      .limit(50);
    return c.json(jsonSafe({ batches }));
  });

  router.get('/api/v1/finance/exports/:id/download', async (c) => {
    const { workspaceId } = c.get('admin');
    const batchId = c.req.param('id');
    const [batch] = await db
      .select()
      .from(schema.exportBatches)
      .where(
        and(
          eq(schema.exportBatches.id, batchId),
          eq(schema.exportBatches.workspaceId, workspaceId)
        )
      )
      .limit(1);
    if (!batch) return c.json({ error: 'EXPORT_BATCH_NOT_FOUND' }, 404);
    const isExtf = batch.exportKind === 'datev_extf_v700';
    const mime =
      batch.exportKind === 'sepa_pain001'
        ? 'application/xml; charset=utf-8'
        : batch.exportKind === 'accounting_json'
          ? 'application/json; charset=utf-8'
          : isExtf
            ? 'text/csv; charset=windows-1252'
            : 'text/csv; charset=utf-8';
    const safeName = batch.filename.replace(/[^A-Za-z0-9._-]+/g, '_');
    c.header('content-type', mime);
    c.header('content-disposition', `attachment; filename="${safeName}"`);
    c.header('x-openpo-batch-sha256', batch.payloadSha256);
    if (isExtf) {
      return c.body(Buffer.from(encodeWindows1252(batch.payloadText)));
    }
    return c.body(batch.payloadText);
  });

  router.get('/api/v1/finance/audit-events', async (c) => {
    const { workspaceId } = c.get('admin');
    const events = await db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.workspaceId, workspaceId))
      .orderBy(desc(schema.auditEvents.createdAt))
      .limit(100);
    return c.json(jsonSafe({ events }));
  });

  // ── GET /api/v1/finance/agent-keys (List workspace keys without hashes) ───
  router.get('/api/v1/finance/agent-keys', async (c) => {
    const { workspaceId } = c.get('admin');
    const keys = await db
      .select({
        id: schema.apiKeys.id,
        keyPrefix: schema.apiKeys.keyPrefix,
        agentId: schema.apiKeys.agentId,
        requesterType: schema.apiKeys.requesterType,
        role: schema.apiKeys.role,
        scopes: schema.apiKeys.scopes,
        revokedAt: schema.apiKeys.revokedAt,
        lastUsedAt: schema.apiKeys.lastUsedAt,
        createdAt: schema.apiKeys.createdAt,
      })
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.workspaceId, workspaceId))
      .orderBy(desc(schema.apiKeys.createdAt))
      .limit(100);
    return c.json({ keys });
  });

  // ── POST /api/v1/finance/agent-keys (Mint scoped opo_live_... token) ──────
  router.post('/api/v1/finance/agent-keys', async (c) => {
    const { workspaceId } = c.get('admin');
    const allowedScopes = [...GRANULAR_MCP_SCOPES, 'mcp:read', 'mcp:write'] as [string, ...string[]];
    const body = z
      .object({
        agentId: z.string().min(2).max(64),
        scopes: z
          .array(z.enum(allowedScopes))
          .min(1)
          .default(['mcp:read', 'mcp:write']),
      })
      .parse(await c.req.json());
    const generated = generateAgentApiKey();
    const [created] = await db
      .insert(schema.apiKeys)
      .values({
        workspaceId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        agentId: body.agentId,
        requesterType: 'agent',
        role: 'agent',
        scopes: body.scopes,
      })
      .returning({ id: schema.apiKeys.id });
    // Raw key returned ONCE; only SHA-256 hash is persisted
    return c.json(
      {
        id: created.id,
        agentId: body.agentId,
        apiKey: generated.rawKey,
        keyPrefix: generated.keyPrefix,
        scopes: body.scopes,
      },
      201
    );
  });

  // ── POST /api/v1/finance/admin-keys (Mint backup finance admin / recovery key) ─
  router.post('/api/v1/finance/admin-keys', async (c) => {
    const { workspaceId, userId, role } = c.get('admin');
    if (role !== 'owner') {
      return c.json({ error: 'OWNER_ROLE_REQUIRED' }, 403);
    }
    const body = z
      .object({
        label: z.string().trim().min(2).max(64).default('finance-backup'),
        role: z.enum(['owner', 'finance_admin']).default('finance_admin'),
      })
      .parse(await c.req.json().catch(() => ({})));
    const generated = generateAdminApiKey();
    const [created] = await db
      .insert(schema.apiKeys)
      .values({
        workspaceId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        agentId: body.label,
        requesterType: 'human',
        role: body.role,
        scopes: ['mcp:admin', 'mcp:read', 'mcp:write'],
      })
      .returning({ id: schema.apiKeys.id });

    await recordAuditEvent(db, {
      workspaceId,
      actorType: 'human',
      actorId: userId,
      action: 'admin_key.created',
      targetType: 'api_key',
      targetId: created.id,
      reason: `Backup ${body.role} key minted (${body.label})`,
      metadata: { keyPrefix: generated.keyPrefix, role: body.role },
    });

    return c.json(
      {
        id: created.id,
        label: body.label,
        role: body.role,
        adminApiKey: generated.rawKey,
        keyPrefix: generated.keyPrefix,
      },
      201
    );
  });

  // ── POST /api/v1/finance/agent-keys/:id/revoke ────────────────────────────
  router.post('/api/v1/finance/agent-keys/:id/revoke', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const keyId = c.req.param('id');
    if (keyId === userId) {
      return c.json({ error: 'CANNOT_REVOKE_CURRENT_SESSION_KEY' }, 409);
    }
    const [revoked] = await db
      .update(schema.apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.id, keyId), eq(schema.apiKeys.workspaceId, workspaceId)))
      .returning({
        id: schema.apiKeys.id,
        agentId: schema.apiKeys.agentId,
        revokedAt: schema.apiKeys.revokedAt,
      });
    if (!revoked) return c.json({ error: 'API_KEY_NOT_FOUND' }, 404);
    return c.json({ revoked: true, ...revoked });
  });

  // ── DELETE /api/v1/finance/workspace (Pass 37 Wave A6: Self-Service Erasure) ─
  router.delete('/api/v1/finance/workspace', async (c) => {
    const { workspaceId, role } = c.get('admin');
    if (role !== 'owner') {
      return c.json({ error: 'OWNER_ROLE_REQUIRED' }, 403);
    }
    const body = z
      .object({
        confirmWorkspaceName: z.string().trim().min(1).max(200),
      })
      .parse(await c.req.json());

    const ws = await db.query.workspaces.findFirst({
      where: eq(schema.workspaces.id, workspaceId),
    });
    if (!ws) return c.json({ error: 'WORKSPACE_NOT_FOUND' }, 404);
    if (body.confirmWorkspaceName !== ws.name.trim()) {
      return c.json(
        {
          error: 'WORKSPACE_NAME_CONFIRMATION_MISMATCH',
          message: 'Workspace name confirmation does not match.',
        },
        422
      );
    }

    try {
      const res = await deleteWorkspaceSelfServe(db, workspaceId);
      return c.json({
        ok: true,
        deletedWorkspaceId: workspaceId,
        deletedWorkspaceName: res.workspaceName,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WORKSPACE_DELETE_FAILED';
      if (msg === 'ACTIVE_SUBSCRIPTION_CANCEL_FIRST') {
        return c.json(
          {
            error: 'ACTIVE_SUBSCRIPTION_CANCEL_FIRST',
            message:
              'This workspace still has a non-terminated Stripe subscription (active, past_due, or pending). Cancel it in the Stripe billing portal and wait until the billing period ends before permanently deleting this workspace.',
          },
          409
        );
      }
      if (msg === 'WORKSPACE_NOT_FOUND') {
        return c.json({ error: 'WORKSPACE_NOT_FOUND' }, 404);
      }
      console.error('[openpo-workspace-delete] failed:', err);
      return c.json({ error: 'WORKSPACE_DELETE_FAILED' }, 500);
    }
  });

  return router;
}
