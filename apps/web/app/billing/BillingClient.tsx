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

export function BillingClient({ initialBrand }: { initialBrand: 'openbeleg' | 'openpo' }) {
  const apiBase = process.env.NEXT_PUBLIC_OPENPO_API_URL ?? 'http://localhost:8787';
  const [brand, setBrand] = useState<'openbeleg' | 'openpo'>(initialBrand);
  const [locale, setLocale] = useState<'de' | 'en'>(initialBrand === 'openbeleg' ? 'de' : 'en');
  const [token, setToken] = useState<string>('');
  const [usage, setUsage] = useState<BillingUsage | null>(null);
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [portalLoginUrl, setPortalLoginUrl] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [currency, setCurrency] = useState<'eur' | 'usd'>('eur');
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  const [highlightedPlan, setHighlightedPlan] = useState<'growth' | 'scale' | null>(null);
  const [quickCompany, setQuickCompany] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'cancelled' | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hostname.toLowerCase();
      if (h === 'openbeleg.de' || h.endsWith('.openbeleg.de')) {
        setBrand('openbeleg');
      }
      const params = new URLSearchParams(window.location.search);
      const langParam = params.get('lang');
      if (langParam === 'de') setLocale('de');
      else if (langParam === 'en') setLocale('en');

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
        if (!response.ok) {
          throw new Error(
            initialBrand === 'openbeleg'
              ? 'Arbeitsbereich konnte nicht geladen werden. Bitte im Dashboard neu verbinden.'
              : 'Cannot read this workspace. Reconnect in the dashboard to manage billing.'
          );
        }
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
    void readBilling()
      .catch((e: Error) => {
        if (!ignored) setErr(e.message);
      })
      .finally(() => {
        if (!ignored) setReady(true);
      });
    return () => {
      ignored = true;
    };
  }, [apiBase, initialBrand]);

  const de = locale === 'de';
  const isBeleg = brand === 'openbeleg';
  const brandName = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const contactEmail = isBeleg ? 'info@openbeleg.de' : 'contact@openpo.dev';
  const publicMcpUrl = isBeleg
    ? 'https://api.openbeleg.de/v1/mcp/public'
    : 'https://api.openpo.dev/v1/mcp/public';

  async function ensureTokenOrProvision(): Promise<string> {
    if (!checkoutEnabled) {
      throw new Error(de ? 'Bezahlte Neukäufe sind aktuell pausiert.' : 'New subscriptions are paused.');
    }
    if (token) return token;
    const company = quickCompany.trim();
    if (company.length < 2) {
      throw new Error(
        de
          ? 'Bitte Firmennamen (mind. 2 Zeichen) oben eintragen, um den Checkout zu starten.'
          : 'Enter your company name above (at least 2 characters) to start checkout.'
      );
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
        setErr(
          de
            ? 'Das Abrechnungsportal ist momentan nicht erreichbar. Bitte kurz erneut versuchen.'
            : 'The billing portal is unavailable right now. Please try again shortly.'
        );
        setBusy(false);
      }
    } catch {
      if (portalLoginUrl) {
        window.location.href = portalLoginUrl;
      } else {
        setErr(
          de
            ? 'Abrechnungsverwaltung derzeit nicht erreichbar. Bitte kurz erneut versuchen.'
            : 'Cannot open billing management right now. Please try again shortly.'
        );
        setBusy(false);
      }
    }
  }

  const poPct = usage?.maxPosPerMonth
    ? Math.min(100, (usage.posUsedThisMonth / usage.maxPosPerMonth) * 100)
    : 0;

  const fmtCurrency = (val: number) =>
    new Intl.NumberFormat(de ? 'de-DE' : 'en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      maximumFractionDigits: 0,
    }).format(val);

  const enterpriseMonthly = currency === 'eur' ? 2490 : 2690;

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />
      <main className="mx-auto max-w-5xl space-y-8 p-6 font-sans text-neutral-900 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {de
                ? `${brandName} · Tarife, API-Volumen & Kundenportal`
                : `${brandName} · Plans, API Quotas & Billing Portal`}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-neutral-600 sm:text-sm">
              {de
                ? 'Großzügig gratis für 99 % (Browser-Prüfung, Ed25519-Prüfbericht, schlüsselfreier MCP & Open-Source-CLI). Verwaltete Tarife für Kanzleien, ERPs & Teams laufen über den OpenPO-Motor — vollautomatisch im Self-Service.'
                : 'Generously free for 99% (browser checks, Ed25519 PDF reports, keyless MCP & open-source CLI). Managed plans for firms, ERPs & finance teams run on the OpenPO engine — fully self-serve.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLocale('de')}
                className={`rounded border px-2.5 py-1 ${de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                DE
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                className={`rounded border px-2.5 py-1 ${!de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                EN
              </button>
            </div>
            <a href="/dashboard?autostart=demo" className="font-medium text-emerald-700 underline">
              {de ? 'Demo testen' : 'Try demo'}
            </a>
            <a href="/dashboard" className="underline">
              {de ? 'Zum Arbeitsbereich' : 'Finance Dashboard'}
            </a>
          </div>
        </header>

        {checkoutBanner === 'success' && (
          <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
            {usage?.hasActiveSubscription
              ? de
                ? 'Dein Abonnement ist aktiv.'
                : 'Your subscription is active.'
              : de
                ? 'Rückkehr vom Checkout — bitte Seite aktualisieren, um den aktiven Status zu prüfen.'
                : 'You returned from checkout. Refresh this page to check your subscription status.'}
          </div>
        )}
        {checkoutBanner === 'cancelled' && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            {de
              ? 'Checkout abgebrochen — dein aktueller Tarif und deine Kontingente bleiben unverändert.'
              : 'Checkout was cancelled — your current plan and quotas are unchanged.'}
          </div>
        )}

        {err && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-800">
            {err}
          </div>
        )}

        {ready && !checkoutEnabled && !err && (
          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
            {de ? (
              <>
                Bezahlte Neukäufe sind bis zur abschließenden Betreiberfreigabe von{' '}
                <a href="/terms?lang=de" className="font-semibold underline">
                  B2B-AGB
                </a>{' '}
                und{' '}
                <a href="/dpa?lang=de" className="font-semibold underline">
                  Art.-28-DSGVO-AVV
                </a>{' '}
                pausiert. Die kostenlosen Dienste (
                <a href="/check?lang=de" className="font-semibold underline">
                  E-Rechnungsprüfung
                </a>
                ,{' '}
                <a href="/generate?lang=de" className="font-semibold underline">
                  ZUGFeRD-/XRechnung-Generator
                </a>
                ,{' '}
                <a href="/verify?lang=de" className="font-semibold underline">
                  Ed25519-Prüfbericht
                </a>
                , schlüsselfreier MCP und{' '}
                <a href="/dashboard?autostart=demo" className="font-semibold underline">
                  Demo-Arbeitsbereich
                </a>
                ) sind sofort ohne Login nutzbar.
              </>
            ) : (
              <>
                New paid subscriptions remain paused pending final operator sign-off on the{' '}
                <a href="/terms?lang=en" className="font-semibold underline">
                  B2B Terms
                </a>{' '}
                and{' '}
                <a href="/dpa?lang=en" className="font-semibold underline">
                  GDPR Art. 28 DPA
                </a>
                . All free services (
                <a href="/check" className="font-semibold underline">
                  invoice checker
                </a>
                ,{' '}
                <a href="/generate" className="font-semibold underline">
                  XRechnung/ZUGFeRD generator
                </a>
                ,{' '}
                <a href="/verify" className="font-semibold underline">
                  Ed25519 verification report
                </a>
                , keyless MCP, and{' '}
                <a href="/dashboard?autostart=demo" className="font-semibold underline">
                  demo workspace
                </a>
                ) are live immediately with zero login.
              </>
            )}
          </p>
        )}

        {ready && portalLoginUrl && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-neutral-950">
                {de
                  ? 'Self-Service-Kundenportal (Stripe)'
                  : 'Self-Service Customer Portal (Stripe)'}
              </h2>
              <p className="text-xs text-neutral-600">
                {de
                  ? 'Bestehende Abonnenten laden dort jederzeit USt-Rechnungen herunter, ändern Zahlungsmittel oder kündigen zum Laufzeitende — komplett ohne Support-Ticket.'
                  : 'Existing subscribers can download VAT invoices, update payment methods, or cancel at period end anytime — with zero support ticket required.'}
              </p>
            </div>
            <a
              href={portalLoginUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-md bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700"
            >
              {de ? 'Stripe-Kundenportal öffnen →' : 'Open Stripe Customer Portal →'}
            </a>
          </section>
        )}

        {checkoutEnabled && !token && (
          <section className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>
                  {de
                    ? '1-Schritt-Sofort-Checkout (keine getrennte Registrierung):'
                    : '1-Step Instant Checkout (No Separate Signup Required):'}
                </strong>{' '}
                {de
                  ? 'Firmenname eintragen und Tarif wählen — OpenPO legt den Arbeitsbereich an, sichert deine API-Keys als Backup-Download und öffnet direkt Stripe Checkout.'
                  : 'Enter your company name below and click any plan — OpenPO creates your workspace, downloads your API keys backup, and opens Stripe Checkout immediately.'}
              </div>
              <a href="/dashboard" className="shrink-0 font-semibold text-emerald-900 underline">
                {de ? 'Oder kostenlos (0 €) starten →' : 'Or start Free (€0) →'}
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={quickCompany}
                onChange={(e) => setQuickCompany(e.target.value)}
                placeholder={de ? 'Firmenname (z. B. Musterbau GmbH)' : 'Your company name (e.g. Acme GmbH)'}
                className="min-w-[260px] flex-1 rounded-md border border-emerald-400 bg-white px-3 py-2 text-xs text-neutral-900"
              />
              <span className="font-mono text-[11px] text-emerald-900">
                {de ? 'Unten Growth oder Scale wählen.' : 'Choose Growth or Scale below.'}
              </span>
            </div>
          </section>
        )}

        {usage && (
          <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs uppercase text-neutral-500">
                  {de ? 'Aktueller Tarif' : 'Current Plan'}
                </span>
                <p className="text-lg font-semibold uppercase">
                  {usage.planTier}{' '}
                  {usage.subscriptionStatus === 'past_due' && (
                    <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
                      {de ? 'ZAHLUNG ÜBERFÄLLIG' : 'PAYMENT PAST DUE'}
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
                  {de ? 'Stripe-Kundenportal öffnen' : 'Open Stripe billing portal'}
                </button>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between font-mono text-xs">
                <span>{de ? 'Bestellungen im Monat' : 'Monthly Purchase Orders'}</span>
                <span>
                  {usage.posUsedThisMonth} / {usage.maxPosPerMonth ?? (de ? 'Unbegrenzt' : 'Unlimited')}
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

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="inline-flex rounded border bg-white p-0.5">
            {(['eur', 'usd'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`rounded px-3 py-1 font-medium uppercase ${
                  currency === c ? 'bg-neutral-900 text-white' : 'text-neutral-600'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded border bg-white p-0.5">
            {(['month', 'year'] as const).map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => setInterval(i)}
                className={`rounded px-3 py-1 font-medium ${
                  interval === i ? 'bg-neutral-900 text-white' : 'text-neutral-600'
                }`}
              >
                {i === 'month'
                  ? de
                    ? 'Monatlich'
                    : 'Monthly'
                  : de
                    ? 'Jährlich (2 Mon. gratis)'
                    : 'Annual (2 mo free)'}
              </button>
            ))}
          </div>
        </div>

        {/* 4-tier aligned grid: Community (0 €), Growth, Scale, Enterprise */}
        <section className="grid gap-5 md:grid-cols-2">
          <article className="flex flex-col justify-between space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-6">
            <div className="space-y-3">
              <div className="font-mono text-[11px] font-bold uppercase text-emerald-800">
                {de ? 'Community · Für 99 % dauerhaft gratis' : 'Community · Free for 99%'}
              </div>
              <h2 className="text-lg font-bold text-neutral-950">Free / Community</h2>
              <p className="text-2xl font-bold text-neutral-950">
                {fmtCurrency(0)}
                <span className="text-sm font-normal text-neutral-600">
                  {' '}
                  / {de ? 'dauerhaft' : 'forever'}
                </span>
              </p>
              <ul className="space-y-1.5 text-xs text-neutral-700">
                <li>
                  ✓{' '}
                  {de
                    ? 'Einzel- & Stapelprüfung (bis 15 Belege) ohne Login & ohne Speicherung'
                    : 'Single & batch inspection (up to 15 files) with zero login or storage'}
                </li>
                <li>
                  ✓{' '}
                  {de
                    ? 'Ed25519-Prüfnachweis (.json) & druckbarer PDF-Prüfbericht mit QR-Code'
                    : 'Ed25519 signed receipt (.json) & printable QR PDF verification report'}
                </li>
                <li>
                  ✓{' '}
                  {de
                    ? 'ZUGFeRD-Hybrid-PDF- & XRechnung-3.0-Generator inkl. Skonto (BR-DE-18)'
                    : 'ZUGFeRD Hybrid PDF & XRechnung 3.0 generator incl. BR-DE-18 Skonto'}
                </li>
                <li>
                  ✓{' '}
                  {de
                    ? 'Schlüsselfreier Public MCP (6 Tools inkl. PDF-Bericht & 3-Wege-Match) & CLI (AGPLv3)'
                    : 'Keyless Public MCP (6 tools incl. PDF report & 3-way match) & local CLI (AGPLv3)'}
                </li>
              </ul>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <a
                href={de ? '/verify?lang=de' : '/verify'}
                className="rounded-md bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
              >
                {de ? 'Jetzt kostenlos prüfen →' : 'Verify for free →'}
              </a>
              <a
                href="/SKILL.md"
                className="rounded-md border border-emerald-700 bg-white px-3.5 py-2 font-mono text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
              >
                /SKILL.md
              </a>
            </div>
          </article>

          {(['growth', 'scale'] as const).map((tier) => {
            const growth = tier === 'growth';
            const title = growth ? 'Growth' : 'Scale';
            const monthly = currency === 'eur' ? (growth ? 139 : 369) : growth ? 149 : 399;
            const amount = fmtCurrency(interval === 'year' ? monthly * 10 : monthly);
            const periodLabel =
              interval === 'month' ? (de ? 'Monat' : 'month') : de ? 'Jahr' : 'year';
            return (
              <article
                key={tier}
                className={`flex flex-col justify-between space-y-4 rounded-xl border bg-white p-6 shadow-sm ${
                  highlightedPlan === tier || !growth ? 'border-emerald-700' : 'border-neutral-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="font-mono text-[11px] font-bold uppercase text-neutral-600">
                    {growth
                      ? de
                        ? 'KMU & Kanzleien'
                        : 'SMBs & Accounting Firms'
                      : de
                        ? 'ERPs, Plattformen & AI-Agenten'
                        : 'ERPs, Platforms & AI Agents'}
                  </div>
                  <h2 className="text-lg font-bold text-neutral-950">{title}</h2>
                  <p className="text-2xl font-bold text-neutral-950">
                    {amount}
                    <span className="text-sm font-normal text-neutral-600">
                      {' '}
                      / {periodLabel} {de ? 'zzgl. USt.' : 'ex. VAT'}
                    </span>
                  </p>
                  <ul className="space-y-1.5 text-xs text-neutral-700">
                    {growth ? (
                      <>
                        <li>
                          ✓{' '}
                          {de
                            ? '150 Bestellungen/Monat & 10 aktive Kostenstellen-Budgets'
                            : '150 purchase orders/month & 10 active department budgets'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? 'DATEV EXTF v700 Buchungsstapel (SKR03/SKR04, Windows-1252)'
                            : 'DATEV EXTF v700 accounting export (SKR03/SKR04, Windows-1252)'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? '6-Gate EN-16931 3-Wege-Abgleich & verschlüsselter IBAN-Tresor'
                            : '6-gate EN 16931 3-way matching & encrypted supplier IBAN vault'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? 'Self-Service-Kündigung & Rechnungen im Stripe-Kundenportal'
                            : 'Self-serve cancellation & VAT invoices via Stripe portal'}
                        </li>
                      </>
                    ) : (
                      <>
                        <li>
                          ✓{' '}
                          {de
                            ? 'Unbegrenzte Bestellungen, Budgets & hohe API-/Prüfkontingente'
                            : 'Unlimited purchase orders, budgets & high API inspection quotas'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? 'White-Label (entfernt OpenPO-/OpenBeleg-Branding auf Portal & Belegen)'
                            : 'White-label (removes OpenPO/OpenBeleg branding on portal & documents)'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? '4-Augen-IBAN-Rotation, Backup-Admin-Keys & Audit-Journal'
                            : '4-eyes IBAN rotation, backup admin keys & append-only audit journal'}
                        </li>
                        <li>
                          ✓{' '}
                          {de
                            ? 'Voller 16-Tool-Workspace-MCP (/v1/mcp) & Ed25519 Spend Leases'
                            : 'Full 16-tool workspace MCP (/v1/mcp) & Ed25519 spend leases'}
                        </li>
                      </>
                    )}
                  </ul>
                </div>
                {checkoutEnabled && !usage?.hasActiveSubscription ? (
                  <button
                    disabled={busy}
                    onClick={() => startCheckout(tier)}
                    className="rounded-md bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
                  >
                    {de ? `Weiter zu ${title} Checkout` : `Continue to ${title} checkout`}
                  </button>
                ) : (
                  <div className="font-mono text-[11px] text-neutral-500">
                    {de
                      ? 'Checkout pausiert bis zur finalen AGB-/AVV-Freigabe'
                      : 'Checkout paused pending final Terms & DPA sign-off'}
                  </div>
                )}
              </article>
            );
          })}

          <article className="flex flex-col justify-between space-y-4 rounded-xl border border-neutral-300 bg-white p-6 shadow-sm">
            <div className="space-y-3">
              <div className="font-mono text-[11px] font-bold uppercase text-neutral-600">
                {de ? 'Konzerne & Dedizierter Betrieb' : 'Enterprise & Dedicated Ops'}
              </div>
              <h2 className="text-lg font-bold text-neutral-950">Enterprise</h2>
              <p className="text-2xl font-bold text-neutral-950">
                {fmtCurrency(interval === 'year' ? enterpriseMonthly * 10 : enterpriseMonthly)}
                <span className="text-sm font-normal text-neutral-600">
                  {' '}
                  / {interval === 'month' ? (de ? 'Monat' : 'month') : de ? 'Jahr' : 'year'}{' '}
                  {de ? 'zzgl. USt.' : 'ex. VAT'}
                </span>
              </p>
              <ul className="space-y-1.5 text-xs text-neutral-700">
                <li>
                  ✓{' '}
                  {de
                    ? 'Dedizierte Ed25519-Signierschlüssel & individuelle Einkaufsrichtlinien'
                    : 'Dedicated Ed25519 signing keys & custom procurement policies'}
                </li>
                <li>
                  ✓{' '}
                  {de
                    ? 'Kommerzielle Nicht-AGPL-Lizenzierung & ee/-Erweiterungsmodule'
                    : 'Commercial non-AGPL licensing & ee/ enterprise modules'}
                </li>
                <li>
                  ✓{' '}
                  {de
                    ? 'Individuelle Art.-28-DSGVO-AVV, SIEM- & S3/R2-WORM-Archiv-Anbindung'
                    : 'Custom GDPR Art. 28 DPA, SIEM & S3/R2 WORM archive integration'}
                </li>
              </ul>
            </div>
            <div className="text-xs text-neutral-700">
              {de ? 'Direkte Geschäftsanfrage: ' : 'Direct enterprise enquiry: '}
              <a href={`mailto:${contactEmail}`} className="font-mono font-semibold text-emerald-800 underline">
                {contactEmail}
              </a>
            </div>
          </article>
        </section>

        {/* Agent-Native Discovery Strip */}
        <section className="rounded-xl border border-neutral-200 bg-white p-4 text-xs text-neutral-700">
          <strong>{de ? 'Für KI-Agenten & Automatisierung:' : 'For AI agents & automation:'}</strong>{' '}
          {de ? 'Schlüsselfreier MCP unter ' : 'Keyless MCP at '}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px]">{publicMcpUrl}</code> ·{' '}
          <a href="/llms.txt" className="font-mono font-semibold text-emerald-800 underline">
            /llms.txt
          </a>{' '}
          ·{' '}
          <a href="/SKILL.md" className="font-mono font-semibold text-emerald-800 underline">
            /SKILL.md
          </a>{' '}
          ·{' '}
          <a href="/openapi.json" className="font-mono font-semibold text-emerald-800 underline">
            /openapi.json
          </a>
        </section>

        <p className="text-xs text-neutral-600">
          {de ? (
            <>
              Ausschließlich B2B-Angebote für Unternehmer (§ 14 BGB). Gesetzliche Steuern werden im Checkout ausgewiesen.
              Siehe{' '}
              <a href="/terms?lang=de" className="underline">
                B2B-AGB (Entwurf)
              </a>
              ,{' '}
              <a href="/privacy?lang=de" className="underline">
                Datenschutz
              </a>{' '}
              und{' '}
              <a href="/dpa?lang=de" className="underline">
                AVV nach Art. 28 DSGVO (Entwurf)
              </a>
              .
            </>
          ) : (
            <>
              Business-to-business subscriptions only (§ 14 BGB). Applicable taxes are shown at checkout. Read the{' '}
              <a href="/terms?lang=en" className="underline">
                B2B terms (draft)
              </a>
              ,{' '}
              <a href="/privacy?lang=en" className="underline">
                privacy notice
              </a>{' '}
              and{' '}
              <a href="/dpa?lang=en" className="underline">
                GDPR Art. 28 DPA (draft)
              </a>
              .
            </>
          )}
        </p>
      </main>
      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
