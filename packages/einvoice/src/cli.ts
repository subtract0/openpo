#!/usr/bin/env node
/**
 * Zero-database local OpenPO E-Rechnung CLI.
 * Commands:
 *   check <invoice.xml|pdf> [--iban ...] [--po ...] [--net ...]
 *   verify <invoice.xml|pdf> [--context context.json]
 *   generate <input.json> [--out out.xml]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { inspectEn16931Invoice } from './inspector';
import {
  buildXRechnungCiiXml,
  validateXRechnungInput,
  type XRechnungPoFlipInput,
} from './generator';
import { verifyInvoiceLocally, type LocalVerifyContext } from './verifier';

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
        'openpo-einvoice — local EN 16931 / XRechnung 3.0 checker, 3-way verifier & generator (no database required)',
        '',
        'Usage:',
        '  check <invoice.xml|pdf> [--iban IBAN] [--po PO-NO] [--net 1000.00]',
        '  verify <invoice.xml|pdf> [--context reference.json]',
        '  generate <invoice.json> [--out invoice.xml]',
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
    console.error(`Missing input file path for "${cmd}". Run with --help for usage.`);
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

  if (cmd === 'generate') {
    const raw = JSON.parse(await readFile(inputPath, 'utf8')) as XRechnungPoFlipInput;
    const validation = validateXRechnungInput(raw);
    if (!validation.ok) {
      console.error(JSON.stringify({ ok: false, issues: validation.issues }, null, 2));
      process.exitCode = 2;
      return;
    }
    const built = buildXRechnungCiiXml(raw);
    const outPath = readFlag(args, '--out');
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

  console.error(`Unknown command "${cmd}". Use check, verify, or generate.`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
