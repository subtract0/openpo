import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { buildXRechnungCiiXml, parseEn16931Document, sha256Iban } from '@openpo/einvoice';
import {
  approveAndIssueRequisitionV2,
  DPA_VERSION,
  encryptSensitiveField,
  ingestAndRunThreeWayMatch,
  isValidIanaTimezone,
  issuePurchaseOrderV2,
  logValidatedReceipt,
  purgeExpiredDemoWorkspaces,
  submitRequisitionWithAntiSmurfing,
  TERMS_VERSION,
  withDeadlockRetry,
} from '@openpo/core';

function hmacIpHash(scope: string, rawIp: string): string {
  const pepper =
    process.env.OPENPO_IP_HASH_PEPPER?.trim() ||
    process.env.OPENPO_MASTER_KEY_HEX?.trim() ||
    'openpo-local-dev-ip-pepper';
  return crypto.createHmac('sha256', pepper).update(`${scope}:${rawIp}`, 'utf8').digest('hex');
}
import { generateAdminApiKey, generateAgentApiKey } from '../middleware/auth';
import { createPortalRateLimit } from '../middleware/portal-guard';

const signupSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  baseCurrency: z.enum(['EUR', 'USD', 'GBP', 'CHF']).default('EUR'),
  timezone: z.string().trim().min(1).max(64).default('Europe/Berlin'),
  seedStarterData: z.boolean().default(true),
  seedDemoWalkthrough: z.boolean().default(false),
  consent: z
    .object({
      b2bConfirmed: z.literal(true),
      termsVersion: z.literal(TERMS_VERSION),
      dpaVersion: z.literal(DPA_VERSION),
    })
    .optional(),
});

const enterpriseInquirySchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  vatId: z.string().trim().max(40).optional().default(''),
  contactEmail: z.string().trim().email().max(160),
  useCase: z.string().trim().min(10).max(2000),
  locale: z.enum(['de', 'en']).default('de'),
});

function isoDateDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Self-serve Free Workspace Provisioning (Pass 12/14 PLG Onboarding):
 * - Rate-limited per IP (5 signups / 15 min)
 * - Can be disabled for private single-tenant deployments via OPENPO_ALLOW_PUBLIC_SIGNUP=false
 * - Atomically creates workspace, owner admin key (opo_admin_*), starter MCP agent key (opo_live_*),
 *   conservative anti-smurfing velocity policy, and an optional starter €10,000 GENERAL budget.
 * - When seedDemoWalkthrough=true, also seeds 1 IBAN-verified demo vendor, 1 received open PO with
 *   live Supplier Portal link, 1 escalated anti-smurfing requisition, and 1 upcoming renewal trap.
 */
