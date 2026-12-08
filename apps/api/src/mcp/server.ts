import crypto from 'node:crypto';
import { Hono } from 'hono';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPTransport } from '@hono/mcp';
import { z } from 'zod';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { parseEn16931Document } from '@openpo/einvoice';
import {
  getBudgetBalances,
  submitRequisitionWithAntiSmurfing,
  issuePurchaseOrderV2,
  logValidatedReceipt,
  exportApprovedVouchersAtomic,
  exportSepaBatchVerified,
  mintSpendLeaseForPo,
  ingestAndRunThreeWayMatch,
  eeRegistry,
  type WormStorageAdapter,
} from '@openpo/core';
import { dispatchApprovalCard } from '../webhooks/approvals';
import { createPortalRateLimit } from '../middleware/portal-guard';
import {
  createMcpOriginHostGuard,
  hasRequiredScope,
  scopeDeniedResult,
  type ScopedMcpPrincipal,
} from './security';
import {
  detectApiHostBrand,
  registerStatelessEinvoiceMcpTools,
} from './public-einvoice-tools';

export type McpPrincipal = ScopedMcpPrincipal;

export interface McpRouterDeps {
  db: PostgresJsDatabase<typeof schema>;
  wormStorage: WormStorageAdapter;
  leasePrivateKeyPem: string;
  receiptSigningKeyPem?: string;
  masterKeyHex: string;
  publicPortalBaseUrl: string;
  allowedOrigins?: string[];
  allowedHosts?: string[];
  authenticateBearer: (token: string) => Promise<McpPrincipal | null>;
}

const NUDGE_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12-hour anti-spam cooldown
const MAX_INVOICE_BYTES = 15 * 1024 * 1024; // 15 MB hard ceiling

const jsonText = (data: unknown) =>
  JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);

const okTool = (data: unknown) => ({
  content: [{ type: 'text' as const, text: jsonText(data) }],
});

const errTool = (error: string, extra?: Record<string, unknown>) => ({
  isError: true as const,
  content: [{ type: 'text' as const, text: jsonText({ error, ...extra }) }],
});

