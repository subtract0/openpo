import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  buildDemoZugferdPdfBytes,
  buildOpenBelegJwks,
  buildVerificationReportPdf,
  buildXRechnungCiiXml,
  buildZugferdHybridPdf,
  DEMO_EN16931_SAMPLES,
  DEMO_ZUGFERD_SAMPLE_META,
  extractEmbeddedReceiptFromPdf,
  inspectEn16931Invoice,
  signVerificationReceipt,
  validateXRechnungInput,
  verifyInvoiceLocally,
  verifyVerificationReceipt,
  type LocalVerifyContext,
  type OpenBelegVerificationReceipt,
  type VerificationBrand,
  type VerificationReportCheckRow,
  type XRechnungPoFlipInput,
} from '@openpo/einvoice';

const MAX_PUBLIC_EINVOICE_BYTES = 2 * 1024 * 1024; // 2 MB cap matching public HTTP inspector

const jsonText = (data: unknown) =>
  JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);

const okTool = (data: unknown) => ({
  content: [{ type: 'text' as const, text: jsonText(data) }],
});

const errTool = (error: string, extra?: Record<string, unknown>) => ({
  isError: true as const,
  content: [{ type: 'text' as const, text: jsonText({ error, ...extra }) }],
});

const XML_SAMPLE_BY_ID: Record<
  string,
  (typeof DEMO_EN16931_SAMPLES)[keyof typeof DEMO_EN16931_SAMPLES]
> = {
  'clean-xrechnung': DEMO_EN16931_SAMPLES.cleanXrechnung,
  'prepaid-xrechnung': DEMO_EN16931_SAMPLES.prepaidXrechnung,
  'fraud-iban-swap': DEMO_EN16931_SAMPLES.fraudIbanSwap,
  'math-tampered-cii': DEMO_EN16931_SAMPLES.mathTamperedCii,
};

export interface PublicEinvoiceMcpOptions {
  signingKeyPem: string;
  brand: VerificationBrand;
  issuerBaseUrl: string;
}

export function detectApiHostBrand(rawHost: string | null | undefined): {
  brand: VerificationBrand;
  issuerBaseUrl: string;
} {
  const hostname = (rawHost ?? '').toLowerCase().trim().split(':')[0] ?? '';
  if (hostname === 'openbeleg.de' || hostname.endsWith('.openbeleg.de')) {
    return { brand: 'openbeleg', issuerBaseUrl: 'https://openbeleg.de' };
  }
  return { brand: 'openpo', issuerBaseUrl: 'https://openpo.dev' };
}

const postalAddressSchema = z
  .object({
    street: z.string().max(160).optional(),
    city: z.string().max(120).optional(),
    postal_code: z.string().max(32).optional(),
    country_code: z.string().length(2).optional().describe('ISO 3166-1 alpha-2, e.g. DE'),
  })
  .optional();

/**
 * Registers deterministic, stateless, zero-database EN 16931 / OpenBeleg MCP tools and resources.
 * Shared across both the public keyless endpoint (/v1/mcp/public) and the authenticated workspace
 * MCP endpoint (/v1/mcp) to guarantee strict agent-native action parity.
 */
