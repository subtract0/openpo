import { Hono } from 'hono';
import {
  buildXRechnungCiiXml,
  buildZugferdHybridPdf,
  inspectEn16931Invoice,
  validateXRechnungInput,
  verifyInvoiceLocally,
  XRechnungValidationError,
  type LocalVerifyContext,
  type XRechnungPoFlipInput,
} from '@openpo/einvoice';
import { createPortalRateLimit } from '../middleware/portal-guard';

const MAX_PUBLIC_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB strict cap for public inspector

/**
 * Stateless public EN 16931 / XRechnung / ZUGFeRD 3-Way Match & IBAN-Fraud Inspector.
 * - Zero database writes, zero disk persistence, zero raw IBAN echo.
 * - Rate-limited per IP (20 requests / 5 minutes) and bounded at 2 MB.
 */
export function createPublicCheckerRouter() {
  const app = new Hono();

  app.use('/api/v1/public/inspect-einvoice', createPortalRateLimit(20, 5 * 60_000));

  app.post('/api/v1/public/inspect-einvoice', async (c) => {
    const contentType = (c.req.header('content-type') ?? '').toLowerCase();
    let bytes: Uint8Array;
    let mimeType = 'application/xml';
    let expectedIban: string | undefined;
    let expectedPoNumber: string | undefined;
    let expectedNetEur: string | undefined;
    let expectedGrossEur: string | undefined;

    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') {
        return c.json({ error: 'MISSING_FILE_FIELD' }, 400);
      }
      if (file.size === 0 || file.size > MAX_PUBLIC_UPLOAD_BYTES) {
        return c.json(
          { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
          413
        );
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml');
      expectedIban = String(form.get('expectedIban') ?? '').trim() || undefined;
      expectedPoNumber = String(form.get('expectedPoNumber') ?? '').trim() || undefined;
      expectedNetEur = String(form.get('expectedNetEur') ?? '').trim() || undefined;
      expectedGrossEur = String(form.get('expectedGrossEur') ?? '').trim() || undefined;
    } else if (contentType.includes('application/json')) {
      const body = (await c.req.json()) as {
        xml?: string;
        fileBase64?: string;
        mimeType?: string;
        expectedIban?: string;
        expectedPoNumber?: string;
        expectedNetEur?: string;
        expectedGrossEur?: string;
      };
      if (body.fileBase64) {
        const buf = Buffer.from(body.fileBase64, 'base64');
        if (buf.byteLength === 0 || buf.byteLength > MAX_PUBLIC_UPLOAD_BYTES) {
          return c.json(
            { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
            413
          );
        }
        bytes = new Uint8Array(buf);
        mimeType = body.mimeType || 'application/pdf';
      } else if (typeof body.xml === 'string' && body.xml.trim().length > 0) {
        const buf = Buffer.from(body.xml, 'utf8');
        if (buf.byteLength > MAX_PUBLIC_UPLOAD_BYTES) {
          return c.json(
            { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
            413
          );
        }
        bytes = new Uint8Array(buf);
        mimeType = 'application/xml';
      } else {
        return c.json({ error: 'MISSING_XML_OR_FILE_BASE64' }, 400);
      }
      expectedIban = body.expectedIban?.trim() || undefined;
      expectedPoNumber = body.expectedPoNumber?.trim() || undefined;
      expectedNetEur = body.expectedNetEur?.trim() || undefined;
      expectedGrossEur = body.expectedGrossEur?.trim() || undefined;
    } else {
      const rawBuf = new Uint8Array(await c.req.arrayBuffer());
      if (rawBuf.byteLength === 0 || rawBuf.byteLength > MAX_PUBLIC_UPLOAD_BYTES) {
        return c.json(
          { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
          413
        );
      }
      bytes = rawBuf;
      mimeType = contentType.includes('pdf') ? 'application/pdf' : 'application/xml';
    }

    try {
      const report = await inspectEn16931Invoice(bytes, mimeType, {
        expectedIban,
        expectedPoNumber,
        expectedNetEur,
        expectedGrossEur,
      });
      return c.json(report, 200);
    } catch (err) {
      return c.json(
        {
          error: 'EINVOICE_INSPECTION_FAILED',
          code: err instanceof Error ? err.message : 'PARSE_ERROR',
        },
        422
      );
    }
  });

  app.use('/api/v1/public/generate-xrechnung', createPortalRateLimit(20, 5 * 60_000));

  app.post('/api/v1/public/generate-xrechnung', async (c) => {
    try {
      const body = (await c.req.json()) as XRechnungPoFlipInput & {
        format?: 'xml' | 'zugferd_pdf';
        locale?: 'de' | 'en';
        brand?: 'openbeleg' | 'openpo';
      };
      const validation = validateXRechnungInput(body);
      if (!validation.ok) {
        return c.json(
          { ok: false, error: 'XRECHNUNG_VALIDATION_FAILED', issues: validation.issues },
          422
        );
      }
      const reqHost = (c.req.header('x-forwarded-host') ?? c.req.header('host') ?? '').toLowerCase();
      const brand =
        body.brand === 'openbeleg' || body.brand === 'openpo'
          ? body.brand
          : reqHost.includes('openbeleg.de')
            ? 'openbeleg'
            : 'openpo';
      if (body.format === 'zugferd_pdf') {
        const hybrid = await buildZugferdHybridPdf(body, {
          locale: body.locale === 'en' ? 'en' : 'de',
          brand,
        });
        c.header('content-type', 'application/pdf');
        c.header('content-disposition', `attachment; filename="${hybrid.filename}"`);
        c.header('x-openpo-xml-sha256', hybrid.xmlSha256);
        c.header('x-openpo-page-count', String(hybrid.pageCount));
        c.header('cache-control', 'no-store');
        return c.body(Buffer.from(hybrid.pdfBytes), 200);
      }
      const built = buildXRechnungCiiXml(body);
      const inspection = await inspectEn16931Invoice(
        new TextEncoder().encode(built.xml),
        'application/xml',
        {
          expectedIban: body.sellerIban,
          expectedPoNumber: body.poNumber?.trim() || undefined,
        }
      );
      return c.json(
        {
          ok: true,
          brand,
          taxRegime: built.taxRegime,
          filename: built.filename,
          invoiceTypeCode: built.invoiceTypeCode,
          xml: built.xml,
          xmlSha256: inspection.rawXmlSha256,
          totals: {
            netMinor: built.totals.netMinor.toString(),
            vatMinor: built.totals.vatMinor.toString(),
            grossMinor: built.totals.grossMinor.toString(),
            prepaidMinor: built.totals.prepaidMinor.toString(),
            duePayableMinor: built.totals.duePayableMinor.toString(),
            netFormatted: built.totals.netFormatted,
            vatFormatted: built.totals.vatFormatted,
            grossFormatted: built.totals.grossFormatted,
            prepaidFormatted: built.totals.prepaidFormatted,
            duePayableFormatted: built.totals.duePayableFormatted,
          },
          inspection,
        },
        200
      );
    } catch (err) {
      if (err instanceof XRechnungValidationError) {
        return c.json(
          { ok: false, error: 'XRECHNUNG_VALIDATION_FAILED', issues: err.issues },
          422
        );
      }
      return c.json(
        {
          ok: false,
          error: 'XRECHNUNG_GENERATION_FAILED',
          code: err instanceof Error ? err.message : 'INVALID_PAYLOAD',
        },
        400
      );
    }
  });

  app.use('/api/v1/public/verify-three-way', createPortalRateLimit(20, 5 * 60_000));

  app.post('/api/v1/public/verify-three-way', async (c) => {
    try {
      const body = (await c.req.json()) as {
        xml?: string;
        fileBase64?: string;
        mimeType?: string;
        approvedVendor?: LocalVerifyContext['approvedVendor'];
        order?: LocalVerifyContext['order'];
        toleranceBps?: number;
      };

      let bytes: Uint8Array;
      let mimeType = body.mimeType || 'application/xml';
      if (body.fileBase64) {
        const buf = Buffer.from(body.fileBase64, 'base64');
        if (buf.byteLength === 0 || buf.byteLength > MAX_PUBLIC_UPLOAD_BYTES) {
          return c.json(
            { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
            413
          );
        }
        bytes = new Uint8Array(buf);
        if (!body.mimeType) {
          const isPdf =
            bytes.length >= 5 && new TextDecoder('ascii').decode(bytes.subarray(0, 5)) === '%PDF-';
          mimeType = isPdf ? 'application/pdf' : 'application/xml';
        }
      } else if (typeof body.xml === 'string' && body.xml.trim().length > 0) {
        const buf = Buffer.from(body.xml, 'utf8');
        if (buf.byteLength > MAX_PUBLIC_UPLOAD_BYTES) {
          return c.json(
            { error: 'FILE_SIZE_OUT_OF_RANGE', maxBytes: MAX_PUBLIC_UPLOAD_BYTES },
            413
          );
        }
        bytes = new Uint8Array(buf);
        mimeType = 'application/xml';
      } else {
        return c.json({ error: 'MISSING_XML_OR_FILE_BASE64' }, 400);
      }

      if (body.order?.lines && body.order.lines.length > 500) {
        return c.json({ error: 'TOO_MANY_ORDER_LINES', maxLines: 500 }, 400);
      }

      const toleranceBps =
        typeof body.toleranceBps === 'number' &&
        Number.isInteger(body.toleranceBps) &&
        body.toleranceBps >= 0 &&
        body.toleranceBps <= 2500
          ? body.toleranceBps
          : undefined;

      const result = await verifyInvoiceLocally(bytes, mimeType, {
        approvedVendor: body.approvedVendor,
        order: body.order,
        toleranceBps,
      });
      c.header('cache-control', 'no-store');
      return c.json(result, 200);
    } catch (err) {
      return c.json(
        {
          error: 'THREE_WAY_VERIFICATION_FAILED',
          code: err instanceof Error ? err.message : 'PARSE_ERROR',
        },
        422
      );
    }
  });

  return app;
}
