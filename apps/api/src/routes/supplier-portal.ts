import { Hono } from 'hono';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { parseEn16931Document } from '@openpo/einvoice';
import {
  ingestAndRunThreeWayMatch,
  PLAN_ENTITLEMENTS,
  sha256Hex,
  type PlanTier,
  type WormStorageAdapter,
} from '@openpo/core';

const MAX_INVOICE_BYTES = 15 * 1024 * 1024; // 15 MB hard ceiling

async function findPoByPortalToken(db: PostgresJsDatabase<typeof schema>, rawToken: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(rawToken)) return null;
  const tokenHash = sha256Hex(rawToken);
  const [row] = await db
    .select({ po: schema.purchaseOrders })
    .from(schema.purchaseOrders)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.purchaseOrders.workspaceId))
    .where(and(
      eq(schema.purchaseOrders.supplierPortalTokenHash, tokenHash),
      or(
        eq(schema.workspaces.isDemo, false),
        gt(schema.workspaces.expiresAt, new Date())
      )
    ))
    .limit(1);
  return row?.po ?? null;
}

export function createSupplierPortalRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  wormStorage: WormStorageAdapter;
}) {
  const { db, wormStorage } = deps;
  const router = new Hono();

  // ── GET /portal/o/:token (Human UI payload + Machine-Readable Agent JSON; strictly side-effect-free) ─
  router.get('/portal/o/:token', async (c) => {
    const token = c.req.param('token');
    const po = await findPoByPortalToken(db, token);

    if (!po) return c.json({ error: 'INVALID_OR_EXPIRED_PO_TOKEN' }, 404);
    if (po.status === 'cancelled') {
      return c.json({ error: 'PO_LINK_EXPIRED_CANCELLED' }, 410);
    }

    const [workspace, vendor, lines] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, po.workspaceId) }),
      db.query.vendors.findFirst({ where: eq(schema.vendors.id, po.vendorId) }),
      db
        .select()
        .from(schema.purchaseOrderLines)
        .where(eq(schema.purchaseOrderLines.poId, po.id)),
    ]);

    const tier = (workspace?.planTier ?? 'free') as PlanTier;
    const whiteLabel = (PLAN_ENTITLEMENTS[tier] ?? PLAN_ENTITLEMENTS.free).whiteLabelPortal;

    return c.json({
      protocol: 'openpo-supplier-v2',
      powered_by: whiteLabel ? null : 'OpenPO',
      is_demo: Boolean(workspace?.isDemo),
      buyer_name: workspace?.name ?? 'Buyer',
      vendor_name: vendor?.legalName ?? 'Vendor',
      po_number: po.poNumber,
      currency: po.currency.trim(),
      status: po.status,
      total_net_minor: po.totalNetMinor.toString(),
      issued_at: po.issuedAt,
      en16931_requirements: {
        bt13_order_reference: po.poNumber,
        accepted_formats: ['xrechnung_ubl', 'xrechnung_cii', 'zugferd_2_4_pdfa3', 'facturx_pdfa3'],
        upload_endpoint: `/portal/o/${token}/invoices`,
      },
      lines: lines.map((l) => ({
        line_number_bt132: l.lineNumber,
        sku: l.sku,
        description: l.description,
        uom_code: l.uomCode,
        qty_ordered_micro: l.qtyOrderedMicro.toString(),
        unit_price_minor: l.unitPriceMinor.toString(),
        line_net_minor: l.lineNetMinor.toString(),
        vat_rate_bps: l.vatRateBps,
      })),
    });
  });

  // ── POST /portal/o/:token/acknowledge ─────────────────────────────────────
  router.post('/portal/o/:token/acknowledge', async (c) => {
    const token = c.req.param('token');
    const po = await findPoByPortalToken(db, token);

    if (!po) return c.json({ error: 'INVALID_OR_EXPIRED_PO_TOKEN' }, 404);
    if (po.status === 'cancelled' || po.status === 'closed') {
      return c.json({ error: `PO_LINK_LOCKED:${po.status}` }, 410);
    }
    if (po.status !== 'issued') {
      return c.json({ acknowledged: true, poNumber: po.poNumber, status: po.status });
    }

    const [updated] = await db
      .update(schema.purchaseOrders)
      .set({ status: 'acknowledged' })
      .where(and(eq(schema.purchaseOrders.id, po.id), eq(schema.purchaseOrders.status, 'issued')))
      .returning({
        poNumber: schema.purchaseOrders.poNumber,
        status: schema.purchaseOrders.status,
      });

    if (!updated) return c.json({ error: 'PO_STATUS_CHANGED' }, 409);
    return c.json({ acknowledged: true, ...updated });
  });

  // ── POST /portal/o/:token/invoices (Multipart XML or ZUGFeRD PDF/A-3) ─────
  router.post('/portal/o/:token/invoices', async (c) => {
    const token = c.req.param('token');
    const po = await findPoByPortalToken(db, token);

    if (!po) return c.json({ error: 'INVALID_OR_EXPIRED_PO_TOKEN' }, 404);
    if (po.status === 'cancelled' || po.status === 'closed') {
      return c.json({ error: `PO_LINK_LOCKED:${po.status}` }, 410);
    }

    const declaredLength = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_INVOICE_BYTES + 1_048_576) {
      return c.json({ error: 'FILE_SIZE_OUT_OF_BOUNDS', max_bytes: MAX_INVOICE_BYTES }, 413);
    }

    const body = await c.req.parseBody();
    const file = body['invoice'];
    if (!(file instanceof File)) {
      return c.json({ error: 'MISSING_MULTIPART_FILE_FIELD:invoice' }, 400);
    }
    if (file.size === 0 || file.size > MAX_INVOICE_BYTES) {
      return c.json({ error: 'FILE_SIZE_OUT_OF_BOUNDS', max_bytes: MAX_INVOICE_BYTES }, 413);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType =
      file.type ||
      (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml');

    let canonical: Awaited<ReturnType<typeof parseEn16931Document>>;
    try {
      canonical = await parseEn16931Document(bytes, mimeType);
    } catch (err) {
      return c.json(
        {
          error: 'EN16931_PARSE_FAILED',
          detail: err instanceof Error ? err.message : 'Invalid XRechnung/ZUGFeRD document',
        },
        422
      );
    }

    // Pass 8 Security Fix: Bind supplier portal uploads strictly to this token's PO (prevents cross-PO probing)
    if (canonical.poReferenceRaw && canonical.poReferenceRaw.trim() !== po.poNumber) {
      return c.json(
        {
          error: 'PO_REFERENCE_MISMATCH',
          expected_po_number: po.poNumber,
          received_po_reference: canonical.poReferenceRaw.trim(),
        },
        422
      );
    }

    const workspace = await db.query.workspaces.findFirst({
      columns: { isDemo: true },
      where: eq(schema.workspaces.id, po.workspaceId),
    });
    if (!workspace) return c.json({ error: 'INVALID_OR_EXPIRED_PO_TOKEN' }, 404);
    const isDemoWorkspace = workspace.isDemo;
    const receipt = () => c.json({
      po_number: po.poNumber,
      invoice_number: canonical.invoiceNumber,
      reference_id: canonical.rawXmlSha256,
      status: 'received',
      message: 'Invoice received. The buyer will review it.',
    }, 202);

    // Replayed uploads receive the same receipt. An amended document must have its own number.
    const duplicateResponse = async () => {
      const byHash = await db.query.inboundInvoices.findFirst({
        columns: { poReferenceRaw: true, matchedPoId: true },
        where: and(
          eq(schema.inboundInvoices.workspaceId, po.workspaceId),
          eq(schema.inboundInvoices.rawXmlSha256, canonical.rawXmlSha256)
        ),
      });
      if (byHash && !isDemoWorkspace &&
          (byHash.matchedPoId === po.id || byHash.poReferenceRaw === po.poNumber)) {
        return receipt();
      }
      if (byHash) return c.json({ error: 'DUPLICATE_INVOICE_FILE' }, 409);

      const byNumber = await db.query.inboundInvoices.findFirst({
        columns: { id: true },
        where: and(
          eq(schema.inboundInvoices.workspaceId, po.workspaceId),
          canonical.sellerVatId
            ? eq(schema.inboundInvoices.sellerVatId, canonical.sellerVatId)
            : isNull(schema.inboundInvoices.sellerVatId),
          eq(schema.inboundInvoices.invoiceNumber, canonical.invoiceNumber)
        ),
      });
      return byNumber ? c.json({ error: 'DUPLICATE_INVOICE' }, 409) : null;
    };
    const previous = await duplicateResponse();
    if (previous) return previous;

    const sha256Digest = canonical.rawXmlSha256;
    // Pass 16 Fix: Demo sandboxes never write permanent files into production WORM storage
    const wormArchiveUri = isDemoWorkspace
      ? `demo-mem://sha256/${sha256Digest}`
      : await wormStorage.putImmutable({
          key: `${po.workspaceId}/po-${po.poNumber}/${sha256Digest}`,
          bytes,
          contentType: mimeType,
          sha256Hex: sha256Digest,
          retentionYears: 8,
        });

    let match;
    try {
      match = await ingestAndRunThreeWayMatch(db, {
        workspaceId: po.workspaceId,
        invoice: canonical,
        wormArchiveUri,
        poNumberHint: po.poNumber,
        closePoOnMatch: false, // Partial shipments allowed until buyer marks final close
      });
    } catch (err) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        const duplicate = await duplicateResponse();
        if (duplicate) return duplicate;
      }
      throw err;
    }

    if (!isDemoWorkspace) return receipt();

    const safeDemoExceptions = match.exceptions.map((ex) => ({
      gate: ex.gate,
      code: ex.code,
      invoice_line_id: ex.invoiceLineId ?? null,
    }));

    return c.json(
      {
        po_number: po.poNumber,
        invoice_number: canonical.invoiceNumber,
        reference_id: match.invoiceId,
        source_format: canonical.sourceFormat,
        is_demo: true,
        status: match.outcome === 'fail' ? 'received_under_review' : 'received_verified',
        outcome: match.outcome,
        exceptions: safeDemoExceptions,
        message:
          match.outcome === 'fail'
            ? 'Demo simulation halted: finance review required before payout.'
            : 'Sample invoice matched the purchase order.',
      },
      match.outcome === 'fail' ? 422 : 200
    );
  });

  return router;
}
