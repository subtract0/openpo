'use client';

import {
  DPA_VERSION,
  FAIR_USE,
  LEGAL_EFFECTIVE,
  PLAN_MATRIX_ALL_TIERS,
  PLAN_MATRIX_DIFF_ROWS,
  PLAN_MATRIX_TIERS,
  TERMS_VERSION,
} from '@openpo/einvoice';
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
  termsVersion?: string;
  dpaVersion?: string;
  hasCurrentConsent?: boolean;
  consentAcceptedAt?: string | null;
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
  const [consentChecked, setConsentChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<'success' | 'cancelled' | null>(null);

  // Structured Enterprise commercial licence inquiry state (replaces bare mailto)
  const [showEnterpriseForm, setShowEnterpriseForm] = useState(false);
  const [entCompany, setEntCompany] = useState('');
  const [entVatId, setEntVatId] = useState('');
  const [entEmail, setEntEmail] = useState('');
  const [entUseCase, setEntUseCase] = useState('');
  const [entBusy, setEntBusy] = useState(false);
  const [entResult, setEntResult] = useState<{ ok: boolean; ref?: string; error?: string } | null>(
    null
  );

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
          if (current.hasCurrentConsent) setConsentChecked(true);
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
  const publicMcpUrl = isBeleg
    ? 'https://api.openbeleg.de/v1/mcp/public'
    : 'https://api.openpo.dev/v1/mcp/public';

  async function ensureTokenOrProvision(): Promise<string> {
    if (!checkoutEnabled) {
      throw new Error(de ? 'Bezahlte Neukäufe sind aktuell pausiert.' : 'New subscriptions are paused.');
    }
    if (!consentChecked && !usage?.hasCurrentConsent) {
      throw new Error(
        de
          ? 'Bitte bestätige zuerst Unternehmereigenschaft, AGB und AVV.'
          : 'Please confirm business status, Terms and DPA first.'
      );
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
        consent: {
          b2bConfirmed: true,
          termsVersion: TERMS_VERSION,
          dpaVersion: DPA_VERSION,
        },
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
      if (!consentChecked && !usage?.hasCurrentConsent) {
        throw new Error(
          de
            ? 'Bitte bestätige zuerst Unternehmereigenschaft, AGB und AVV.'
            : 'Please confirm business status, Terms and DPA first.'
        );
      }
      const activeToken = await ensureTokenOrProvision();
      if (!usage?.hasCurrentConsent) {
        const consentRes = await fetch(`${apiBase}/api/v1/finance/billing/consent`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${activeToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            b2bConfirmed: true,
            termsVersion: TERMS_VERSION,
            dpaVersion: DPA_VERSION,
          }),
        });
        if (!consentRes.ok) {
          throw new Error(
            de
              ? 'Zustimmung zu AGB/AVV konnte nicht protokolliert werden.'
              : 'Could not record Terms/DPA acceptance.'
          );
        }
      }
      const res = await fetch(`${apiBase}/api/v1/finance/billing/checkout`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${activeToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ tier, interval, currency, locale }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === 'BILLING_CONSENT_REQUIRED') {
          throw new Error(
            de
              ? 'Bitte bestätige zuerst Unternehmereigenschaft, AGB und AVV.'
              : 'Please confirm business status, Terms and DPA first.'
          );
        }
        throw new Error(data.message ?? data.error ?? 'Checkout failed');
      }
      window.location.href = data.checkoutUrl;
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Checkout failed');
      setBusy(false);
    }
  }

  async function submitEnterpriseInquiry(e: React.FormEvent) {
    e.preventDefault();
    setEntBusy(true);
    setEntResult(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/public/enterprise-inquiries`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          companyName: entCompany.trim(),
          vatId: entVatId.trim(),
          contactEmail: entEmail.trim(),
          useCase: entUseCase.trim(),
          locale,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setEntResult({
          ok: false,
          error:
            de
              ? 'Bitte alle Pflichtfelder (Firma, gültige E-Mail, Einsatzzweck mind. 10 Zeichen) ausfüllen.'
              : 'Please fill in all required fields (company, valid email, use case min. 10 chars).',
        });
      } else {
        setEntResult({ ok: true, ref: String(json.inquiryRef) });
        setEntCompany('');
        setEntVatId('');
        setEntEmail('');
        setEntUseCase('');
      }
    } catch {
      setEntResult({
        ok: false,
        error: de ? 'Netzwerkfehler beim Senden der Anfrage.' : 'Network error sending inquiry.',
      });
    } finally {
      setEntBusy(false);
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

  const periodLabel = interval === 'month' ? (de ? 'Monat' : 'month') : de ? 'Jahr' : 'year';
  const canStartPaid = checkoutEnabled && !usage?.hasActiveSubscription && (consentChecked || Boolean(usage?.hasCurrentConsent));

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />
      <main className="mx-auto max-w-5xl space-y-8 p-6 font-sans text-neutral-900 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {de
                ? `${brandName} · Tarife, Volumen & kommerzielle Lizenz`
                : `${brandName} · Pricing, Quotas & Commercial Licence`}
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-neutral-600 sm:text-sm">
              {de
                ? 'Alle Engine-Funktionen in jedem Tarif. Die Tarife unterscheiden sich nach Bestell- und Budget-Volumen, White-Label-Lieferantenportal und kommerzieller Einbettungslizenz — komplett im Self-Service, ohne Support und ohne SLA.'
                : 'Every engine feature in every plan. Plans differ only by purchase-order and budget volume, white-label supplier portal, and commercial non-AGPL embedding licence — fully self-service, no personal support, no SLA.'}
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
                ? 'Rückkehr vom Checkout — bei sofortiger Zahlung kurz neu laden; bei SEPA-Lastschrift erfolgt die Freischaltung nach Zahlungsbestätigung.'
                : 'Returned from checkout — refresh shortly for card payments; delayed methods (e.g. SEPA) activate once payment confirms.'}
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
                Bezahlte Tarife öffnen nach der finalen Betreiberfreigabe von{' '}
                <a href="/terms?lang=de" className="font-semibold underline">
                  AGB v1.0
                </a>{' '}
                und{' '}
                <a href="/dpa?lang=de" className="font-semibold underline">
                  AVV v1.0 (Art. 28 DSGVO)
                </a>
                . Alles Kostenlose (
                <a href="/check?lang=de" className="font-semibold underline">
                  E-Rechnungsprüfung
                </a>
                ,{' '}
                <a href="/generate?lang=de" className="font-semibold underline">
                  Generator
                </a>
                ,{' '}
                <a href="/verify?lang=de" className="font-semibold underline">
                  Prüfnachweis
                </a>
                , schlüsselfreier MCP &amp;{' '}
                <a href="/dashboard?autostart=demo" className="font-semibold underline">
                  Demo-Arbeitsbereich
                </a>
                ) funktioniert schon jetzt ohne Anmeldung.
              </>
            ) : (
              <>
                Paid plans open after final operator release of{' '}
                <a href="/terms?lang=en" className="font-semibold underline">
                  Terms v1.0
                </a>{' '}
                and{' '}
                <a href="/dpa?lang=en" className="font-semibold underline">
                  DPA v1.0 (Art. 28 GDPR)
                </a>
                . Everything free (
                <a href="/check" className="font-semibold underline">
                  invoice checker
                </a>
                ,{' '}
                <a href="/generate" className="font-semibold underline">
                  generator
                </a>
                ,{' '}
                <a href="/verify" className="font-semibold underline">
                  receipt verifier
                </a>
                , keyless MCP, and{' '}
                <a href="/dashboard?autostart=demo" className="font-semibold underline">
                  demo workspace
                </a>
                ) works now with no sign-up.
              </>
            )}
          </p>
        )}

        {ready && portalLoginUrl && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-neutral-950">
                {de ? 'Self-Service-Kundenportal (Stripe)' : 'Self-Service Customer Portal (Stripe)'}
              </h2>
              <p className="text-xs text-neutral-600">
                {de
                  ? 'Bestehende Abonnenten laden dort jederzeit USt-Rechnungen herunter, ändern Zahlungsmittel oder kündigen zum Laufzeitende — komplett im Self-Service.'
                  : 'Existing subscribers download VAT invoices, update payment methods, or cancel to the end of the term anytime — fully self-service.'}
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

        {/* Mandatory B2B + AGB + AVV Consent & 1-Step Provisioning Box (Wave A1) */}
        {checkoutEnabled && !usage?.hasActiveSubscription && (
          <section className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-xs text-emerald-950">
            {!token && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>
                    {de
                      ? '1-Schritt-Checkout (kein separates Konto nötig):'
                      : '1-Step Checkout (No Separate Account Needed):'}
                  </strong>
                  <a href="/dashboard" className="shrink-0 font-semibold text-emerald-900 underline">
                    {de ? 'Oder kostenlos (0 €) starten →' : 'Or start Community (€0) →'}
                  </a>
                </div>
                <input
                  value={quickCompany}
                  onChange={(e) => setQuickCompany(e.target.value)}
                  placeholder={de ? 'Firmenname (z. B. Musterbau GmbH)' : 'Company name (e.g. Acme GmbH)'}
                  className="w-full max-w-md rounded-md border border-emerald-400 bg-white px-3 py-2 text-xs text-neutral-900"
                />
              </div>
            )}
            <label className="flex items-start gap-2.5 pt-1 leading-relaxed">
              <input
                type="checkbox"
                checked={consentChecked || Boolean(usage?.hasCurrentConsent)}
                disabled={Boolean(usage?.hasCurrentConsent)}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-emerald-600 text-emerald-800"
              />
              <span>
                {de ? (
                  <>
                    Ich handle als Unternehmer (§ 14 BGB) und akzeptiere die{' '}
                    <a href="/terms?lang=de" className="font-semibold underline">
                      AGB ({TERMS_VERSION})
                    </a>{' '}
                    und die{' '}
                    <a href="/dpa?lang=de" className="font-semibold underline">
                      Auftragsverarbeitungsvereinbarung nach Art. 28 DSGVO ({DPA_VERSION})
                    </a>
                    .
                  </>
                ) : (
                  <>
                    I act as a business (§ 14 BGB) and accept the{' '}
                    <a href="/terms?lang=en" className="font-semibold underline">
                      Terms ({TERMS_VERSION})
                    </a>{' '}
                    and the{' '}
                    <a href="/dpa?lang=en" className="font-semibold underline">
                      Art. 28 GDPR Data Processing Agreement ({DPA_VERSION})
                    </a>
                    .
                  </>
                )}
              </span>
            </label>
          </section>
        )}

        {usage && (
          <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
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
                  {usage.subscriptionStatus === 'pending_payment' && (
                    <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                      {de ? 'ZAHLUNG AUSSTEHEND' : 'PAYMENT PENDING'}
                    </span>
                  )}
                </p>
                {usage.consentAcceptedAt && (
                  <p className="mt-0.5 font-mono text-[11px] text-neutral-500">
                    {de ? 'AGB/AVV akzeptiert:' : 'Terms/DPA accepted:'} {usage.termsVersion} / {usage.dpaVersion} ·{' '}
                    {new Date(usage.consentAcceptedAt).toLocaleDateString(de ? 'de-DE' : 'en-GB')}
                  </p>
                )}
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
                  {usage.posUsedThisMonth} / {usage.maxPosPerMonth ?? (de ? 'unbegrenzt¹' : 'unlimited¹')}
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

        {/* Currency & billing interval toggles */}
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

        {/* Single-source 4-tier cards */}
        <section className="grid gap-5 md:grid-cols-2">
          {PLAN_MATRIX_TIERS.map((tier) => {
            const isFree = tier.id === 'free';
            const isEnterprise = tier.id === 'enterprise';
            const isPaidSelfServe = tier.id === 'growth' || tier.id === 'scale';
            const price =
              currency === 'eur'
                ? interval === 'year'
                  ? tier.annualEur
                  : tier.monthlyEur
                : interval === 'year'
                  ? tier.annualUsd
                  : tier.monthlyUsd;

            return (
              <article
                key={tier.id}
                id={isEnterprise ? 'enterprise' : undefined}
                className={`flex flex-col justify-between space-y-4 rounded-xl border p-6 shadow-sm ${
                  isFree
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : highlightedPlan === tier.id || tier.id === 'scale'
                      ? 'border-emerald-700 bg-white'
                      : 'border-neutral-200 bg-white'
                }`}
              >
                <div className="space-y-3">
                  <div
                    className={`font-mono text-[11px] font-bold uppercase ${
                      isFree ? 'text-emerald-800' : 'text-neutral-600'
                    }`}
                  >
                    {de ? tier.name.de : tier.name.en}
                  </div>
                  <p className="text-xs text-neutral-600">{de ? tier.tagline.de : tier.tagline.en}</p>
                  <p className="text-2xl font-bold text-neutral-950">
                    {fmtCurrency(price)}
                    {!isFree && (
                      <span className="text-sm font-normal text-neutral-600">
                        {' '}
                        / {periodLabel} {de ? 'zzgl. USt.' : 'ex. VAT'}
                      </span>
                    )}
                  </p>
                  <ul className="space-y-1.5 text-xs text-neutral-700">
                    {tier.highlights.map((h) => (
                      <li key={h.en}>✓ {de ? h.de : h.en}</li>
                    ))}
                  </ul>
                </div>

                {isFree && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <a
                      href={de ? '/verify?lang=de' : '/verify'}
                      className="rounded-md bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
                    >
                      {de ? 'Jetzt kostenlos prüfen →' : 'Verify for free →'}
                    </a>
                    <a
                      href="/dashboard"
                      className="rounded-md border border-emerald-700 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                    >
                      {de ? 'Workspace anlegen' : 'Create workspace'}
                    </a>
                  </div>
                )}

                {isPaidSelfServe &&
                  (checkoutEnabled && !usage?.hasActiveSubscription ? (
                    <button
                      disabled={busy || !canStartPaid}
                      onClick={() => startCheckout(tier.id as 'growth' | 'scale')}
                      className="rounded-md bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {de
                        ? `Weiter zu ${tier.name.de} Checkout`
                        : `Continue to ${tier.name.en} checkout`}
                    </button>
                  ) : (
                    <div className="font-mono text-[11px] text-neutral-500">
                      {usage?.hasActiveSubscription
                        ? de
                          ? 'Tarifwechsel über das Stripe-Kundenportal'
                          : 'Manage subscription in the Stripe customer portal'
                        : de
                          ? 'Checkout pausiert bis zur finalen AGB-/AVV-Freigabe'
                          : 'Checkout paused pending final Terms & DPA release'}
                    </div>
                  ))}

                {isEnterprise && (
                  <div className="space-y-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowEnterpriseForm((v) => !v)}
                      className="w-full rounded-md border border-neutral-900 bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700"
                    >
                      {showEnterpriseForm
                        ? de
                          ? 'Formular schließen'
                          : 'Close inquiry form'
                        : de
                          ? 'Lizenz anfragen'
                          : 'Request licence'}
                    </button>
                    <p className="text-[11px] text-neutral-600">
                      {de
                        ? 'Antwort mit Standardangebot und Zahlungslink. Keine individuellen Vertragsverhandlungen.'
                        : 'Reply with a standard offer and payment link. No individual contract negotiation.'}
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </section>

        {/* Structured Enterprise Licence Inquiry Form (no bare mailto) */}
        {showEnterpriseForm && (
          <section className="rounded-xl border border-neutral-300 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-neutral-950">
              {de ? 'Enterprise · Kommerzielle Lizenz anfragen' : 'Enterprise · Request Commercial Licence'}
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              {de
                ? 'Antwort mit Standardangebot (2.490 €/Monat bzw. 24.900 €/Jahr netto zzgl. USt.) und Stripe-Zahlungslink. Kein individueller Support, kein SLA, keine individuellen Vertragsverhandlungen.'
                : 'Reply with standard offer (€2,490/mo or €24,900/yr net ex. VAT) and Stripe payment link. No personal support, no SLA, no custom contract negotiation.'}
            </p>
            <form onSubmit={submitEnterpriseInquiry} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-neutral-700">{de ? 'Firma *' : 'Company *'}</span>
                <input
                  required
                  value={entCompany}
                  onChange={(e) => setEntCompany(e.target.value)}
                  placeholder="Acme Software GmbH"
                  className="w-full rounded border px-3 py-2 text-xs"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-neutral-700">{de ? 'USt-ID (optional)' : 'VAT ID (optional)'}</span>
                <input
                  value={entVatId}
                  onChange={(e) => setEntVatId(e.target.value)}
                  placeholder="DE123456789"
                  className="w-full rounded border px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium text-neutral-700">{de ? 'Geschäftliche E-Mail *' : 'Business email *'}</span>
                <input
                  required
                  type="email"
                  value={entEmail}
                  onChange={(e) => setEntEmail(e.target.value)}
                  placeholder="legal@company.example"
                  className="w-full rounded border px-3 py-2 text-xs"
                />
              </label>
              <label className="space-y-1 text-xs sm:col-span-2">
                <span className="font-medium text-neutral-700">
                  {de ? 'Einsatzzweck (Einbettung / Produkt) *' : 'Use case (product embedding / ee/ modules) *'}
                </span>
                <textarea
                  required
                  rows={3}
                  value={entUseCase}
                  onChange={(e) => setEntUseCase(e.target.value)}
                  placeholder={
                    de
                      ? 'z. B. Einbettung der EN-16931-Engine und des SIEM-Webhook-Sinks in unsere ERP-SaaS-Plattform.'
                      : 'e.g. Embedding the EN 16931 engine and SIEM webhook sink inside our proprietary ERP SaaS.'
                  }
                  className="w-full rounded border px-3 py-2 text-xs"
                />
              </label>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={entBusy}
                  className="rounded-md bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
                >
                  {entBusy ? (de ? 'Wird gespeichert…' : 'Submitting…') : de ? 'Standardangebot anfragen' : 'Request standard offer'}
                </button>
                {entResult?.ok && (
                  <span className="font-mono text-xs font-semibold text-emerald-800">
                    ✓ {de ? 'Gespeichert · Referenz:' : 'Recorded · Reference:'} {entResult.ref}
                  </span>
                )}
                {entResult && !entResult.ok && (
                  <span className="text-xs text-red-700">{entResult.error}</span>
                )}
              </div>
              <p className="sm:col-span-2 text-[11px] text-neutral-500">
                {de
                  ? 'Datenschutz: Anfragedaten werden nach spätestens 180 Tagen automatisch gelöscht (/privacy).'
                  : 'Privacy: Inquiry records are automatically deleted after 180 days (/privacy).'}
              </p>
            </form>
          </section>
        )}

        {/* Differences Table */}
        <section className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-bold text-neutral-950">
            {de ? 'Tarifunterschiede im Überblick' : 'Plan differences at a glance'}
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b text-neutral-500">
                  <th className="py-2 pr-4 font-semibold">{de ? 'Merkmal' : 'Feature'}</th>
                  <th className="px-3 py-2 font-semibold">Community</th>
                  <th className="px-3 py-2 font-semibold">Growth</th>
                  <th className="px-3 py-2 font-semibold">Scale</th>
                  <th className="px-3 py-2 font-semibold">Enterprise</th>
                </tr>
              </thead>
              <tbody>
                {PLAN_MATRIX_DIFF_ROWS.map((row) => {
                  const fmtCell = (val: (typeof row)['community']) => {
                    if (typeof val === 'boolean') return val ? '✓' : '–';
                    return de ? val.de : val.en;
                  };
                  return (
                    <tr key={row.id} className="border-b last:border-0">
                      <td className="py-2.5 pr-4 text-neutral-800">{de ? row.de : row.en}</td>
                      <td className="px-3 py-2.5 font-mono">{fmtCell(row.community)}</td>
                      <td className="px-3 py-2.5 font-mono">{fmtCell(row.growth)}</td>
                      <td className="px-3 py-2.5 font-mono">{fmtCell(row.scale)}</td>
                      <td className="px-3 py-2.5 font-mono">{fmtCell(row.enterprise)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-neutral-500">
            {de
              ? '¹ Unbegrenzt = keine feste Obergrenze; faire Nutzung nach AGB § 6 (bis 50 Anfr./s im 5-Min.-Mittel, bis 5 Mio. Anfr./Monat). Alle bezahlten Tarife beinhalten Self-Service-Rechnungen, Zahlungsmittelverwaltung und Kündigung im Stripe-Kundenportal.'
              : '¹ Unlimited = no fixed cap; fair use per Terms § 6 (up to 50 req/s 5-min average, up to 5M req/month). All paid plans include self-service VAT invoices, payment method management, and cancellation in the Stripe customer portal.'}
          </p>
        </section>

        {/* Included in EVERY plan (single block, never duplicated as paid-tier exclusive) */}
        <section id="included" className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
          <h2 className="text-sm font-bold text-neutral-950">
            {de ? 'In allen Tarifen enthalten' : 'Included in every plan'}
          </h2>
          <ul className="mt-4 grid gap-2.5 text-xs text-neutral-700 sm:grid-cols-2">
            {PLAN_MATRIX_ALL_TIERS.map((item) => (
              <li key={item.id} className="flex items-start gap-2">
                <span className="font-mono font-bold text-emerald-700">✓</span>
                <span>{de ? item.de : item.en}</span>
              </li>
            ))}
          </ul>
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
          </a>{' '}
          ·{' '}
          <a href={de ? '/benchmark?lang=de' : '/benchmark'} className="font-mono font-semibold text-emerald-800 underline">
            /benchmark
          </a>
        </section>

        <p className="text-xs text-neutral-600">
          {de ? (
            <>
              Nur für Unternehmer (§ 14 BGB). Alle Preise netto zzgl. gesetzlicher USt; Steuern werden im Checkout
              ausgewiesen. Öffentliche Endpunkte ohne Konto sind zum Schutz vor Missbrauch begrenzt (derzeit{' '}
              {FAIR_USE.publicPer5MinPerIp} Anfragen je 5 Minuten und IP). Siehe{' '}
              <a href="/terms?lang=de" className="underline">
                AGB ({LEGAL_EFFECTIVE ? 'v1.0' : 'Entwurf v1.0'})
              </a>
              ,{' '}
              <a href="/privacy?lang=de" className="underline">
                Datenschutz
              </a>{' '}
              und{' '}
              <a href="/dpa?lang=de" className="underline">
                AVV nach Art. 28 DSGVO ({LEGAL_EFFECTIVE ? 'v1.0' : 'Entwurf v1.0'})
              </a>
              .
            </>
          ) : (
            <>
              Business customers only (§ 14 BGB). All prices net, plus statutory VAT shown at checkout. Public
              endpoints without an account are rate-limited against abuse (currently {FAIR_USE.publicPer5MinPerIp}{' '}
              requests per 5 minutes per IP). Read the{' '}
              <a href="/terms?lang=en" className="underline">
                Terms ({LEGAL_EFFECTIVE ? 'v1.0' : 'Draft v1.0'})
              </a>
              ,{' '}
              <a href="/privacy?lang=en" className="underline">
                privacy notice
              </a>{' '}
              and{' '}
              <a href="/dpa?lang=en" className="underline">
                GDPR Art. 28 DPA ({LEGAL_EFFECTIVE ? 'v1.0' : 'Draft v1.0'})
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
