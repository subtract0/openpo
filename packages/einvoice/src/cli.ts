#!/usr/bin/env node
/**
 * Zero-database local OpenPO E-Rechnung CLI.
 * Commands:
 *   check <invoice.xml|pdf> [--iban ...] [--po ...] [--net ...]
 *   verify <invoice.xml|pdf> [--context context.json]
 *   verify-batch <folder> [--context batch.json] [--html report.html] [--lang de|en]
 *   generate <input.json> [--out out.xml] [--pdf out.pdf] [--lang de|en]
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

function readFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function guessMime(filePath: string): string {
  return filePath.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/xml';
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      [
        'openpo-einvoice — local EN 16931 / XRechnung 3.0 & ZUGFeRD checker, 3-way verifier, batch auditor & generator (no database required)',
        '',
        'Usage:',
        '  check <invoice.xml|pdf> [--iban IBAN] [--po PO-NO] [--net 1000.00]',
        '  verify <invoice.xml|pdf> [--context reference.json]',
        '  verify-batch <folder> [--context batch.json] [--html report.html] [--lang de|en]',
        '  generate <invoice.json> [--out invoice.xml] [--pdf invoice.pdf] [--lang de|en]',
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
    if (htmlPath) {
      await writeFile(htmlPath, renderBatchHtmlReport(batch, lang), 'utf8');
    }
    console.log(JSON.stringify(batch, null, 2));
    if (batch.totals.fraudCount > 0) process.exitCode = 3;
    else if (batch.totals.holdCount > 0 || batch.totals.complianceFailCount > 0 || batch.totals.parseErrorCount > 0) {
      process.exitCode = 2;
    }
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

    if (pdfPath) {
      const hybrid = await buildZugferdHybridPdf(raw, { locale: lang });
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

  console.error(`Unknown command "${cmd}". Use check, verify, verify-batch, or generate.`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
