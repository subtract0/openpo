'use client';

import { useEffect, useState } from 'react';

interface BillingUsage {
  planTier: 'free' | 'growth' | 'scale' | 'enterprise';
  subscriptionStatus: string;
  hasStripeCustomer: boolean;
  posUsedThisMonth: number;
  maxPosPerMonth: number | null;
  budgetsUsed: number;
  maxBudgets: number | null;
}

export default function BillingPage() {
  const apiBase = process.env.NEXT_PUBLIC_OPENPO_API_URL ?? 'http://localhost:8787';
  const [token, setToken] = useState<string>('');
  const [usage, setUsage] = useState<BillingUsage | null>(null);
  const [currency, setCurrency] = useState<'eur' | 'usd'>('eur');
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  const [highlightedPlan, setHighlightedPlan] = useState<'growth' | 'scale' | 'enterprise' | null>(
    null
  );
  const [quickCompany, setQuickCompany] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'cancelled' | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const status = params.get('checkout');
      if (status === 'success' || status === 'cancelled') {
        setCheckoutBanner(status);
      }
      const planParam = params.get('plan');
      if (planParam === 'growth' || planParam === 'scale' || planParam === 'enterprise') {
        setHighlightedPlan(planParam);
      }
      const curParam = params.get('currency');
      if (curParam === 'eur' || curParam === 'usd') {
        setCurrency(curParam);
      }
    }
    const saved =
      typeof window !== 'undefined' ? (window.localStorage.getItem('openpo_admin_token') ?? '') : '';
    if (!saved) return;
    setToken(saved);
    fetch(`${apiBase}/api/v1/finance/billing/usage`, {
      headers: { authorization: `Bearer ${saved}` },
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setUsage)
      .catch((e: Error) => setErr(e.message));
  }, [apiBase]);

  async function ensureTokenOrProvision(): Promise<string> {
    if (token) return token;
    const company = quickCompany.trim();
    if (company.length < 2) {
      throw new Error('Enter your company name above (at least 2 characters) to start checkout.');
    }
    const signupRes = await fetch(`${apiBase}/api/v1/public/workspaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: company,
        baseCurrency: currency.toUpperCase(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
        seedStarterData: true,
      }),
    });
    const signupData = await signupRes.json();
    if (!signupRes.ok || !signupData?.credentials?.adminApiKey) {
      throw new Error(signupData?.error ?? `Workspace creation failed (HTTP ${signupRes.status})`);
    }
    const adminKey = String(signupData.credentials.adminApiKey);
    window.localStorage.setItem('openpo_admin_token', adminKey);
    setToken(adminKey);

    // Auto-download JSON backup of keys before redirecting to Stripe so credentials are never lost
    try {
      const backupPayload = JSON.stringify(
        {
          workspace: signupData.workspace,
          adminApiKey: adminKey,
          agentApiKey: signupData.credentials.agentApiKey,
          mcpConfig: signupData.mcpConfig,
        },
        null,
        2
      );
      const blob = new Blob([backupPayload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `openpo-keys-${company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Non-fatal if browser blocks download prior to redirect
    }

    return adminKey;
  }

  async function startCheckout(tier: 'growth' | 'scale' | 'enterprise') {
    setBusy(true);
    setErr(null);
    try {
      const activeToken = await ensureTokenOrProvision();
      const res = await fetch(`${apiBase}/api/v1/finance/billing/checkout`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${activeToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ tier, interval, currency }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Checkout failed');
      window.location.href = data.checkoutUrl;
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Checkout failed');
      setBusy(false);
    }
  }

  async function openPortal() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/finance/billing/portal`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.portalUrl) {
        window.location.href = data.portalUrl;
      } else {
        setErr(data.error ?? 'Portal unavailable');
        setBusy(false);
      }
    } catch {
      setErr('Portal request failed');
      setBusy(false);
    }
  }

  const poPct = usage?.maxPosPerMonth
    ? Math.min(100, (usage.posUsedThisMonth / usage.maxPosPerMonth) * 100)
    : 0;

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-6 font-sans text-neutral-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold">Workspace Billing &amp; Quotas</h1>
          <p className="text-xs text-neutral-500">
            Unlimited human &amp; agent seats · 0% FX markup · EU VAT Reverse Charge supported
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <a href="/dashboard?autostart=demo" className="font-medium text-emerald-700 underline">
            1-Click Live Demo
          </a>
          <a href="/dashboard" className="underline">
            Back to Finance Dashboard
          </a>
        </div>
      </header>

      {checkoutBanner === 'success' && (
        <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
          Subscription checkout completed — plan entitlements sync automatically via Stripe webhook.
        </div>
      )}
      {checkoutBanner === 'cancelled' && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          Checkout was cancelled — your current plan and quotas are unchanged.
        </div>
      )}

      {err && (
        <div className="rounded border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-800">
          {err}
        </div>
      )}

      {!token && (
        <section className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>1-Step Instant Checkout (No Separate Signup Required):</strong> Enter your
              company name below and click any plan — OpenPO creates your workspace, downloads your
              API keys backup, and opens Stripe Checkout immediately.
            </div>
            <a href="/dashboard" className="shrink-0 font-semibold text-emerald-900 underline">
              Or start Free (€0) →
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={quickCompany}
              onChange={(e) => setQuickCompany(e.target.value)}
              placeholder="Your company name (e.g. Acme GmbH)"
              className="min-w-[260px] flex-1 rounded-md border border-emerald-400 bg-white px-3 py-2 text-xs text-neutral-900"
            />
            <span className="font-mono text-[11px] text-emerald-900">
              Then click Growth, Scale, or Enterprise below ↓
            </span>
          </div>
        </section>
      )}

      {usage && (
        <section className="space-y-3 rounded-lg border p-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs uppercase text-neutral-500">Current Plan</span>
              <p className="text-lg font-semibold uppercase">
                {usage.planTier}{' '}
                {usage.subscriptionStatus === 'past_due' && (
                  <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
                    PAYMENT PAST DUE
                  </span>
                )}
              </p>
            </div>
            {usage.hasStripeCustomer && (
              <button
                onClick={openPortal}
                disabled={busy}
                className="rounded border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-50"
              >
                Manage Subscription &amp; VAT Invoices
              </button>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-mono text-xs">
              <span>Monthly Purchase Orders</span>
              <span>
                {usage.posUsedThisMonth} / {usage.maxPosPerMonth ?? 'Unlimited'}
              </span>
            </div>
            {usage.maxPosPerMonth && (
              <div className="h-2 overflow-hidden rounded-full bg-neutral-100">
                <div
                  style={{ width: `${poPct}%` }}
                  className={poPct >= 90 ? 'h-full bg-red-600' : 'h-full bg-neutral-900'}
                />
              </div>
            )}
          </div>
        </section>
      )}

      <div className="flex items-center gap-4 text-xs">
        <div className="inline-flex rounded border p-0.5">
          {(['eur', 'usd'] as const).map((c) => (
            <button
              key={c}
              onClick={() => setCurrency(c)}
              className={`rounded px-3 py-1 font-medium uppercase ${
                currency === c ? 'bg-neutral-900 text-white' : 'text-neutral-600'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded border p-0.5">
          {(['month', 'year'] as const).map((i) => (
            <button
              key={i}
              onClick={() => setInterval(i)}
              className={`rounded px-3 py-1 font-medium ${
                interval === i ? 'bg-neutral-900 text-white' : 'text-neutral-600'
              }`}
            >
              {i === 'month' ? 'Monthly' : 'Annual (2 mo free)'}
            </button>
          ))}
        </div>
      </div>

      <section className="grid gap-6 md:grid-cols-3">
        <div
          className={`flex flex-col justify-between space-y-4 rounded-lg p-6 ${
            highlightedPlan === 'growth' ? 'border-2 border-emerald-600' : 'border'
          }`}
        >
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase text-neutral-500">100% Self-Serve</div>
            <h2 className="text-lg font-semibold">Growth</h2>
            <p className="font-mono text-2xl font-bold">
              {currency === 'eur'
                ? interval === 'year'
                  ? '€1,390/yr'
                  : '€139/mo'
                : interval === 'year'
                  ? '$1,490/yr'
                  : '$149/mo'}
            </p>
            <ul className="space-y-1.5 pt-2 text-xs text-neutral-700">
              <li>• Unlimited human &amp; autonomous agent seats</li>
              <li>• 150 POs/month &amp; 10 cost-center budgets</li>
              <li>• Custom supplier portal domain (po.yourdomain.com)</li>
              <li>• EN 16931 3-way match, DATEV CSV &amp; SEPA pain.001</li>
            </ul>
          </div>
          <button
            disabled={busy || usage?.planTier === 'growth'}
            onClick={() => startCheckout('growth')}
            className="w-full rounded bg-neutral-900 py-2 text-xs font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {usage?.planTier === 'growth'
              ? 'Active Plan'
              : token
                ? 'Upgrade to Growth'
                : 'Create Workspace & Subscribe →'}
          </button>
        </div>

        <div
          className={`flex flex-col justify-between space-y-4 rounded-lg p-6 ${
            highlightedPlan === 'scale' || !highlightedPlan
              ? 'border-2 border-emerald-600'
              : 'border'
          }`}
        >
          <div className="space-y-2">
            <div className="font-mono text-[11px] font-semibold uppercase text-emerald-700">
              100% Self-Serve · Best Value
            </div>
            <h2 className="text-lg font-semibold">Scale</h2>
            <p className="font-mono text-2xl font-bold">
              {currency === 'eur'
                ? interval === 'year'
                  ? '€3,690/yr'
                  : '€369/mo'
                : interval === 'year'
                  ? '$3,990/yr'
                  : '$399/mo'}
            </p>
            <ul className="space-y-1.5 pt-2 text-xs text-neutral-700">
              <li>• Unlimited Purchase Orders &amp; cost-center budgets</li>
              <li>• Multi-stage CFO approval chains &amp; RFQ comparison</li>
              <li>• 60-day Renewal-Trap Watchdog Slack/Telegram alerts</li>
              <li>• High-throughput MCP Streamable HTTP &amp; Ed25519 leases</li>
            </ul>
          </div>
          <button
            disabled={busy || usage?.planTier === 'scale'}
            onClick={() => startCheckout('scale')}
            className="w-full rounded bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {usage?.planTier === 'scale'
              ? 'Active Plan'
              : token
                ? 'Upgrade to Scale'
                : 'Create Workspace & Subscribe →'}
          </button>
        </div>

        <div
          className={`flex flex-col justify-between space-y-4 rounded-lg bg-neutral-950 p-6 text-white ${
            highlightedPlan === 'enterprise' ? 'border-2 border-emerald-400' : 'border'
          }`}
        >
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase text-emerald-400">
              Commercial License + Managed SLA
            </div>
            <h2 className="text-lg font-semibold">Enterprise</h2>
            <p className="font-mono text-2xl font-bold">
              {currency === 'eur'
                ? interval === 'year'
                  ? '€24,900/yr'
                  : '€2,490/mo'
                : interval === 'year'
                  ? '$26,900/yr'
                  : '$2,690/mo'}
            </p>
            <ul className="space-y-1.5 pt-2 text-xs text-neutral-200">
              <li>• Commercial non-AGPL / OEM license rights</li>
              <li>• Commercial ee/ hooks (SIEM sink, ERP sync)</li>
              <li>• Dedicated 4-business-hour EU support SLA</li>
              <li>• Self-serve Stripe Checkout + EU VAT Reverse Charge</li>
            </ul>
          </div>
          <button
            disabled={busy || usage?.planTier === 'enterprise'}
            onClick={() => startCheckout('enterprise')}
            className="w-full rounded bg-emerald-500 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {usage?.planTier === 'enterprise'
              ? 'Active Plan'
              : token
                ? 'Subscribe to Enterprise'
                : 'Create Workspace & Subscribe →'}
          </button>
        </div>
      </section>
    </main>
  );
}