export function registerStatelessEinvoiceMcpTools(
  server: McpServer,
  opts: PublicEinvoiceMcpOptions
): void {
  const jwksUrl = `${opts.issuerBaseUrl}/.well-known/openbeleg-jwks.json`;

  // ── Resource 1: Live Ed25519 JWKS ───────────────────────────────────────────
  server.resource('openbeleg-jwks', 'openbeleg://jwks', async () => {
    const jwks = buildOpenBelegJwks(opts.signingKeyPem, opts.issuerBaseUrl);
    return {
      contents: [
        {
          uri: 'openbeleg://jwks',
          mimeType: 'application/jwk-set+json',
          text: jsonText(jwks),
        },
      ],
    };
  });

  // ── Resource 2: Open Technical Verification Criteria & § 5a UWG Scope ───────
  server.resource('openbeleg-criteria', 'openbeleg://criteria', async () => {
    return {
      contents: [
        {
          uri: 'openbeleg://criteria',
          mimeType: 'application/json',
          text: jsonText({
            brand: opts.brand,
            issuer: opts.issuerBaseUrl,
            jwks_url: jwksUrl,
            criteria_url:
              opts.brand === 'openbeleg'
                ? 'https://openbeleg.de/kriterien'
                : 'https://openpo.dev/trust',
            standards: ['EN 16931', 'XRechnung 3.0.2', 'ZUGFeRD 2.4/2.5 (Factur-X)'],
            checks: [
              'XML_STRUCTURE_AND_XXE_GUARD',
              'BR_CO_10_LINE_SUM_EQUALITY',
              'BR_CO_13_NET_AND_VAT_INTEGRITY',
              'BR_CO_15_GROSS_AND_PREPAID_BT115_PAYABLE',
              'BG_23_VAT_EXEMPTION_BR_E10_BR_AE02_BR_AE10',
              'BR_DE_18_SKONTO_PARSING_AND_PAYABLE',
              'BT31_BT32_TAX_ID_SEPARATION_AND_IBAN_HASH',
              'MOD97_IBAN_CHECKSUM_AND_EXPECTED_IBAN_MATCH',
              'PO_AND_PRECEDING_INVOICE_BT25_BINDING',
              'PDF_A3_EMBEDDED_XML_SHA256_FINGERPRINT',
            ],
            legal_scope_notice:
              'Automated technical EN 16931 self-check and Ed25519 receipt issuance — NOT an accredited DAkkS / eIDAS / KoSIT third-party certification (§ 5a UWG). Zero server-side invoice storage.',
          }),
        },
      ],
    };
  });

  // ── Tool 1: einvoice_list_samples ───────────────────────────────────────────
  server.tool(
    'einvoice_list_samples',
    'Lists the 5 deterministic fictional EN 16931 / XRechnung / ZUGFeRD test fixtures usable with einvoice_inspect for zero-upload smoke testing.',
    {},
    async () => {
      return okTool({
        samples: [
          {
            sample_id: 'clean-xrechnung',
            label: DEMO_EN16931_SAMPLES.cleanXrechnung.label,
            mime_type: DEMO_EN16931_SAMPLES.cleanXrechnung.mimeType,
            expected_verdict: 'PASS',
            expected_iban: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedIban,
            expected_po_number: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedPoNumber,
            expected_net_eur: DEMO_EN16931_SAMPLES.cleanXrechnung.expectedNetEur,
          },
          {
            sample_id: 'prepaid-xrechnung',
            label: DEMO_EN16931_SAMPLES.prepaidXrechnung.label,
            mime_type: DEMO_EN16931_SAMPLES.prepaidXrechnung.mimeType,
            expected_verdict: 'PASS',
            notes: '119.00 EUR gross minus 100.00 EUR BT-113 prepayment = 19.00 EUR BT-115 due payable',
            expected_iban: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedIban,
            expected_po_number: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedPoNumber,
            expected_net_eur: DEMO_EN16931_SAMPLES.prepaidXrechnung.expectedNetEur,
          },
          {
            sample_id: 'fraud-iban-swap',
            label: DEMO_EN16931_SAMPLES.fraudIbanSwap.label,
            mime_type: DEMO_EN16931_SAMPLES.fraudIbanSwap.mimeType,
            expected_verdict: 'HALT_FRAUD_RISK',
            expected_iban: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedIban,
            expected_po_number: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedPoNumber,
            expected_net_eur: DEMO_EN16931_SAMPLES.fraudIbanSwap.expectedNetEur,
          },
          {
            sample_id: 'math-tampered-cii',
            label: DEMO_EN16931_SAMPLES.mathTamperedCii.label,
            mime_type: DEMO_EN16931_SAMPLES.mathTamperedCii.mimeType,
            expected_verdict: 'FAIL_COMPLIANCE',
            expected_iban: DEMO_EN16931_SAMPLES.mathTamperedCii.expectedIban,
            expected_po_number: DEMO_EN16931_SAMPLES.mathTamperedCii.expectedPoNumber,
            expected_net_eur: DEMO_EN16931_SAMPLES.mathTamperedCii.expectedNetEur,
          },
          {
            sample_id: DEMO_ZUGFERD_SAMPLE_META.id,
            label: DEMO_ZUGFERD_SAMPLE_META.label,
            mime_type: DEMO_ZUGFERD_SAMPLE_META.mimeType,
            expected_verdict: 'PASS',
            expected_iban: DEMO_ZUGFERD_SAMPLE_META.expectedIban,
            expected_po_number: DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber,
            expected_net_eur: DEMO_ZUGFERD_SAMPLE_META.expectedNetEur,
          },
        ],
      });
    }
  );

  // ── Tool 2: einvoice_inspect ────────────────────────────────────────────────
  server.tool(
    'einvoice_inspect',
    'Statelessly inspects an EN 16931 XRechnung (UBL/CII XML), base64 ZUGFeRD PDF/A-3, or built-in sample_id for math invariants (BR-CO-10/13/15), BT-115 due payable, BG-23 tax exemptions (BR-E-10 Kleinunternehmer / BR-AE-02 Reverse Charge), BT-31 vs. BT-32 tax IDs, BR-DE-18 Skonto cash-discount math, and IBAN-swap fraud, and issues a signed Ed25519 verification receipt (openbeleg.receipt.v1). Zero storage, never echoes raw IBAN.',
    {
      sample_id: z
        .enum([
          'clean-xrechnung',
          'prepaid-xrechnung',
          'fraud-iban-swap',
          'math-tampered-cii',
          'zugferd-pdf',
        ])
        .optional()
        .describe('Built-in fictional test fixture ID (alternative to xml or file_base64)'),
      xml: z.string().optional().describe('Raw UTF-8 XRechnung / EN 16931 XML document'),
      file_base64: z
        .string()
        .optional()
        .describe('Base64-encoded ZUGFeRD PDF/A-3 or XRechnung XML (max 2 MB decoded)'),
      mime_type: z
        .enum(['application/xml', 'application/pdf'])
        .optional()
        .describe('MIME type for file_base64 (defaults to auto-detection from PDF header)'),
      expected_iban: z.string().optional().describe('Approved supplier IBAN to verify against'),
      expected_po_number: z.string().optional().describe('Expected Purchase Order reference (BT-13)'),
      expected_net_eur: z.string().optional().describe('Expected net amount, e.g. "2000.00"'),
      expected_gross_eur: z.string().optional().describe('Expected gross amount, e.g. "2380.00"'),
      include_receipt: z
        .boolean()
        .default(true)
        .describe('When true, signs and attaches an offline-verifiable Ed25519 receipt'),
    },
    async ({
      sample_id,
      xml,
      file_base64,
      mime_type,
      expected_iban,
      expected_po_number,
      expected_net_eur,
      expected_gross_eur,
      include_receipt,
    }) => {
      try {
        let bytes: Uint8Array;
        let resolvedMime: string = mime_type ?? 'application/xml';
        let expIban = expected_iban?.trim() || undefined;
        let expPo = expected_po_number?.trim() || undefined;
        let expNet = expected_net_eur?.trim() || undefined;
        let expGross = expected_gross_eur?.trim() || undefined;

        if (sample_id === DEMO_ZUGFERD_SAMPLE_META.id) {
          bytes = await buildDemoZugferdPdfBytes();
          resolvedMime = DEMO_ZUGFERD_SAMPLE_META.mimeType;
          expIban = expIban || DEMO_ZUGFERD_SAMPLE_META.expectedIban;
          expPo = expPo || DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber;
          expNet = expNet || DEMO_ZUGFERD_SAMPLE_META.expectedNetEur;
        } else if (sample_id) {
          const sample = XML_SAMPLE_BY_ID[sample_id];
          bytes = new TextEncoder().encode(sample.xml);
          resolvedMime = sample.mimeType;
          expIban = expIban || sample.expectedIban;
          expPo = expPo || sample.expectedPoNumber;
          expNet = expNet || sample.expectedNetEur;
        } else if (file_base64 && file_base64.trim().length > 0) {
          const buf = Buffer.from(file_base64, 'base64');
          if (buf.byteLength === 0 || buf.byteLength > MAX_PUBLIC_EINVOICE_BYTES) {
            return errTool('FILE_SIZE_OUT_OF_RANGE', { max_bytes: MAX_PUBLIC_EINVOICE_BYTES });
          }
          bytes = new Uint8Array(buf);
          if (!mime_type) {
            const isPdf =
              bytes.length >= 5 &&
              new TextDecoder('ascii').decode(bytes.subarray(0, 5)) === '%PDF-';
            resolvedMime = isPdf ? 'application/pdf' : 'application/xml';
          }
        } else if (xml && xml.trim().length > 0) {
          const encoded = new TextEncoder().encode(xml);
          if (encoded.byteLength > MAX_PUBLIC_EINVOICE_BYTES) {
            return errTool('FILE_SIZE_OUT_OF_RANGE', { max_bytes: MAX_PUBLIC_EINVOICE_BYTES });
          }
          bytes = encoded;
          resolvedMime = 'application/xml';
        } else {
          return errTool('MISSING_INPUT', {
            hint: 'Provide one of sample_id, xml, or file_base64.',
          });
        }

        const report = await inspectEn16931Invoice(bytes, resolvedMime, {
          expectedIban: expIban,
          expectedPoNumber: expPo,
          expectedNetEur: expNet,
          expectedGrossEur: expGross,
        });

        const receipt =
          include_receipt && opts.signingKeyPem
            ? signVerificationReceipt(report, opts.signingKeyPem, {
                brand: opts.brand,
                issuerBaseUrl: opts.issuerBaseUrl,
              })
            : null;

        return okTool({
          ...report,
          ...(receipt ? { receipt } : {}),
          jwks_url: jwksUrl,
        });
      } catch (err) {
        return errTool('EINVOICE_INSPECTION_FAILED', {
          code: err instanceof Error ? err.message : 'PARSE_ERROR',
        });
      }
    }
  );

  // ── Tool 3: einvoice_verify_receipt ─────────────────────────────────────────
  server.tool(
    'einvoice_verify_receipt',
    'Cryptographically verifies an openbeleg.receipt.v1 Ed25519 verification receipt JSON object or a base64-encoded OpenBeleg Prüfbericht PDF against the live Ed25519 JWKS. Detects any tampering deterministically.',
    {
      receipt: z
        .record(z.unknown())
        .optional()
        .describe('Signed openbeleg.receipt.v1 JSON object returned by einvoice_inspect or /api/inspect-einvoice'),
      pdf_base64: z
        .string()
        .optional()
        .describe('Base64-encoded OpenBeleg Prüfbericht PDF containing an embedded receipt attachment (max 2 MB)'),
    },
    async ({ receipt, pdf_base64 }) => {
      try {
        let candidate: unknown = receipt;
        let source: 'json' | 'pdf_attachment' = 'json';

        if (!candidate && pdf_base64 && pdf_base64.trim().length > 0) {
          const buf = Buffer.from(pdf_base64, 'base64');
          if (buf.byteLength === 0 || buf.byteLength > MAX_PUBLIC_EINVOICE_BYTES) {
            return errTool('FILE_SIZE_OUT_OF_RANGE', { max_bytes: MAX_PUBLIC_EINVOICE_BYTES });
          }
          const extracted = await extractEmbeddedReceiptFromPdf(new Uint8Array(buf));
          if (!extracted) {
            return okTool({ valid: false, reason: 'NO_EMBEDDED_RECEIPT_IN_PDF', source: 'pdf_attachment' });
          }
          candidate = extracted;
          source = 'pdf_attachment';
        }

        if (!candidate) {
          return errTool('MISSING_RECEIPT_OR_PDF', {
            hint: 'Pass either receipt (JSON object) or pdf_base64 (OpenBeleg Prüfbericht PDF).',
          });
        }

        const jwks = buildOpenBelegJwks(opts.signingKeyPem, opts.issuerBaseUrl);
        const result = verifyVerificationReceipt(candidate, jwks);
        return okTool({ ...result, source, jwks_url: jwksUrl });
      } catch (err) {
        return errTool('RECEIPT_VERIFICATION_FAILED', {
          code: err instanceof Error ? err.message : 'INVALID_INPUT',
        });
      }
    }
  );

  // ── Tool 4: einvoice_generate ───────────────────────────────────────────────
  server.tool(
    'einvoice_generate',
    'Deterministically validates and generates an EN 16931 / XRechnung 3.0.2 CII XML invoice (Types 380, 381, 384; standard VAT, German Kleinunternehmer § 19 UStG Category E, Reverse Charge § 13b UStG Category AE / VATEX-EU-AE, or EU Intra-Community Supply § 4 Nr. 1b UStG Category K / VATEX-EU-IC; BT-113/BT-115 prepayments, BT-25 credit-note reference, and BR-DE-18 Skonto) or a ZUGFeRD Hybrid PDF stamped with the OpenBeleg/OpenPO golden seal, round-trip verifies it, and optionally attaches a signed Ed25519 receipt.',
    {
      invoice_number: z.string().min(1).max(64).describe('BT-1 unique invoice number'),
      document_type: z
        .enum(['380', '381', '384'])
        .default('380')
        .describe('380=Commercial Invoice, 381=Credit Note, 384=Corrected Invoice'),
      tax_regime: z
        .enum(['standard', 'kleinunternehmer', 'reverse_charge', 'intra_community'])
        .default('standard')
        .describe(
          'Tax regime: standard (S/Z), kleinunternehmer (§ 19 UStG Category E + BT-120, accepts seller_tax_number BT-32), reverse_charge (§ 13b UStG Category AE + VATEX-EU-AE, requires seller_vat_id & buyer_vat_id), or intra_community (§ 4 Nr. 1b UStG Category K + VATEX-EU-IC, requires cross-border EU buyer_vat_id & seller_vat_id)'
        ),
      vat_exemption_reason: z
        .string()
        .max(240)
        .optional()
        .describe('Optional custom BT-120 exemption reason text for kleinunternehmer, reverse_charge, or intra_community'),
      currency: z.string().length(3).default('EUR'),
      issue_date_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      due_date_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      delivery_date_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      payment_terms_days: z.number().int().min(0).max(365).optional(),
      skonto_days: z.number().int().min(1).max(180).optional(),
      skonto_percent: z.number().positive().max(50).optional(),
      prepaid_minor: z
        .string()
        .regex(/^\d+$/)
        .optional()
        .describe('BT-113 prepaid amount in integer minor units (e.g. "10000" = 100.00 EUR)'),
      preceding_invoice_number: z
        .string()
        .optional()
        .describe('BT-25 original invoice number (required for 381/384)'),
      po_number: z.string().optional().describe('BT-13 purchase order reference'),
      buyer_reference: z.string().optional().describe('BT-10 Leitweg-ID or buyer reference'),
      buyer_name: z.string().min(1).describe('BT-44 buyer legal name (required)'),
      buyer_vat_id: z
        .string()
        .optional()
        .describe('BT-48 buyer VAT ID, e.g. ATU12345678 or NL123456789B01 (required for reverse_charge / BR-AE-02 and intra_community / BR-IC-02)'),
      buyer_email: z.string().optional().describe('BT-49 buyer electronic address / email (required by PEPPOL-EN16931-R010)'),
      buyer_address: postalAddressSchema.describe('BG-8 buyer postal address: street, postal_code, city, country_code (required by BR-10/BR-11)'),
      seller_name: z.string().min(1).describe('BT-27 seller legal name (required)'),
      seller_vat_id: z
        .string()
        .optional()
        .describe('BT-31 seller VAT ID, e.g. DE123456789 (required for VAT > 0%, reverse_charge, and intra_community; optional for kleinunternehmer if seller_tax_number is set)'),
      seller_tax_number: z
        .string()
        .optional()
        .describe('BT-32 seller German tax number / Steuernummer (schemeID=FC, valid alternative for kleinunternehmer per BR-DE-16)'),
      seller_iban: z.string().min(15).describe('BT-84 seller IBAN (validated via Mod-97)'),
      seller_email: z.string().optional().describe('BT-34/BT-43 seller email (required by BR-DE-2)'),
      seller_contact_name: z.string().optional().describe('BT-41 seller contact person/department (required by BR-DE-2)'),
      seller_contact_phone: z.string().optional().describe('BT-42 seller contact phone (required by BR-DE-2)'),
      seller_address: postalAddressSchema.describe('BG-5 seller postal address: street, postal_code, city, country_code (required by BR-08/BR-09)'),
      lines: z
        .array(
          z.object({
            po_line_number: z.number().int().positive().optional(),
            sku: z.string().optional(),
            description: z.string().min(1),
            uom_code: z.string().default('C62').describe('UN/ECE Rec 20 code: C62=piece, HUR=hour, DAY=day'),
            qty_micro: z
              .string()
              .regex(/^\d+$/)
              .describe('Quantity in integer micro-units ("1000000" = 1.0 unit)'),
            unit_price_minor: z
              .string()
              .regex(/^\d+$/)
              .describe('Net unit price in integer minor units ("10000" = 100.00 EUR)'),
            vat_rate_bps: z
              .number()
              .int()
              .min(0)
              .max(10000)
              .optional()
              .describe('VAT rate in basis points (1900 = 19%, 700 = 7%, 0 = 0%; defaults to 1900 for standard and 0 for kleinunternehmer/reverse_charge/intra_community)'),
          })
        )
        .min(1)
        .max(100),
      format: z.enum(['xml', 'zugferd_pdf']).default('xml'),
      locale: z.enum(['de', 'en']).default('de'),
      brand: z.enum(['openbeleg', 'openpo']).optional(),
      include_receipt: z.boolean().default(true),
    },
    async (input) => {
      const payload: XRechnungPoFlipInput = {
        invoiceNumber: input.invoice_number,
        documentType: input.document_type,
        taxRegime: input.tax_regime,
        vatExemptionReason: input.vat_exemption_reason,
        currency: input.currency.toUpperCase(),
        issueDateIso: input.issue_date_iso,
        dueDateIso: input.due_date_iso,
        deliveryDateIso: input.delivery_date_iso,
        paymentTermsDays: input.payment_terms_days,
        skontoDays: input.skonto_days,
        skontoPercent: input.skonto_percent,
        prepaidMinor: input.prepaid_minor,
        precedingInvoiceNumber: input.preceding_invoice_number,
        poNumber: input.po_number,
        buyerReference: input.buyer_reference,
        buyerName: input.buyer_name,
        buyerVatId: input.buyer_vat_id,
        buyerEmail: input.buyer_email,
        buyerAddress: input.buyer_address
          ? {
              street: input.buyer_address.street,
              city: input.buyer_address.city,
              postalCode: input.buyer_address.postal_code,
              countryCode: input.buyer_address.country_code,
            }
          : undefined,
        sellerName: input.seller_name,
        sellerVatId: input.seller_vat_id,
        sellerTaxNumber: input.seller_tax_number,
        sellerIban: input.seller_iban,
        sellerEmail: input.seller_email,
        sellerContactName: input.seller_contact_name,
        sellerContactPhone: input.seller_contact_phone,
        sellerAddress: input.seller_address
          ? {
              street: input.seller_address.street,
              city: input.seller_address.city,
              postalCode: input.seller_address.postal_code,
              countryCode: input.seller_address.country_code,
            }
          : undefined,
        lines: input.lines.map((line) => ({
          poLineNumber: line.po_line_number,
          sku: line.sku,
          description: line.description,
          uomCode: line.uom_code,
          qtyMicro: line.qty_micro,
          unitPriceMinor: line.unit_price_minor,
          vatRateBps: line.vat_rate_bps,
        })),
      };

      const validation = validateXRechnungInput(payload);
      if (!validation.ok) {
        return errTool('XRECHNUNG_VALIDATION_FAILED', {
          issues: validation.issues,
        });
      }

      const resolvedBrand: VerificationBrand = input.brand ?? opts.brand;
      const resolvedIssuer =
        resolvedBrand === 'openbeleg' ? 'https://openbeleg.de' : 'https://openpo.dev';

      try {
        if (input.format === 'zugferd_pdf') {
          const hybrid = await buildZugferdHybridPdf(payload, {
            locale: input.locale,
            brand: resolvedBrand,
          });
          const inspection = await inspectEn16931Invoice(hybrid.pdfBytes, 'application/pdf', {
            expectedIban: payload.sellerIban,
            expectedPoNumber: payload.poNumber?.trim() || undefined,
          });
          const receipt =
            input.include_receipt && opts.signingKeyPem
              ? signVerificationReceipt(inspection, opts.signingKeyPem, {
                  brand: resolvedBrand,
                  issuerBaseUrl: resolvedIssuer,
                })
              : null;

          return okTool({
            ok: true,
            format: 'zugferd_pdf',
            brand: resolvedBrand,
            tax_regime: input.tax_regime,
            filename: hybrid.filename,
            page_count: hybrid.pageCount,
            xml_sha256: hybrid.xmlSha256,
            pdf_base64: Buffer.from(hybrid.pdfBytes).toString('base64'),
            inspection,
            ...(receipt ? { receipt } : {}),
          });
        }

        const built = buildXRechnungCiiXml(payload);
        const inspection = await inspectEn16931Invoice(
          new TextEncoder().encode(built.xml),
          'application/xml',
          {
            expectedIban: payload.sellerIban,
            expectedPoNumber: payload.poNumber?.trim() || undefined,
          }
        );
        const receipt =
          input.include_receipt && opts.signingKeyPem
            ? signVerificationReceipt(inspection, opts.signingKeyPem, {
                brand: resolvedBrand,
                issuerBaseUrl: resolvedIssuer,
              })
            : null;

        return okTool({
          ok: true,
          format: 'xml',
          brand: resolvedBrand,
          tax_regime: built.taxRegime,
          filename: built.filename,
          invoice_type_code: built.invoiceTypeCode,
          xml: built.xml,
          xml_sha256: inspection.rawXmlSha256,
          totals: {
            net_minor: built.totals.netMinor.toString(),
            vat_minor: built.totals.vatMinor.toString(),
            gross_minor: built.totals.grossMinor.toString(),
            prepaid_minor: built.totals.prepaidMinor.toString(),
            due_payable_minor: built.totals.duePayableMinor.toString(),
            net_formatted: built.totals.netFormatted,
            vat_formatted: built.totals.vatFormatted,
            gross_formatted: built.totals.grossFormatted,
            prepaid_formatted: built.totals.prepaidFormatted,
            due_payable_formatted: built.totals.duePayableFormatted,
          },
          inspection,
          ...(receipt ? { receipt } : {}),
        });
      } catch (err) {
        return errTool('XRECHNUNG_GENERATION_FAILED', {
          code: err instanceof Error ? err.message : 'GENERATION_ERROR',
        });
      }
    }
  );

  // ── Tool 5: einvoice_render_report_pdf ──────────────────────────────────────
  server.tool(
    'einvoice_render_report_pdf',
    'Renders a printable 1-page A4 OpenBeleg/OpenPO PDF Prüfbericht (with scannable verification QR code and embedded openbeleg-receipt.json) from a signed openbeleg.receipt.v1 JSON receipt. Cryptographically verifies the signature before rendering and refuses unsigned or tampered receipts.',
    {
      receipt: z
        .record(z.unknown())
        .describe(
          'Signed openbeleg.receipt.v1 JSON object returned by einvoice_inspect or einvoice_generate'
        ),
      checks: z
        .array(
          z.object({
            code: z.string(),
            title: z.string(),
            status: z.string(),
            detail: z.string().optional(),
          })
        )
        .max(32)
        .optional()
        .describe('Optional check rows from einvoice_inspect report.checks to include in the PDF'),
      locale: z
        .enum(['de', 'en'])
        .default('de')
        .describe('Report language ("de" or "en")'),
    },
    async ({ receipt, checks, locale }) => {
      if (!opts.signingKeyPem) {
        return errTool('SIGNING_KEY_NOT_CONFIGURED');
      }
      try {
        const jwks = buildOpenBelegJwks(opts.signingKeyPem, opts.issuerBaseUrl);
        // Security invariant: never render a Prüfbericht PDF for an unsigned or tampered receipt.
        const verified = verifyVerificationReceipt(receipt, jwks);
        if (!verified.valid) {
          return errTool('INVALID_OR_TAMPERED_RECEIPT', {
            reason: verified.reason ?? 'SIGNATURE_INVALID',
          });
        }

        const validReceipt = receipt as unknown as OpenBelegVerificationReceipt;
        const built = await buildVerificationReportPdf(validReceipt, {
          locale,
          checks: checks as VerificationReportCheckRow[] | undefined,
        });

        return okTool({
          ok: true,
          filename: built.filename,
          mime_type: 'application/pdf',
          byte_length: built.pdfBytes.byteLength,
          receipt_id: validReceipt.receiptId,
          qr_url: built.qrUrl,
          embedded_receipt_filename: built.embeddedReceiptFilename,
          pdf_base64: Buffer.from(built.pdfBytes).toString('base64'),
        });
      } catch (err) {
        return errTool('RECEIPT_PDF_RENDER_FAILED', {
          code: err instanceof Error ? err.message : 'RENDER_ERROR',
        });
      }
    }
  );

  // ── Tool 6: einvoice_verify_three_way ───────────────────────────────────────
  server.tool(
    'einvoice_verify_three_way',
    'Statelessly runs deterministic 6-gate EN 16931 3-way verification (BG-23 tax exemptions BR-E/BR-AE, BT-115 due payable, BR-DE-18 Skonto, approved vendor IBAN-swap BEC gate, strict BT-132/SKU PO line pairing, goods-receipt quantity ceiling, and BigInt unit-price tolerance) on an XRechnung XML, base64 ZUGFeRD PDF, or sample_id. Returns APPROVE_FOR_PAYMENT, HOLD_FOR_REVIEW, HALT_FRAUD_RISK, or REJECT_COMPLIANCE with exact payableMinor and zero storage.',
    {
      sample_id: z
        .enum([
          'clean-xrechnung',
          'prepaid-xrechnung',
          'fraud-iban-swap',
          'math-tampered-cii',
          'zugferd-pdf',
        ])
        .optional()
        .describe('Built-in fictional test fixture ID (alternative to xml or file_base64)'),
      xml: z.string().optional().describe('Raw UTF-8 XRechnung / EN 16931 XML document'),
      file_base64: z
        .string()
        .optional()
        .describe('Base64-encoded ZUGFeRD PDF/A-3 or XRechnung XML (max 2 MB decoded)'),
      mime_type: z
        .enum(['application/xml', 'application/pdf'])
        .optional()
        .describe('MIME type for file_base64 (auto-detected from PDF header if omitted)'),
      approved_vendor: z
        .object({
          status: z.enum(['approved', 'blocked', 'pending']).optional(),
          vat_id: z.string().optional().describe('Approved seller VAT ID (BT-31) or German tax number (BT-32)'),
          iban: z.string().optional().describe('Approved supplier IBAN (hashed locally; never echoed back)'),
        })
        .optional()
        .describe('Approved vendor master data for Gate 2 IBAN-swap and VAT checks'),
      order: z
        .object({
          po_number: z.string().min(1).describe('Expected Purchase Order number matching BT-13'),
          currency: z.string().length(3).optional(),
          lines: z
            .array(
              z.object({
                line_number: z.number().int().positive().describe('Buyer PO line number matching BT-132'),
                sku: z.string().optional(),
                description: z.string().optional(),
                qty_ordered_micro: z
                  .string()
                  .regex(/^\d+$/)
                  .describe('Ordered quantity in integer micro-units ("1000000" = 1.0 unit)'),
                unit_price_minor: z
                  .string()
                  .regex(/^\d+$/)
                  .describe('Expected unit net price in integer minor units ("10000" = 100.00 EUR)'),
                qty_received_micro: z
                  .string()
                  .regex(/^\d+$/)
                  .optional()
                  .describe('Cumulative accepted goods receipt quantity in micro-units'),
              })
            )
            .max(500)
            .optional(),
        })
        .optional()
        .describe('Purchase Order & optional goods receipt lines for Gates 3–5 matching'),
      tolerance_bps: z
        .number()
        .int()
        .min(0)
        .max(2500)
        .default(100)
        .describe('Unit price and net tolerance in basis points (100 = 1.00%, max 2500 = 25%)'),
    },
    async ({ sample_id, xml, file_base64, mime_type, approved_vendor, order, tolerance_bps }) => {
      try {
        let bytes: Uint8Array;
        let resolvedMime: string = mime_type ?? 'application/xml';
        let defaultVendorIban: string | undefined;
        let defaultPoNumber: string | undefined;

        if (sample_id === DEMO_ZUGFERD_SAMPLE_META.id) {
          bytes = await buildDemoZugferdPdfBytes();
          resolvedMime = DEMO_ZUGFERD_SAMPLE_META.mimeType;
          defaultVendorIban = DEMO_ZUGFERD_SAMPLE_META.expectedIban;
          defaultPoNumber = DEMO_ZUGFERD_SAMPLE_META.expectedPoNumber;
        } else if (sample_id) {
          const sample = XML_SAMPLE_BY_ID[sample_id];
          bytes = new TextEncoder().encode(sample.xml);
          resolvedMime = sample.mimeType;
          defaultVendorIban = sample.expectedIban;
          defaultPoNumber = sample.expectedPoNumber;
        } else if (file_base64 && file_base64.trim().length > 0) {
          const buf = Buffer.from(file_base64, 'base64');
          if (buf.byteLength === 0 || buf.byteLength > MAX_PUBLIC_EINVOICE_BYTES) {
            return errTool('FILE_SIZE_OUT_OF_RANGE', { max_bytes: MAX_PUBLIC_EINVOICE_BYTES });
          }
          bytes = new Uint8Array(buf);
          if (!mime_type) {
            const isPdf =
              bytes.length >= 5 &&
              new TextDecoder('ascii').decode(bytes.subarray(0, 5)) === '%PDF-';
            resolvedMime = isPdf ? 'application/pdf' : 'application/xml';
          }
        } else if (xml && xml.trim().length > 0) {
          const encoded = new TextEncoder().encode(xml);
          if (encoded.byteLength > MAX_PUBLIC_EINVOICE_BYTES) {
            return errTool('FILE_SIZE_OUT_OF_RANGE', { max_bytes: MAX_PUBLIC_EINVOICE_BYTES });
          }
          bytes = encoded;
          resolvedMime = 'application/xml';
        } else {
          return errTool('MISSING_INPUT', {
            hint: 'Provide one of sample_id, xml, or file_base64.',
          });
        }

        const context: LocalVerifyContext = {
          toleranceBps: tolerance_bps,
          ...(approved_vendor
            ? {
                approvedVendor: {
                  status: approved_vendor.status ?? 'approved',
                  vatId: approved_vendor.vat_id,
                  iban: approved_vendor.iban,
                },
              }
            : defaultVendorIban
              ? { approvedVendor: { status: 'approved', iban: defaultVendorIban } }
              : {}),
          ...(order
            ? {
                order: {
                  poNumber: order.po_number,
                  currency: order.currency,
                  lines: order.lines?.map((l) => ({
                    lineNumber: l.line_number,
                    sku: l.sku,
                    description: l.description,
                    qtyOrderedMicro: l.qty_ordered_micro,
                    unitPriceMinor: l.unit_price_minor,
                    qtyReceivedMicro: l.qty_received_micro,
                  })),
                },
              }
            : defaultPoNumber
              ? { order: { poNumber: defaultPoNumber } }
              : {}),
        };

        const result = await verifyInvoiceLocally(bytes, resolvedMime, context);
        return okTool(result);
      } catch (err) {
        return errTool('THREE_WAY_VERIFICATION_FAILED', {
          code: err instanceof Error ? err.message : 'PARSE_ERROR',
        });
      }
    }
  );
}