export function createPublicSignupRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  appBaseUrl: string;
  masterKeyHex: string;
}) {
  const { db, masterKeyHex } = deps;
  const router = new Hono();

  router.use('/api/v1/public/workspaces', createPortalRateLimit(5, 15 * 60_000));
  router.use('/api/v1/public/enterprise-inquiries', createPortalRateLimit(5, 15 * 60_000));

  router.post('/api/v1/public/enterprise-inquiries', async (c) => {
    const body = enterpriseInquirySchema.parse(await c.req.json());
    const rawIp =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';
    const ipHash = hmacIpHash('openpo-ent-inquiry', rawIp);
    const inquiryRef = `ENT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    await db.insert(schema.enterpriseInquiries).values({
      inquiryRef,
      companyName: body.companyName,
      vatId: body.vatId || null,
      contactEmail: body.contactEmail,
      useCase: body.useCase,
      locale: body.locale,
      ipHash,
    });

    // P1-1: Notify operator via configured webhook so no Enterprise lead silently sits unread
    const notifyUrl = process.env.OPENPO_ENTERPRISE_NOTIFY_WEBHOOK_URL?.trim();
    let notified = false;
    if (notifyUrl && /^https:\/\//i.test(notifyUrl)) {
      try {
        const res = await fetch(notifyUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            event: 'enterprise.inquiry.created',
            inquiryRef,
            companyName: body.companyName,
            vatId: body.vatId || null,
            contactEmail: body.contactEmail,
            useCase: body.useCase,
            locale: body.locale,
          }),
          signal: AbortSignal.timeout(5000),
        });
        notified = res.ok;
      } catch (err) {
        console.error('[openpo-enterprise-inquiry] operator webhook notify failed:', err);
      }
    }
    console.log(
      JSON.stringify({
        event: 'enterprise.inquiry.created',
        inquiryRef,
        companyName: body.companyName,
        notified,
      })
    );

    return c.json({ ok: true, inquiryRef, notified }, 201);
  });

  router.post('/api/v1/public/workspaces', async (c) => {
    if ((process.env.OPENPO_ALLOW_PUBLIC_SIGNUP ?? 'true').toLowerCase() === 'false') {
      return c.json({ error: 'PUBLIC_SIGNUP_DISABLED' }, 403);
    }

    const body = signupSchema.parse(await c.req.json());
    if (!isValidIanaTimezone(body.timezone)) {
      return c.json({ error: 'INVALID_IANA_TIMEZONE', timezone: body.timezone }, 400);
    }

    // Opportunistically clean up expired 24h demo sandboxes without blocking signup
    void purgeExpiredDemoWorkspaces(db, 10).catch(() => {});

    const adminKey = generateAdminApiKey();
    const agentKey = generateAgentApiKey('opo_live_');
    const currentYear = new Date().getUTCFullYear();
    const needsBudget = body.seedStarterData || body.seedDemoWalkthrough;
    const demoExpiresAt = body.seedDemoWalkthrough
      ? new Date(Date.now() + 24 * 60 * 60_000)
      : null;

    const created = await withDeadlockRetry(db, async (tx) => {
      const [ws] = await tx
        .insert(schema.workspaces)
        .values({
          name: body.companyName,
          baseCurrency: body.baseCurrency,
          timezone: body.timezone,
          planTier: 'free',
          subscriptionStatus: 'active',
          isDemo: body.seedDemoWalkthrough,
          expiresAt: demoExpiresAt,
        })
        .returning();

      const [ownerKeyRow] = await tx
        .insert(schema.apiKeys)
        .values([
          {
            workspaceId: ws.id,
            keyPrefix: adminKey.keyPrefix,
            keyHash: adminKey.keyHash,
            agentId: 'finance-owner',
            requesterType: 'human',
            role: 'owner',
            scopes: ['mcp:admin', 'mcp:read', 'mcp:write'],
          },
          {
            workspaceId: ws.id,
            keyPrefix: agentKey.keyPrefix,
            keyHash: agentKey.keyHash,
            agentId: 'agent-primary',
            requesterType: 'agent',
            role: 'agent',
            scopes: [
              'budget:read',
              'vendor:read',
              'req:write',
              'po:issue',
              'receipt:write',
              'invoice:match',
            ],
          },
        ])
        .returning({ id: schema.apiKeys.id });

      // Conservative default anti-smurfing velocity guard for starter agent
      await tx.insert(schema.agentSpendPolicies).values({
        workspaceId: ws.id,
        agentId: 'agent-primary',
        maxSinglePoMinor: 50_000n, // 500.00
        maxRolling24hMinor: 150_000n, // 1,500.00
        maxSameVendor7dMinor: 250_000n, // 2,500.00
        allowedCostCenters: ['GENERAL'],
        active: true,
      });

      if (body.consent && !body.seedDemoWalkthrough) {
        const rawIp =
          c.req.header('cf-connecting-ip') ??
          c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
          'unknown';
        await tx.insert(schema.billingConsents).values({
          workspaceId: ws.id,
          actorUserId: ownerKeyRow.id,
          termsVersion: body.consent.termsVersion,
          dpaVersion: body.consent.dpaVersion,
          b2bConfirmed: true,
          ipHash: hmacIpHash('openpo-consent', rawIp),
        });
      }

      let starterBudgetId: string | null = null;
      if (needsBudget) {
        const starterAmountMinor = 1_000_000n; // 10,000.00
        const [period] = await tx
          .insert(schema.budgetPeriods)
          .values({
            workspaceId: ws.id,
            costCenterCode: 'GENERAL',
            name: `FY${currentYear} General Operations`,
            ownerUserId: ownerKeyRow.id,
            currency: body.baseCurrency,
            periodStart: `${currentYear}-01-01`,
            periodEnd: `${currentYear}-12-31`,
            allocatedMinor: starterAmountMinor,
          })
          .returning();

        const [batch] = await tx
          .insert(schema.budgetJournalBatches)
          .values({
            workspaceId: ws.id,
            budgetPeriodId: period.id,
            eventType: 'allocation',
            referenceType: 'budget',
            referenceId: period.id,
            idempotencyKey: `signup-starter-budget:${ws.id}`,
          })
          .returning();

        await tx.insert(schema.budgetLedgerLines).values([
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'funding_source',
            deltaMinor: -starterAmountMinor,
          },
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'available',
            deltaMinor: starterAmountMinor,
          },
        ]);

        starterBudgetId = period.id;
      }

      let demoVendorId: string | null = null;
      if (body.seedDemoWalkthrough) {
        const demoIban = 'DE89370400440532013000';
        const [vendor] = await tx
          .insert(schema.vendors)
          .values({
            workspaceId: ws.id,
            legalName: 'NordCloud Rechenzentrum GmbH',
            vatId: 'DE298765432',
            ibanHash: sha256Iban(demoIban),
            ibanEncrypted: encryptSensitiveField(demoIban, masterKeyHex, ws.id),
            bic: 'COBADEFFXXX',
            portalEmail: 'billing@nordcloud-demo.example',
            paymentTermsDays: 30,
            status: 'approved',
          })
          .returning({ id: schema.vendors.id });
        demoVendorId = vendor.id;

        // Upcoming 60-day renewal trap (renews in 45 days, 30-day cancel notice -> cancel in 15 days!)
        await tx.insert(schema.vendorContracts).values({
          workspaceId: ws.id,
          vendorId: vendor.id,
          annualValueMinor: 1_800_000n, // 18,000.00/yr
          renewalDate: isoDateDaysFromNow(45),
          noticePeriodDays: 30,
          autoRenews: true,
        });
      }

      return { ws, ownerUserId: ownerKeyRow.id, starterBudgetId, demoVendorId };
    });

    let demoWalkthrough: {
      poNumber: string;
      supplierPortalPath: string;
      escalatedRequisitionId: string;
    } | null = null;

    if (body.seedDemoWalkthrough && created.demoVendorId) {
      // 1. Owner-approved €2,000 PO + full receipt (ready for immediate Supplier Portal 3-way match!)
      const req1 = await submitRequisitionWithAntiSmurfing(db, {
        workspaceId: created.ws.id,
        costCenterCode: 'GENERAL',
        vendorId: created.demoVendorId,
        requesterType: 'human',
        requesterId: created.ownerUserId,
        justification: 'Demo EU NVMe Cluster — Ready for EN 16931 3-Way Match',
        currency: body.baseCurrency,
        idempotencyKey: `demo-po:${created.ws.id}`,
        lines: [
          {
            sku: 'SRV-EU-NVME',
            description: 'Managed EU Bare-Metal Node Cluster',
            uomCode: 'C62',
            qtyMicro: 10_000_000n,
            unitPriceMinor: 20_000n, // 200.00 x 10 = 2,000.00
          },
        ],
      });
      const po1 =
        req1.status === 'pending_approval'
          ? await approveAndIssueRequisitionV2(db, {
              workspaceId: created.ws.id,
              requisitionId: req1.id,
              approverUserId: created.ownerUserId,
            })
          : await issuePurchaseOrderV2(db, {
              workspaceId: created.ws.id,
              requisitionId: req1.id,
            });
      await logValidatedReceipt(db, {
        workspaceId: created.ws.id,
        poNumber: po1.poNumber,
        recordedByType: 'human',
        recordedById: created.ownerUserId,
        lines: [{ lineNumber: 1, qtyAcceptedMicro: 10_000_000n, qtyRejectedMicro: 0n }],
      });

      // Wave D5: Seed 2 flagship 3-way match exception holds so the demo showcases live fraud & variance protection
      const demoBaseFields = {
        poNumber: po1.poNumber,
        buyerReference: po1.poNumber,
        buyerName: body.companyName,
        buyerEmail: 'finance@demo-buyer.example',
        buyerAddress: { street: 'Beispielweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
        sellerName: 'NordCloud Rechenzentrum GmbH',
        sellerVatId: 'DE298765432',
        sellerEmail: 'billing@nordcloud-demo.example',
        sellerContactName: 'Billing Desk',
        sellerContactPhone: '+49 30 5550100',
        sellerAddress: { street: 'Serverallee 4', postalCode: '60311', city: 'Frankfurt', countryCode: 'DE' },
        currency: body.baseCurrency,
      };
      try {
        const fraudXml = buildXRechnungCiiXml({
          ...demoBaseFields,
          invoiceNumber: 'RE-DEMO-IBAN-SWAP',
          sellerIban: 'DE02500105170137075030', // Swapped attacker IBAN != DE89370400440532013000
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
        const fraudCanonical = await parseEn16931Document(
          Buffer.from(fraudXml.xml, 'utf8'),
          'application/xml'
        );
        await ingestAndRunThreeWayMatch(db, {
          workspaceId: created.ws.id,
          invoice: fraudCanonical,
          wormArchiveUri: `demo://iban-swap/${created.ws.id}`,
          poNumberHint: po1.poNumber,
        });

        const varianceXml = buildXRechnungCiiXml({
          ...demoBaseFields,
          invoiceNumber: 'RE-DEMO-PRICE-VAR',
          sellerIban: 'DE89370400440532013000', // Approved IBAN, but +30% over-billed unit price
          lines: [
            {
              poLineNumber: 1,
              sku: 'SRV-EU-NVME',
              description: 'Managed EU Bare-Metal Node Cluster',
              uomCode: 'C62',
              qtyMicro: 10_000_000n,
              unitPriceMinor: 26_000n, // 260.00 vs PO 200.00 (+30% variance!)
              vatRateBps: 1900,
            },
          ],
        });
        const varianceCanonical = await parseEn16931Document(
          Buffer.from(varianceXml.xml, 'utf8'),
          'application/xml'
        );
        await ingestAndRunThreeWayMatch(db, {
          workspaceId: created.ws.id,
          invoice: varianceCanonical,
          wormArchiveUri: `demo://price-var/${created.ws.id}`,
          poNumberHint: po1.poNumber,
        });
      } catch (err) {
        console.warn('[openpo-demo] optional exception-hold demo seed skipped:', err);
      }

      // 2. Escalated agent requisition (€650 > €250 workspace auto-approve cap -> pending approval queue!)
      const reqEscalated = await submitRequisitionWithAntiSmurfing(db, {
        workspaceId: created.ws.id,
        costCenterCode: 'GENERAL',
        vendorId: created.demoVendorId,
        requesterType: 'agent',
        requesterId: 'agent-primary',
        justification:
          'Agent requested extra GPU reserve capacity (exceeds €250.00 workspace auto-approval cap)',
        currency: body.baseCurrency,
        idempotencyKey: `demo-escalated:${created.ws.id}`,
        lines: [
          {
            sku: 'GPU-RESERVE-01',
            description: 'Dedicated Inference GPU Capacity (Monthly)',
            uomCode: 'C62',
            qtyMicro: 1_000_000n,
            unitPriceMinor: 65_000n, // 650.00
          },
        ],
      });

      demoWalkthrough = {
        poNumber: po1.poNumber,
        supplierPortalPath: `/o/${po1.supplierPortalToken}`,
        escalatedRequisitionId: reqEscalated.id,
      };
    }

    const apiPublicUrl = (
      process.env.OPENPO_PUBLIC_API_URL ??
      deps.appBaseUrl.replace('://openpo.dev', '://api.openpo.dev')
    ).replace(/\/+$/, '');

    return c.json(
      {
        workspace: {
          id: created.ws.id,
          name: created.ws.name,
          baseCurrency: created.ws.baseCurrency,
          timezone: created.ws.timezone,
          planTier: created.ws.planTier,
          isDemo: created.ws.isDemo,
          expiresAt: created.ws.expiresAt,
        },
        starterBudgetId: created.starterBudgetId,
        demoWalkthrough,
        credentials: {
          adminApiKey: adminKey.rawKey,
          agentApiKey: agentKey.rawKey,
          note: 'Shown once — store safely. Only SHA-256 hashes are persisted.',
        },
        mcpConfig: {
          mcpServers: {
            openpo: {
              url: `${apiPublicUrl}/v1/mcp`,
              headers: {
                Authorization: `Bearer ${agentKey.rawKey}`,
              },
            },
          },
        },
      },
      201
    );
  });

  return router;
}
