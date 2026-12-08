'use client';

import { useState } from 'react';
import { MCP_TOOL_COUNTS } from '@openpo/einvoice';

type TabKey = 'curl' | 'mcp' | 'ts';

const SNIPPETS: Record<TabKey, string> = {
  curl: `curl -s https://api.openpo.dev/api/v1/public/inspect-einvoice \\
  -F file=@invoice.xml`,
  mcp: `{
  "mcpServers": {
    "openpo": {
      "type": "http",
      "url": "https://api.openpo.dev/v1/mcp/public"
    }
  }
}`,
  ts: `import { inspectEinvoicePublic } from '@openpo/sdk';

const result = await inspectEinvoicePublic(
  { xml, expectedIban: 'DE89…3000' },
  { brand: 'openpo' }
);`,
};

export function EngineCodeTabs({ de = false }: { de?: boolean }) {
  const [tab, setTab] = useState<TabKey>('curl');
  const [copied, setCopied] = useState(false);

  async function copyCurrent() {
    try {
      await navigator.clipboard.writeText(SNIPPETS[tab]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  }

  const caption =
    tab === 'curl'
      ? de
        ? 'Öffentliche API ohne API-Key · gibt strukturiertes JSON (EN-16931-Befunde + Ed25519-Prüfnachweis) zurück.'
        : 'Keyless public API · returns structured JSON (EN 16931 findings + Ed25519 verification receipt).'
      : tab === 'mcp'
        ? de
          ? `${MCP_TOOL_COUNTS.public} Tools ohne Schlüssel: einvoice_inspect, einvoice_generate, einvoice_verify_three_way, einvoice_verify_receipt, einvoice_render_report_pdf, einvoice_list_samples. ${MCP_TOOL_COUNTS.workspace} Tools mit Workspace-Schlüssel.`
          : `${MCP_TOOL_COUNTS.public} keyless tools: einvoice_inspect, einvoice_generate, einvoice_verify_three_way, einvoice_verify_receipt, einvoice_render_report_pdf, einvoice_list_samples. ${MCP_TOOL_COUNTS.workspace} tools with a workspace key.`
        : de
          ? '@openpo/sdk steht unter MIT. Installation heute aus dem Quellcode (siehe /developers); npm-Veröffentlichung folgt.'
          : '@openpo/sdk is MIT-licensed. Install from source today (see /developers); npm release pending.';

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950 text-neutral-100 shadow-lg">
      <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
        <div className="flex items-center gap-1 text-xs font-medium" role="tablist">
          {([
            ['curl', 'curl'],
            ['mcp', 'MCP'],
            ['ts', 'TypeScript'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setCopied(false);
              }}
              className={`rounded px-2.5 py-1 font-mono text-xs transition ${
                tab === key
                  ? 'bg-emerald-700 text-white'
                  : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={copyCurrent}
          className="rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1 font-mono text-[11px] text-neutral-200 hover:bg-neutral-800"
        >
          {copied ? (de ? 'Kopiert ✓' : 'Copied ✓') : de ? 'Kopieren' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-emerald-200">
        <code>{SNIPPETS[tab]}</code>
      </pre>
      <div className="border-t border-neutral-800 bg-neutral-900/70 px-4 py-2.5 text-[11px] leading-relaxed text-neutral-300">
        {caption}
      </div>
    </div>
  );
}