const escapeIlike = (raw: string) => raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const sanitizeExternal = (s: string, max = 140) =>
  s
    .replace(/[\r\n\t<>`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function buildScopedMcpServer(deps: McpRouterDeps, principal: McpPrincipal): McpServer {
  const { db } = deps;
  const server = new McpServer({ name: 'openpo-v2', version: '2.0.0' });

  // ── Read-Only Resource 1: Live Budget Summary ─────────────────────────────
  server.resource('budgets-summary', 'po://budgets/summary', async () => {
    if (!hasRequiredScope(principal, 'budget:read')) {
      throw new Error('FORBIDDEN_SCOPE_REQUIRED:budget:read');
    }
    const periods = await db
      .select()
      .from(schema.budgetPeriods)
      .where(eq(schema.budgetPeriods.workspaceId, principal.workspaceId));

    const summary = await db.transaction(async (tx) =>
      Promise.all(
        periods.map(async (p) => ({
          cost_center_code: p.costCenterCode,
          currency: p.currency.trim(),
          allocated_minor: p.allocatedMinor.toString(),
          ...(await getBudgetBalances(tx, p.id)),
        }))
      )
    );

    return {
      contents: [
        { uri: 'po://budgets/summary', mimeType: 'application/json', text: jsonText(summary) },
      ],
    };
  });

  // ── Read-Only Resource 2: Pending Approvals & Exception Holds ─────────────
  server.resource('approvals-pending', 'po://approvals/pending', async () => {
    if (!hasRequiredScope(principal, 'req:write')) {
      throw new Error('FORBIDDEN_SCOPE_REQUIRED:req:write');
    }
    const [pendingReqs, heldInvoices] = await Promise.all([
      db
        .select()
        .from(schema.requisitions)
        .where(
          and(
            eq(schema.requisitions.workspaceId, principal.workspaceId),
            eq(schema.requisitions.status, 'pending_approval')
          )
        )
        .orderBy(desc(schema.requisitions.createdAt))
        .limit(25),
      db
        .select()
        .from(schema.inboundInvoices)
        .where(
          and(
            eq(schema.inboundInvoices.workspaceId, principal.workspaceId),
            eq(schema.inboundInvoices.matchStatus, 'exception_hold')
          )
        )
        .orderBy(desc(schema.inboundInvoices.createdAt))
        .limit(25),
    ]);

    return {
      contents: [
        {
          uri: 'po://approvals/pending',
          mimeType: 'application/json',
          text: jsonText({ pending_requisitions: pendingReqs, exception_holds: heldInvoices }),
        },
      ],
    };
  });

  // ── Tool 1: budget_check_availability ─────────────────────────────────────
  server.tool(
    'budget_check_availability',
    'Checks live unencumbered budget for a cost center before creating a requisition.',
    {
      cost_center_code: z.string().min(1),
      amount_minor: z.string().regex(/^\d+$/),
      currency: z.string().length(3).default('EUR'),
    },
    async ({ cost_center_code, amount_minor, currency }) => {
      if (!hasRequiredScope(principal, 'budget:read')) return scopeDeniedResult('budget:read');
      const todayIso = new Date().toISOString().slice(0, 10);
      const [activePeriod] = await db
        .select()
        .from(schema.budgetPeriods)
        .where(
          and(
            eq(schema.budgetPeriods.workspaceId, principal.workspaceId),
            eq(schema.budgetPeriods.costCenterCode, cost_center_code),
            lte(schema.budgetPeriods.periodStart, todayIso),
            gte(schema.budgetPeriods.periodEnd, todayIso)
          )
        )
        .orderBy(desc(schema.budgetPeriods.periodStart))
        .limit(1);

      const period =
        activePeriod ??
        (
          await db
            .select()
            .from(schema.budgetPeriods)
            .where(
              and(
                eq(schema.budgetPeriods.workspaceId, principal.workspaceId),
                eq(schema.budgetPeriods.costCenterCode, cost_center_code)
              )
            )
            .orderBy(desc(schema.budgetPeriods.periodStart))
            .limit(1)
        )[0];

      if (!period) return okTool({ found: false, cost_center_code });
      const balances = await db.transaction((tx) => getBudgetBalances(tx, period.id));
      const requested = BigInt(amount_minor);
      const periodCcy = period.currency.trim().toUpperCase();
      const reqCcy = currency.trim().toUpperCase();

      return okTool({
        cost_center_code,
        currency: periodCcy,
        currency_match: periodCcy === reqCcy,
        available_minor: balances.availableMinor,
        encumbered_minor: balances.encumberedMinor,
        actual_minor: balances.actualMinor,
        fits_budget: periodCcy === reqCcy && requested <= balances.availableMinor,
      });
    }
  );

  // ── Tool 2: vendor_lookup_or_invite ───────────────────────────────────────
  server.tool(
    'vendor_lookup_or_invite',
    'Looks up approved vendors by name/VAT or creates a pending vendor invite. Agents cannot self-approve vendors.',
    {
      query: z.string().min(1),
      invite_email: z.string().email().optional(),
      vat_id: z.string().optional(),
    },
    async ({ query, invite_email, vat_id }) => {
      if (!hasRequiredScope(principal, 'vendor:read')) return scopeDeniedResult('vendor:read');
      const escapedPattern = `%${escapeIlike(query)}%`;
      const matches = await db
        .select({
          id: schema.vendors.id,
          legalName: schema.vendors.legalName,
          vatId: schema.vendors.vatId,
          status: schema.vendors.status,
          paymentTermsDays: schema.vendors.paymentTermsDays,
        })
        .from(schema.vendors)
        .where(
          and(
            eq(schema.vendors.workspaceId, principal.workspaceId),
            vat_id
              ? sql`(${schema.vendors.legalName} ILIKE ${escapedPattern} ESCAPE '\\' OR ${schema.vendors.vatId} = ${query} OR ${schema.vendors.vatId} = ${vat_id})`
              : sql`(${schema.vendors.legalName} ILIKE ${escapedPattern} ESCAPE '\\' OR ${schema.vendors.vatId} = ${query})`
          )
        )
        .limit(10);

      if (matches.length > 0 || !invite_email) {
        return okTool({ vendors: matches });
      }
      if (!hasRequiredScope(principal, 'vendor:invite')) {
        return scopeDeniedResult('vendor:invite');
      }

      const [created] = await db
        .insert(schema.vendors)
        .values({
          workspaceId: principal.workspaceId,
          legalName: sanitizeExternal(query, 120),
          vatId: vat_id ?? null,
          portalEmail: invite_email,
          status: 'pending_onboarding',
        })
        .returning();

      return okTool({
        invited: true,
        vendor_id: created.id,
        status: created.status,
        note: 'Human finance review required to verify IBAN and flip status to approved.',
      });
    }
  );

  // ── Tool 3: requisition_create ────────────────────────────────────────────
  server.tool(
    'requisition_create',
    'Submits an idempotent spend requisition with anti-smurfing velocity checks. Auto-approves under cap or routes to human 1-tap approval.',
    {
      cost_center_code: z.string().min(1),
      vendor_id: z.string().uuid(),
      currency: z.string().length(3).default('EUR'),
      justification: z.string().min(3).max(500),
      idempotency_key: z.string().min(6).max(128),
      lines: z
        .array(
          z.object({
            sku: z.string().optional(),
            description: z.string().min(1).max(240),
            uom_code: z.string().default('C62'),
            qty_micro: z.string().regex(/^\d+$/),
            unit_price_minor: z.string().regex(/^\d+$/),
            vat_rate_bps: z.number().int().min(0).max(5000).default(1900),
          })
        )
        .min(1),
    },
    async (args) => {
      if (!hasRequiredScope(principal, 'req:write')) {
        return scopeDeniedResult('req:write');
      }
      const req = await submitRequisitionWithAntiSmurfing(db, {
        workspaceId: principal.workspaceId,
        costCenterCode: args.cost_center_code,
        vendorId: args.vendor_id,
        requesterType: principal.requesterType,
        requesterId: principal.agentId,
        justification: args.justification,
        currency: args.currency,
        idempotencyKey: args.idempotency_key,
        lines: args.lines.map((l) => ({
          sku: l.sku,
          description: l.description,
          uomCode: l.uom_code,
          qtyMicro: BigInt(l.qty_micro),
          unitPriceMinor: BigInt(l.unit_price_minor),
          vatRateBps: l.vat_rate_bps,
        })),
      });

      let notificationDispatched = false;
      if (req.status === 'pending_approval') {
        try {
          const count = await dispatchApprovalCard(db, deps.masterKeyHex, {
            workspaceId: principal.workspaceId,
            requisitionId: req.id,
            costCenterCode: args.cost_center_code,
            requesterId: principal.agentId,
            totalNetMinor: req.totalNetMinor,
            currency: req.currency.trim(),
            justification: req.justification,
            escalationReasons: req.escalationReasons,
          });
          notificationDispatched = count > 0;
        } catch (notifyErr) {
          console.error('[openpo-mcp] approval notification failed:', notifyErr);
        }
      }

      await eeRegistry.emitAudit({
        workspaceId: principal.workspaceId,
        actorType: principal.requesterType,
        actorId: principal.agentId,
        action: 'requisition.created',
        resourceId: req.id,
        metadata: { status: req.status, totalNetMinor: req.totalNetMinor.toString() },
        timestampIso: new Date().toISOString(),
      });

      return okTool({
        requisition_id: req.id,
        status: req.status,
        total_net_minor: req.totalNetMinor,
        escalation_reasons: req.escalationReasons,
        notification_dispatched: notificationDispatched,
      });
    }
  );

  // ── Tool 4: approval_get_status (Pass 1/3: 12h last_nudged_at cooldown) ───
  server.tool(
    'approval_get_status',
    'Checks requisition approval status and optionally re-nudges the human approver (rate-limited to once every 12 hours).',
    {
      requisition_id: z.string().uuid(),
      nudge: z.boolean().default(false),
    },
    async ({ requisition_id, nudge }) => {
      if (!hasRequiredScope(principal, 'req:write')) return scopeDeniedResult('req:write');
      const [req] = await db
        .select()
        .from(schema.requisitions)
        .where(
          and(
            eq(schema.requisitions.id, requisition_id),
            eq(schema.requisitions.workspaceId, principal.workspaceId)
          )
        )
        .limit(1);

      if (!req) return okTool({ found: false });

      let nudged = false;
      let nudgeCooldownActive = false;

      if (nudge && req.status === 'pending_approval') {
        const cutoff = new Date(Date.now() - NUDGE_COOLDOWN_MS);
        const [claimed] = await db
          .update(schema.requisitions)
          .set({ lastNudgedAt: new Date() })
          .where(
            and(
              eq(schema.requisitions.id, req.id),
              eq(schema.requisitions.workspaceId, principal.workspaceId),
              eq(schema.requisitions.status, 'pending_approval'),
              or(
                isNull(schema.requisitions.lastNudgedAt),
                lte(schema.requisitions.lastNudgedAt, cutoff)
              )
            )
          )
          .returning({ id: schema.requisitions.id });

        if (claimed) {
          const [period] = await db
            .select({ costCenterCode: schema.budgetPeriods.costCenterCode })
            .from(schema.budgetPeriods)
            .where(eq(schema.budgetPeriods.id, req.budgetPeriodId))
            .limit(1);

          await dispatchApprovalCard(db, deps.masterKeyHex, {
            workspaceId: principal.workspaceId,
            requisitionId: req.id,
            costCenterCode: period?.costCenterCode ?? req.budgetPeriodId,
            requesterId: req.requesterId,
            totalNetMinor: req.totalNetMinor,
            currency: req.currency.trim(),
            justification: `[NUDGE] ${req.justification}`,
            escalationReasons: req.escalationReasons,
          });
          nudged = true;
        } else {
          nudgeCooldownActive = true;
        }
      }

      return okTool({
        requisition_id: req.id,
        status: req.status,
        escalation_reasons: req.escalationReasons,
        approved_at: req.approvedAt,
        nudged,
        nudge_cooldown_active: nudgeCooldownActive,
      });
    }
  );

  // ── Tool 5: po_issue_to_vendor (Pass 1/4: tenant-scoped + quota + encumb) ─
  server.tool(
    'po_issue_to_vendor',
    'Atomically mints a gapless sequential PO number, enforces plan quota, encumbers budget, and returns the branded supplier portal URL.',
    {
      requisition_id: z.string().uuid(),
    },
    async ({ requisition_id }) => {
      if (!hasRequiredScope(principal, 'po:issue')) {
        return scopeDeniedResult('po:issue');
      }
      const po = await issuePurchaseOrderV2(db, {
        workspaceId: principal.workspaceId,
        requisitionId: requisition_id,
      });
      const portalUrl = `${deps.publicPortalBaseUrl.replace(/\/+$/, '')}/o/${po.supplierPortalToken}`;
      return okTool({
        po_id: po.id,
        po_number: po.poNumber,
        status: po.status,
        total_net_minor: po.totalNetMinor,
        supplier_portal_url: portalUrl,
        supplier_agent_json_url: `${portalUrl}?format=json`,
      });
    }
  );

  // ── Tool 6: receipt_log_delivery (Pass 1 Fix #5: cumulative guard) ────────
  server.tool(
    'receipt_log_delivery',
    'Logs partial or full accepted goods/service receipt quantities (micro-units) against PO lines with over-receipt protection.',
    {
      po_number: z.string().min(3),
      delivery_note_ref: z.string().max(120).optional(),
      lines: z
        .array(
          z.object({
            line_number: z.number().int().positive(),
            qty_accepted_micro: z.string().regex(/^\d+$/),
            qty_rejected_micro: z.string().regex(/^\d+$/).default('0'),
          })
        )
        .min(1),
    },
    async ({ po_number, delivery_note_ref, lines }) => {
      if (!hasRequiredScope(principal, 'receipt:write')) {
        return scopeDeniedResult('receipt:write');
      }
      const result = await logValidatedReceipt(db, {
        workspaceId: principal.workspaceId,
        poNumber: po_number,
        recordedByType: principal.requesterType,
        recordedById: principal.agentId,
        deliveryNoteRef: delivery_note_ref,
        lines: lines.map((l) => ({
          lineNumber: l.line_number,
          qtyAcceptedMicro: BigInt(l.qty_accepted_micro),
          qtyRejectedMicro: BigInt(l.qty_rejected_micro),
        })),
      });
      return okTool({
        receipt_id: result.receiptId,
        po_number: result.poNumber,
        status: result.status,
      });
    }
  );

  // ── Tool 7: invoice_run_three_way_match (Pass 2 pre-WORM dedupe) ──────────
  server.tool(
    'invoice_run_three_way_match',
    'Parses base64 EN 16931 XRechnung (UBL/CII) or ZUGFeRD PDF/A-3, deduplicates pre-WORM, archives immutably, and executes 6-gate 3-way match.',
    {
      file_base64: z.string().min(20),
      mime_type: z.enum(['application/xml', 'text/xml', 'application/pdf']),
      po_number_hint: z.string().optional(),
      close_po_on_match: z.boolean().default(true),
    },
    async ({ file_base64, mime_type, po_number_hint, close_po_on_match }) => {
      if (!hasRequiredScope(principal, 'invoice:match')) {
        return scopeDeniedResult('invoice:match');
      }
      if (file_base64.length > Math.ceil((MAX_INVOICE_BYTES * 4) / 3) + 4) {
        return errTool('FILE_SIZE_OUT_OF_BOUNDS', { max_bytes: MAX_INVOICE_BYTES });
      }
      const bytes = Buffer.from(file_base64, 'base64');
      if (bytes.length === 0 || bytes.length > MAX_INVOICE_BYTES) {
        return errTool('FILE_SIZE_OUT_OF_BOUNDS', { max_bytes: MAX_INVOICE_BYTES });
      }
      const canonical = await parseEn16931Document(bytes, mime_type);

      // Pass 2 & Pass 8 Fix: Pre-WORM SHA-256 + (sellerVatId, invoiceNumber) duplicate guard
      const existing = await db.query.inboundInvoices.findFirst({
        where: and(
          eq(schema.inboundInvoices.workspaceId, principal.workspaceId),
          eq(schema.inboundInvoices.rawXmlSha256, canonical.rawXmlSha256)
        ),
      });
      if (existing) {
        return okTool({
          duplicate: true,
          invoice_id: existing.id,
          match_status: existing.matchStatus,
          worm_archive_uri: existing.wormArchiveUri,
        });
      }

      const [existingNum] = await db
        .select({
          id: schema.inboundInvoices.id,
          matchStatus: schema.inboundInvoices.matchStatus,
          wormArchiveUri: schema.inboundInvoices.wormArchiveUri,
        })
        .from(schema.inboundInvoices)
        .where(
          and(
            eq(schema.inboundInvoices.workspaceId, principal.workspaceId),
            canonical.sellerVatId
              ? eq(schema.inboundInvoices.sellerVatId, canonical.sellerVatId)
              : isNull(schema.inboundInvoices.sellerVatId),
            eq(schema.inboundInvoices.invoiceNumber, canonical.invoiceNumber)
          )
        )
        .limit(1);
      if (existingNum) {
        return okTool({
          duplicate: true,
          invoice_id: existingNum.id,
          match_status: existingNum.matchStatus,
          worm_archive_uri: existingNum.wormArchiveUri,
        });
      }

      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      const wormUri = principal.isDemo ? `demo-mem://sha256/${sha}` : await deps.wormStorage.putImmutable({
        key: `${principal.workspaceId}/${canonical.issueDate}/${sha}`,
        bytes,
        contentType: mime_type,
        sha256Hex: sha,
        retentionYears: 8,
      });

      const outcome = await ingestAndRunThreeWayMatch(db, {
        workspaceId: principal.workspaceId,
        invoice: canonical,
        wormArchiveUri: wormUri,
        poNumberHint: po_number_hint,
        closePoOnMatch: close_po_on_match,
      });

      // Quarantine: return strictly structured status & variance codes, never raw supplier prose
      return okTool({
        outcome: outcome.outcome,
        invoice_id: outcome.invoiceId,
        worm_archive_uri: wormUri,
        exceptions: outcome.exceptions,
      });
    }
  );

  // ── Tool 8: voucher_export_approved (Pass 1/4/16/26: Accounting CSV, DATEV EXTF v700, SEPA pain.001, JSON) ─
  server.tool(
    'voucher_export_approved',
    'Exports matched, audit-ready payables to Accounting CSV, opt-in DATEV EXTF v700 (SKR03/SKR04, Windows-1252), verified EUR SEPA pain.001.001.09 XML, or JSON atomically into immutable re-downloadable batches. Accounting and SEPA channels are decoupled so neither steals invoices from the other.',
    {
      format: z.enum(['datev_csv', 'datev_extf_v700', 'sepa_pain001', 'json']).default('datev_csv'),
      limit: z.number().int().min(1).max(200).default(50),
      debtor_name: z.string().min(2).optional(),
      debtor_iban: z.string().min(15).optional(),
      debtor_bic: z.string().optional(),
      consultant_number: z.number().int().min(1001).max(9999999).optional(),
      client_number: z.number().int().min(1).max(99999).optional(),
      chart_of_accounts: z.enum(['SKR03', 'SKR04']).optional(),
      expense_account: z.string().regex(/^\d{4,9}$/).optional(),
      creditor_account: z.string().regex(/^\d{4,9}$/).optional(),
      batch_label: z.string().trim().min(1).max(30).optional(),
    },
    async ({
      format,
      limit,
      debtor_name,
      debtor_iban,
      debtor_bic,
      consultant_number,
      client_number,
      chart_of_accounts,
      expense_account,
      creditor_account,
      batch_label,
    }) => {
      if (!hasRequiredScope(principal, 'voucher:export')) {
        return scopeDeniedResult('voucher:export');
      }
      if (format === 'sepa_pain001') {
        const ws = await db.query.workspaces.findFirst({
          where: eq(schema.workspaces.id, principal.workspaceId),
          columns: { isDemo: true },
        });
        if (!ws?.isDemo && process.env.OPENPO_LIVE_SEPA_ENABLED === 'false') {
          return errTool('SEPA_LIVE_EXPORT_PAUSED', {
            message:
              'Hosted SEPA pain.001 payment files for real invoices are currently paused. Use demo workspaces or self-hosted deployments.',
          });
        }
        if (!debtor_name || !debtor_iban) {
          return okTool({ error: 'MISSING_SEPA_DEBTOR_DETAILS' });
        }
        const batch = await exportSepaBatchVerified(db, {
          workspaceId: principal.workspaceId,
          masterKeyHex: deps.masterKeyHex,
          debtorName: debtor_name,
          debtorIban: debtor_iban,
          debtorBic: debtor_bic,
          limit,
        });
        return okTool(batch);
      }

      const exported = await exportApprovedVouchersAtomic(db, {
        workspaceId: principal.workspaceId,
        format,
        limit,
        ...(format === 'datev_extf_v700'
          ? {
              datevOptions: {
                consultantNumber: consultant_number,
                clientNumber: client_number,
                chartOfAccounts: chart_of_accounts,
                expenseAccount: expense_account,
                creditorAccount: creditor_account,
                batchLabel: batch_label,
              },
            }
          : {}),
      });
      if (format === 'datev_extf_v700') {
        return okTool({
          batchId: exported.batchId,
          count: exported.count,
          filename: exported.filename,
          sha256: exported.sha256,
          encoding: 'windows-1252',
          datev_extf: exported.payload,
          advisory:
            'Structural DATEV EXTF v700 draft — validate via test import in DATEV Unternehmen online / Kanzlei-Rechnungswesen before live booking.',
        });
      }
      return okTool(
        format === 'datev_csv'
          ? {
              batchId: exported.batchId,
              count: exported.count,
              filename: exported.filename,
              sha256: exported.sha256,
              datev_csv: exported.payload,
            }
          : {
              batchId: exported.batchId,
              count: exported.count,
              filename: exported.filename,
              sha256: exported.sha256,
              vouchers: exported.payload,
            }
      );
    }
  );

  // ── Tool 9 (v2): rfq_broadcast_and_compare ────────────────────────────────
  server.tool(
    'rfq_broadcast_and_compare',
    'Compares structured numeric quotes from approved vendors with prompt-injection prose stripping and logs verified savings.',
    {
      cost_center_code: z.string().min(1),
      bids: z
        .array(
          z.object({
            vendor_id: z.string().uuid(),
            total_net_minor: z.string().regex(/^\d+$/),
            delivery_days: z.number().int().min(0).max(365),
            payment_terms_days: z.number().int().min(0).max(180).default(30),
          })
        )
        .min(1)
        .max(10),
    },
    async ({ cost_center_code, bids }) => {
      if (!hasRequiredScope(principal, 'req:write')) return scopeDeniedResult('req:write');
      const vendorIds = bids.map((b) => b.vendor_id);
      const approved = await db
        .select({
          id: schema.vendors.id,
          legalName: schema.vendors.legalName,
          status: schema.vendors.status,
        })
        .from(schema.vendors)
        .where(
          and(
            eq(schema.vendors.workspaceId, principal.workspaceId),
            inArray(schema.vendors.id, vendorIds)
          )
        );

      const vendorMap = new Map(approved.map((v) => [v.id, v]));
      const ranked = bids
        .map((b) => {
          const v = vendorMap.get(b.vendor_id);
          return {
            vendor_id: b.vendor_id,
            vendor_name: v?.legalName ?? 'UNKNOWN',
            vendor_approved: v?.status === 'approved',
            total_net_minor: BigInt(b.total_net_minor),
            delivery_days: b.delivery_days,
            payment_terms_days: b.payment_terms_days,
          };
        })
        .sort((a, b) => {
          if (a.total_net_minor !== b.total_net_minor) {
            return a.total_net_minor < b.total_net_minor ? -1 : 1;
          }
          return a.delivery_days - b.delivery_days;
        });

      const best = ranked.find((r) => r.vendor_approved) ?? null;
      const maxBid = ranked[ranked.length - 1]?.total_net_minor ?? 0n;
      const savingsMinor = best ? maxBid - best.total_net_minor : 0n;

      return okTool({
        cost_center_code,
        recommended_vendor_id: best?.vendor_id ?? null,
        verified_savings_minor: savingsMinor,
        ranked_bids: ranked,
      });
    }
  );

  // ── Tool 10 (v2): lease_mint_for_po (Pass 1 Fix #1: tenant-scoped) ────────
  server.tool(
    'lease_mint_for_po',
    'Mints a single-use Ed25519 cryptographic spend lease bound to an issued PO, vendor VAT ID, and hard cap.',
    {
      po_id: z.string().uuid(),
      ttl_seconds: z.number().int().min(60).max(3600).default(900),
    },
    async ({ po_id, ttl_seconds }) => {
      if (!hasRequiredScope(principal, 'lease:mint')) {
        return scopeDeniedResult('lease:mint');
      }
      const { token, lease } = await mintSpendLeaseForPo(db, {
        workspaceId: principal.workspaceId,
        poId: po_id,
        privateKeyPem: deps.leasePrivateKeyPem,
        ttlSeconds: ttl_seconds,
      });

      return okTool({
        spend_lease_jwt: token,
        jti: lease.jwtJti,
        vendor_vat_id: lease.vendorVatId,
        max_amount_minor: lease.maxAmountMinor,
        expires_at: lease.expiresAt,
      });
    }
  );

  // Pass 26: Full Agent-Native Action Parity — stateless EN 16931 / OpenBeleg tools inside authenticated MCP
  registerStatelessEinvoiceMcpTools(server, {
    signingKeyPem:
      deps.receiptSigningKeyPem ||
      process.env.OPENBELEG_SIGNING_PRIVATE_KEY_PEM?.trim() ||
      deps.leasePrivateKeyPem,
    brand: 'openpo',
    issuerBaseUrl: 'https://openpo.dev',
  });

  return server;
}

