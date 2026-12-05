'use client';

import { storeVerifiedWorkspace, workspaceKey } from '../dashboard/workspace-storage';
import { useEffect, useState } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

interface BillingUsage {
  planTier: 'free' | 'growth' | 'scale' | 'enterprise';
  isDemo: boolean;
  checkoutEnabled: boolean;
  portalConfigured?: boolean;
  portalLoginUrl?: string | null;
  hasActiveSubscription: boolean;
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
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [portalLoginUrl, setPortalLoginUrl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [currency, setCurrency] = useState<'eur' | 'usd'>('eur');
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  const [highlightedPlan, setHighlightedPlan] = useState<'growth' | 'scale' | null>(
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
      if (planParam === 'growth' || planParam === 'scale') {
        setHighlightedPlan(planParam);
      }
      const curParam = params.get('currency');
      if (curParam === 'eur' || curParam === 'usd') {
        setCurrency(curParam);
      }
    }
    let ignored = false;
    async function readBilling() {
      const saved = window.localStorage.getItem(workspaceKey);
      if (saved) {
        const response = await fetch(`${apiBase}/api/v1/finance/billing/usage`, {
          headers: { authorization: `Bearer ${saved}` },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Cannot read this workspace. Reconnect in the dashboard to manage billing.');
        const current: BillingUsage = await response.json();
        if (ignored) return;
        if (current.isDemo) {
          storeVerifiedWorkspace(saved, true);
        } else {
          setToken(saved);
          setUsage(current);
          setCheckoutEnabled(current.checkoutEnabled === true);
          setPortalLoginUrl(typeof current.portalLoginUrl === 'string' ? current.portalLoginUrl : null);
          return;
        }
      }
      const response = await fetch(`${apiBase}/api/v1/public/billing-status`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Billing availability could not be loaded.');
      const current = await response.json();
      if (!ignored) {
        setCheckoutEnabled(current.checkoutEnabled === true);
        setPortalLoginUrl(typeof current.portalLoginUrl === 'string' ? current.portalLoginUrl : null);
      }
    }
    void readBilling().catch((e: Error) => {
      if (!ignored) setErr(e.message);
    }).finally(() => { if (!ignored) setReady(true); });
    return () => { ignored = true; };
  }, [apiBase]);

  async function ensureTokenOrProvision(): Promise<string> {
    if (!checkoutEnabled) throw new Error('New subscriptions are paused.');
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
    storeVerifiedWorkspace(adminKey, false);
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

  async function startCheckout(tier: 'growth' | 'scale') {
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
      } else if (portalLoginUrl) {
        window.location.href = portalLoginUrl;
      } else {
        setErr('The billing portal is unavailable right now. Please try again shortly.');
        setBusy(false);
      }
    } catch {
      if (portalLoginUrl) {
        window.location.href = portalLoginUrl;
      } else {
        setErr('Cannot open billing management right now. Please try again shortly.');
        setBusy(false);
      }
    }
  }

  const poPct = usage?.maxPosPerMonth
    ? Math.min(100, (usage.posUsedThisMonth / usage.maxPosPerMonth) * 100)
    : 0;

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale="en" />
      <main className="mx-auto max-w-4xl space-y-8 p-6 font-sans text-neutral-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold">Workspace Billing &amp; Quotas</h1>
          <p className="text-xs text-neutral-500">
            Purchase order and budget limits per workspace
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <a href="/dashboard?autostart=demo" className="font-medium text-emerald-700 underline">
            Try the demo
          </a>
          <a href="/dashboard" className="underline">
            Back to Finance Dashboard
          </a>
        </div>
      </header>

      {checkoutBanner === 'success' && (
        <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
          {usage?.hasActiveSubscription ? 'Your subscription is active.' : 'You returned from checkout. Refresh this page to check your subscription status.'}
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

      {ready && !checkoutEnabled && !err && (
        <p role="status" className="rounded border bg-neutral-50 p-4 text-sm">
          New paid subscriptions are paused pending final Terms &amp; DPA sign-off. You can use the{' '}
          <a href="/check" className="underline">free invoice checker</a>,{' '}
          <a href="/generate" className="underline">XRechnung/ZUGFeRD generator</a>, or explore a{' '}
          <a href="/dashboard?autostart=demo" className="underline">sample workspace</a>.
        </p>
      )}

      {ready && portalLoginUrl && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-emerald-200 bg-white p-4 shadow-sm">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-neutral-950">
              Self-Service Customer Portal (Stripe)
            </h2>
            <p className="text-xs text-neutral-600">
              Existing subscribers can download VAT invoices, update payment methods, or cancel at
              period end anytime — with no support ticket required.
            </p>
          </div>
          <a
            href={portalLoginUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded-md bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700"
          >
            Open Stripe Customer Portal →
          </a>
        </section>
      )}

      {checkoutEnabled && !token && (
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
              Choose Growth or Scale below.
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
                Open Stripe billing portal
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

      <section className="grid gap-6 md:grid-cols-2">
        {(['growth', 'scale'] as const).map((tier) => {
          const growth = tier === 'growth';
          const title = growth ? 'Growth' : 'Scale';
          const monthly = currency === 'eur' ? (growth ? 139 : 369) : (growth ? 149 : 399);
          const amount = new Intl.NumberFormat('en', {
            style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 0,
          }).format(interval === 'year' ? monthly * 10 : monthly);
          return (
            <article key={tier} className={`space-y-4 rounded-lg border p-6 ${highlightedPlan === tier ? 'border-emerald-700' : ''}`}>
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="text-2xl font-bold">{amount}<span className="text-sm font-normal"> / {interval}</span></p>
              <p className="text-sm text-neutral-700">
                {growth ? '150 purchase orders per month and 10 active budgets.' : 'Unlimited purchase orders and active budgets. Removes the OpenPO badge from the supplier portal.'}
              </p>
              {checkoutEnabled && !usage?.hasActiveSubscription && (
                <button disabled={busy} onClick={() => startCheckout(tier)}
                  className="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                  Continue to {title} checkout
                </button>
              )}
            </article>
          );
        })}
      </section>
      <p className="text-xs text-neutral-600">Business subscriptions. Applicable taxes are shown at checkout. Read the <a href="/terms" className="underline">terms</a>, <a href="/privacy" className="underline">privacy notice</a> and <a href="/dpa" className="underline">data processing information</a>.</p>
      </main>
      <SiteFooter locale="en" />
    </div>
  );
}
