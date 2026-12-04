import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { parseEn16931Document } from '@openpo/einvoice';
import { ingestAndRunThreeWayMatch, sha256Hex, type WormStorageAdapter } from '@openpo/core';

const MAX_INVOICE_BYTES = 15 * 1024 * 1024; // 15 MB hard ceiling

async function findPoByPortalToken(db: PostgresJsDatabase<typeof schema>, rawToken: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(rawToken)) return null;
  const tokenHash = sha256Hex(rawToken);
  const [po] = await db
    .select()
    .from(schema.purchaseOrders)
    .where(eq(schema.purchaseOrders.supplierPortalTokenHash, tokenHash))
    .limit(1);
  return po ?? null;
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

    return c.json({
      protocol: 'openpo-supplier-v2',
      powered_by: workspace?.planTier === 'free' ? 'OpenPO (AGPLv3)' : null,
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
      .where(eq(schema.purchaseOrders.id, po.id))
      .returning({
        poNumber: schema.purchaseOrders.poNumber,
        status: schema.purchaseOrders.status,
      });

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

    let canonical;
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

    // Pass 2 & Pass 8 WORM Pre-Flight Deduplication: reject duplicate bytes OR duplicate (seller, invoiceNumber) BEFORE locking an 8-year WORM object
    const existingHash = await db.query.inboundInvoices.findFirst({
      where: and(
        eq(schema.inboundInvoices.workspaceId, po.workspaceId),
        eq(schema.inboundInvoices.rawXmlSha256, canonical.rawXmlSha256)
      ),
    });
    if (existingHash) {
      return c.json(
        {
          error: 'DUPLICATE_INVOICE_FILE',
          invoice_id: existingHash.id,
          match_status: existingHash.matchStatus,
        },
        409
      );
    }

    const [existingNum] = await db
      .select({ id: schema.inboundInvoices.id, matchStatus: schema.inboundInvoices.matchStatus })
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.workspaceId, po.workspaceId),
          canonical.sellerVatId
            ? eq(schema.inboundInvoices.sellerVatId, canonical.sellerVatId)
            : isNull(schema.inboundInvoices.sellerVatId),
          eq(schema.inboundInvoices.invoiceNumber, canonical.invoiceNumber)
        )
      )
      .limit(1);
    if (existingNum) {
      return c.json(
        {
          error: 'DUPLICATE_INVOICE',
          invoice_id: existingNum.id,
          invoice_number: canonical.invoiceNumber,
          match_status: existingNum.matchStatus,
        },
        409
      );
    }

    const sha256Hex = crypto.createHash('sha256').update(bytes).digest('hex');
    const wormArchiveUri = await wormStorage.putImmutable({
      key: `${po.workspaceId}/po-${po.poNumber}/${sha256Hex}`,
      bytes,
      contentType: mimeType,
      sha256Hex,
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
        return c.json(
          { error: 'DUPLICATE_INVOICE', invoice_number: canonical.invoiceNumber },
          409
        );
      }
      throw err;
    }

    // Public response never leaks internal budget balances or expected unit prices on critical fraud hold
    const safeExceptions = match.exceptions.map((ex) => ({
      gate: ex.gate,
      code: ex.code,
      invoice_line_id: ex.invoiceLineId ?? null,
    }));

    return c.json(
      {
        po_number: po.poNumber,
        invoice_number: canonical.invoiceNumber,
        source_format: canonical.sourceFormat,
        outcome: match.outcome,
        fast_track_payment_approved: match.outcome !== 'fail',
        exceptions: safeExceptions,
      },
      match.outcome === 'fail' ? 422 : 200
    );
  });

  return router;
}
