#!/usr/bin/env node
/**
 * Zero-database local OpenPO / OpenBeleg E-Rechnung CLI.
 * Commands:
 *   check <invoice.xml|pdf> [--iban ...] [--po ...] [--net ...]
 *   verify <invoice.xml|pdf> [--context context.json]
 *   verify-batch <folder> [--context batch.json] [--html report.html] [--lang de|en]
 *   verify-receipt <receipt.json|pruefbericht.pdf> [--key pub.pem | --jwks jwks.json|url | --online]
 *   render-report <receipt.json> --out <pruefbericht.pdf> [--lang de|en] [--key pub.pem | --jwks jwks.json|url | --online]
 *   generate <input.json> [--out out.xml] [--pdf out.pdf] [--lang de|en] [--brand openpo|openbeleg]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectEn16931Invoice } from './inspector';
import {
  buildXRechnungCiiXml,
  validateXRechnungInput,
  type XRechnungPoFlipInput,
} from './generator';
import { buildZugferdHybridPdf } from './zugferd';
import { verifyInvoiceLocally, type LocalVerifyContext } from './verifier';
import {
  renderBatchHtmlReport,
  verifyInvoiceBatchLocally,
  type LocalBatchVerifyContext,
} from './batch';
import {
  verifyVerificationReceipt,
  type OpenBelegJwksDocument,
  type OpenBelegVerificationReceipt,
  type VerificationBrand,
} from './receipt';
import {
  buildVerificationReportPdf,
  extractEmbeddedReceiptFromPdf,
  type VerificationReportCheckRow,
} from './receipt-pdf';

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function guessMime(filePath: string): string {
  return filePath.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml';
}

const PINNED_OFFICIAL_JWKS: Record<VerificationBrand, string> = {
  openbeleg: 'https://openbeleg.de/.well-known/openbeleg-jwks.json',
  openpo: 'https://openpo.dev/.well-known/openbeleg-jwks.json',
};

async function loadJwksFromSource(source: string): Promise<OpenBelegJwksDocument> {
  if (/^https:\/\//i.test(source)) {
    const res = await fetch(source, { headers: { accept: 'application/jwk-set+json, application/json' } });
    if (!res.ok) {
      throw new Error(`JWKS_FETCH_FAILED_HTTP_${res.status}`);
    }
    return (await res.json()) as OpenBelegJwksDocument;
  }
  const raw = await readFile(source, 'utf8');
  return JSON.parse(raw) as OpenBelegJwksDocument;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      [
        'openpo-einvoice — local EN 16931 / XRechnung 3.0 & ZUGFeRD checker, 3-way verifier, receipt verifier & generator (no database required)',
        '',
        'Usage:',
        '  check <invoice.xml|pdf> [--iban IBAN] [--po PO-NO] [--net 1000.00]',
        '  verify <invoice.xml|pdf> [--context reference.json]',
        '  verify-batch <folder> [--context batch.json] [--html report.html] [--lang de|en] [--brand openpo|openbeleg]',
        '  verify-receipt <receipt.json|pruefbericht.pdf> [--key pub.pem | --jwks file.json|https://... | --online]',
        '  render-report <receipt.json> --out <pruefbericht.pdf> [--lang de|en] [--key pub.pem | --jwks file.json|https://... | --online]',
        '  generate <invoice.json> [--out invoice.xml] [--pdf invoice.pdf] [--lang de|en] [--brand openpo|openbeleg]',
      ].join('\n')
    );
    return;
  }

  if (cmd === '--version' || cmd === '-v') {
    console.log('@openpo/einvoice 2.0.0');
    return;
  }

  const inputPath = args[1];
  if (!inputPath) {
    console.error(`Missing input path for "${cmd}". Run with --help for usage.`);
    process.exitCode = 1;
    return;
  }

  if (cmd === 'check') {
    const bytes = await readFile(inputPath);
    const report = await inspectEn16931Invoice(bytes, guessMime(inputPath), {
      expectedIban: readFlag(args, '--iban'),
      expectedPoNumber: readFlag(args, '--po'),
      expectedNetEur: readFlag(args, '--net'),
      expectedGrossEur: readFlag(args, '--gross'),
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.verdict === 'HALT_FRAUD_RISK') process.exitCode = 3;
    else if (report.verdict === 'FAIL_COMPLIANCE') process.exitCode = 2;
    return;
  }

  if (cmd === 'verify') {
    const bytes = await readFile(inputPath);
    const ctxPath = readFlag(args, '--context');
    const context: LocalVerifyContext = ctxPath
      ? (JSON.parse(await readFile(ctxPath, 'utf8')) as LocalVerifyContext)
      : {};
    const result = await verifyInvoiceLocally(bytes, guessMime(inputPath), context);
    console.log(JSON.stringify(result, null, 2));
    if (result.decision === 'HALT_FRAUD_RISK') process.exitCode = 3;
    else if (result.decision !== 'APPROVE_FOR_PAYMENT') process.exitCode = 2;
    return;
  }

  if (cmd === 'verify-batch') {
    const entries = await readdir(inputPath, { withFileTypes: true });
    const fileNames = entries
      .filter((e) => e.isFile() && /\.(xml|pdf)$/i.test(e.name))
      .map((e) => e.name)
      .sort();

    const files = await Promise.all(
      fileNames.map(async (name) => ({
        filename: name,
        bytes: await readFile(path.join(inputPath, name)),
        mimeType: guessMime(name),
      }))
    );

    const ctxPath = readFlag(args, '--context');
    const context: LocalBatchVerifyContext = ctxPath
      ? (JSON.parse(await readFile(ctxPath, 'utf8')) as LocalBatchVerifyContext)
      : {};

    const batch = await verifyInvoiceBatchLocally(files, context);
    const htmlPath = readFlag(args, '--html');
    const lang = readFlag(args, '--lang') === 'en' ? 'en' : 'de';
    const brandArg = readFlag(args, '--brand');
    const brand: VerificationBrand = brandArg === 'openbeleg' ? 'openbeleg' : 'openpo';
    if (htmlPath) {
      await writeFile(htmlPath, renderBatchHtmlReport(batch, lang, brand), 'utf8');
    }
    console.log(JSON.stringify(batch, null, 2));
    if (batch.totals.fraudCount > 0) process.exitCode = 3;
    else if (batch.totals.holdCount > 0 || batch.totals.complianceFailCount > 0 || batch.totals.parseErrorCount > 0) {
      process.exitCode = 2;
    }
    return;
  }

  if (cmd === 'verify-receipt') {
    const rawBytes = new Uint8Array(await readFile(inputPath));
    const isPdf =
      inputPath.toLowerCase().endsWith('.pdf') ||
      (rawBytes.length >= 5 && new TextDecoder('ascii').decode(rawBytes.subarray(0, 5)) === '%PDF-');

    let candidate: Partial<OpenBelegVerificationReceipt> | null = null;
    const source: 'pdf_attachment' | 'json' = isPdf ? 'pdf_attachment' : 'json';

    if (isPdf) {
      candidate = await extractEmbeddedReceiptFromPdf(rawBytes);
      if (!candidate) {
        console.log(
          JSON.stringify({ valid: false, source, reason: 'NO_EMBEDDED_RECEIPT_IN_PDF' }, null, 2)
        );
        process.exitCode = 2;
        return;
      }
    } else {
      try {
        candidate = JSON.parse(new TextDecoder('utf-8').decode(rawBytes)) as Partial<OpenBelegVerificationReceipt>;
      } catch {
        console.log(
          JSON.stringify({ valid: false, source, reason: 'INVALID_JSON_SYNTAX' }, null, 2)
        );
        process.exitCode = 2;
        return;
      }
    }

    const keyPath = readFlag(args, '--key');
    const jwksSource = readFlag(args, '--jwks');
    const online = hasFlag(args, '--online');

    if (!keyPath && !jwksSource && !online) {
      console.log(
        JSON.stringify(
          {
            valid: false,
            source,
            reason: 'MISSING_TRUST_ANCHOR',
            hint: 'Provide --key <pub.pem>, --jwks <file.json|https://...>, or --online (uses pinned openbeleg.de / openpo.dev JWKS).',
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      return;
    }

    let verifierKey: string | OpenBelegJwksDocument;
    let trustSource: string;
    if (keyPath) {
      verifierKey = await readFile(keyPath, 'utf8');
      trustSource = `pem:${keyPath}`;
    } else if (jwksSource) {
      verifierKey = await loadJwksFromSource(jwksSource);
      trustSource = `jwks:${jwksSource}`;
    } else {
      // Security invariant: --online strictly uses pinned official JWKS hosts, never an untrusted receipt.jwksUrl
      const brand: VerificationBrand = candidate.brand === 'openpo' ? 'openpo' : 'openbeleg';
      const pinnedUrl = PINNED_OFFICIAL_JWKS[brand];
      verifierKey = await loadJwksFromSource(pinnedUrl);
      trustSource = `pinned:${pinnedUrl}`;
    }

    const result = verifyVerificationReceipt(candidate, verifierKey);
    console.log(JSON.stringify({ ...result, source, trustSource }, null, 2));
    if (!result.valid) process.exitCode = 2;
    return;
  }

  if (cmd === 'render-report') {
    const outPath = readFlag(args, '--out');
    if (!outPath) {
      console.error(
        JSON.stringify(
          {
            ok: false,
            error: 'MISSING_OUT_PATH',
            hint: 'Pass --out <pruefbericht.pdf> along with --key, --jwks, or --online.',
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      return;
    }

    const keyPath = readFlag(args, '--key');
    const jwksSource = readFlag(args, '--jwks');
    const online = hasFlag(args, '--online');
    if (!keyPath && !jwksSource && !online) {
      console.error(
        JSON.stringify(
          {
            ok: false,
            error: 'MISSING_TRUST_ANCHOR',
            hint: 'Security invariant: render-report verifies the Ed25519 signature first. Provide --key <pub.pem>, --jwks <file.json|https://...>, or --online.',
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      return;
    }

    let rawParsed: Record<string, unknown>;
    try {
      rawParsed = JSON.parse(await readFile(inputPath, 'utf8')) as Record<string, unknown>;
    } catch {
      console.error(JSON.stringify({ ok: false, error: 'INVALID_JSON_SYNTAX' }, null, 2));
      process.exitCode = 2;
      return;
    }

    // Accepts either a standalone openbeleg.receipt.v1 JSON or an /api/inspect-einvoice envelope { receipt, checks }
    const candidate = (
      rawParsed && typeof rawParsed === 'object' && 'receipt' in rawParsed
        ? rawParsed.receipt
        : rawParsed
    ) as Partial<OpenBelegVerificationReceipt>;
    const checks = Array.isArray(rawParsed?.checks)
      ? (rawParsed.checks.slice(0, 32) as VerificationReportCheckRow[])
      : undefined;

    let verifierKey: string | OpenBelegJwksDocument;
    let trustSource: string;
    if (keyPath) {
      verifierKey = await readFile(keyPath, 'utf8');
      trustSource = `pem:${keyPath}`;
    } else if (jwksSource) {
      verifierKey = await loadJwksFromSource(jwksSource);
      trustSource = `jwks:${jwksSource}`;
    } else {
      const brand: VerificationBrand = candidate?.brand === 'openpo' ? 'openpo' : 'openbeleg';
      const pinnedUrl = PINNED_OFFICIAL_JWKS[brand];
      verifierKey = await loadJwksFromSource(pinnedUrl);
      trustSource = `pinned:${pinnedUrl}`;
    }

    const verified = verifyVerificationReceipt(candidate, verifierKey);
    if (!verified.valid) {
      console.error(
        JSON.stringify(
          {
            ok: false,
            error: 'INVALID_OR_TAMPERED_RECEIPT',
            reason: verified.reason ?? 'SIGNATURE_INVALID',
            trustSource,
          },
          null,
          2
        )
      );
      process.exitCode = 2;
      return;
    }

    const validReceipt = candidate as OpenBelegVerificationReceipt;
    const lang = readFlag(args, '--lang') === 'en' ? 'en' : 'de';
    const built = await buildVerificationReportPdf(validReceipt, { locale: lang, checks });
    await writeFile(outPath, built.pdfBytes);
    console.log(
      JSON.stringify(
        {
          ok: true,
          outPath,
          filename: built.filename,
          byteLength: built.pdfBytes.byteLength,
          receiptId: validReceipt.receiptId,
          qrUrl: built.qrUrl,
          embeddedReceiptFilename: built.embeddedReceiptFilename,
          trustSource,
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'generate') {
    const raw = JSON.parse(await readFile(inputPath, 'utf8')) as XRechnungPoFlipInput;
    const validation = validateXRechnungInput(raw);
    if (!validation.ok) {
      console.error(JSON.stringify({ ok: false, issues: validation.issues }, null, 2));
      process.exitCode = 2;
      return;
    }
    const outPath = readFlag(args, '--out');
    const pdfPath = readFlag(args, '--pdf');
    const lang = readFlag(args, '--lang') === 'en' ? 'en' : 'de';
    const brandArg = readFlag(args, '--brand');
    const brand: VerificationBrand = brandArg === 'openbeleg' ? 'openbeleg' : 'openpo';

    if (pdfPath) {
      const hybrid = await buildZugferdHybridPdf(raw, { locale: lang, brand });
      await writeFile(pdfPath, hybrid.pdfBytes);
      if (outPath) await writeFile(outPath, hybrid.xml, 'utf8');
      console.log(
        JSON.stringify(
          {
            ok: true,
            pdfPath,
            outPath: outPath ?? null,
            filename: hybrid.filename,
            invoiceTypeCode: hybrid.invoiceTypeCode,
            brand,
            totals: {
              netFormatted: hybrid.totals.netFormatted,
              vatFormatted: hybrid.totals.vatFormatted,
              grossFormatted: hybrid.totals.grossFormatted,
              prepaidFormatted: hybrid.totals.prepaidFormatted,
              duePayableFormatted: hybrid.totals.duePayableFormatted,
            },
          },
          null,
          2
        )
      );
      return;
    }

    const built = buildXRechnungCiiXml(raw);
    if (outPath) {
      await writeFile(outPath, built.xml, 'utf8');
      console.log(
        JSON.stringify(
          {
            ok: true,
            outPath,
            filename: built.filename,
            invoiceTypeCode: built.invoiceTypeCode,
            totals: {
              netFormatted: built.totals.netFormatted,
              vatFormatted: built.totals.vatFormatted,
              grossFormatted: built.totals.grossFormatted,
              prepaidFormatted: built.totals.prepaidFormatted,
              duePayableFormatted: built.totals.duePayableFormatted,
            },
          },
          null,
          2
        )
      );
    } else {
      process.stdout.write(built.xml);
    }
    return;
  }

  console.error(
    `Unknown command "${cmd}". Use check, verify, verify-batch, verify-receipt, render-report, or generate.`
  );
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