function buildPublicEinvoiceMcpServer(
  signingKeyPem: string,
  rawHost: string | null | undefined
): McpServer {
  const { brand, issuerBaseUrl } = detectApiHostBrand(rawHost);
  const server = new McpServer({
    name: brand === 'openbeleg' ? 'openbeleg-public-mcp' : 'openpo-public-mcp',
    version: '2.0.0',
  });
  registerStatelessEinvoiceMcpTools(server, {
    signingKeyPem,
    brand,
    issuerBaseUrl,
  });
  return server;
}

export function createMcpRouter(deps: McpRouterDeps) {
  const router = new Hono();
  const originHostGuard = createMcpOriginHostGuard({
    allowedOrigins: deps.allowedOrigins ?? ['http://localhost:3000'],
    allowedHosts: deps.allowedHosts,
  });

  // Pass 10 Fix #4: DNS-rebinding Origin / Host guard per MCP Streamable HTTP security spec
  router.use('/v1/mcp', originHostGuard);
  router.use('/v1/mcp/public', originHostGuard);
  router.use('/v1/mcp/public', createPortalRateLimit(40, 5 * 60_000));

  // Pass 26 / Wave A5: Keyless public Streamable HTTP MCP (GET -> 405 JSON descriptor instead of 500)
  router.get('/v1/mcp/public', (c) => {
    const rawHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim() || c.req.header('host');
    const { brand, issuerBaseUrl } = detectApiHostBrand(rawHost);
    c.header('allow', 'POST, OPTIONS');
    return c.json(
      {
        error: 'METHOD_NOT_ALLOWED',
        message: 'MCP Streamable HTTP endpoint accepts JSON-RPC 2.0 requests via POST.',
        protocol: 'mcp-streamable-http',
        brand,
        endpoint:
          brand === 'openbeleg'
            ? 'https://api.openbeleg.de/v1/mcp/public'
            : 'https://api.openpo.dev/v1/mcp/public',
        auth: 'none',
        discovery: {
          llms_txt: `${issuerBaseUrl}/llms.txt`,
          skill_md: `${issuerBaseUrl}/SKILL.md`,
          openapi: `${issuerBaseUrl}/openapi.json`,
          agent_card: `${issuerBaseUrl}/.well-known/agent-card.json`,
          jwks: `${issuerBaseUrl}/.well-known/openbeleg-jwks.json`,
        },
      },
      405
    );
  });

  router.all('/v1/mcp/public', async (c) => {
    const signingKeyPem =
      deps.receiptSigningKeyPem ||
      process.env.OPENBELEG_SIGNING_PRIVATE_KEY_PEM?.trim() ||
      deps.leasePrivateKeyPem;
    const rawHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim() || c.req.header('host');
    const mcpServer = buildPublicEinvoiceMcpServer(signingKeyPem, rawHost);
    const transport = new StreamableHTTPTransport({ enableJsonResponse: true });
    await mcpServer.connect(transport);
    return transport.handleRequest(c);
  });

  router.get('/v1/mcp', (c) => {
    c.header('allow', 'POST, OPTIONS');
    return c.json(
      {
        error: 'METHOD_NOT_ALLOWED',
        message:
          'Authenticated OpenPO Workspace MCP accepts JSON-RPC 2.0 requests via POST with Authorization: Bearer <agent_key>.',
        protocol: 'mcp-streamable-http',
        endpoint: 'https://api.openpo.dev/v1/mcp',
        auth: 'Bearer',
        public_keyless_endpoint: 'https://api.openpo.dev/v1/mcp/public',
        discovery: 'https://openpo.dev/llms.txt',
      },
      405
    );
  });

  router.all('/v1/mcp', async (c) => {
    const authHeader = c.req.header('authorization') ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const principal = bearer ? await deps.authenticateBearer(bearer) : null;
    if (!principal) {
      return c.json({ error: 'UNAUTHORIZED_AGENT_TOKEN' }, 401);
    }

    const mcpServer = buildScopedMcpServer(deps, principal);
    const transport = new StreamableHTTPTransport({ enableJsonResponse: true });
    await mcpServer.connect(transport);
    return transport.handleRequest(c);
  });

  return router;
}
