#!/usr/bin/env tsx
/**
 * OpenPO v2 Production Infrastructure Provisioner (Idempotent — Pass 15)
 * Provisions:
 *  1. Cloudflare R2 EU-Jurisdiction Bucket + 8-Year GoBD Bucket Lock + Lifecycle Rule
 *     (skipped cleanly when --stripe-only is passed)
 *  2. Stripe Growth (€139/$149), Scale (€369/$399) & Enterprise Commercial + 4h EU SLA (€2,490/$2,690)
 *     Products, all 12 Monthly+Annual USD/EUR Prices, Customer Billing Portal, and Production Webhook
 *     (skipped cleanly when --r2-only is passed)
 *  3. Outputs ready-to-paste lines for BOTH Hetzner EU VPS `.env` and `fly secrets set`.
 */

import { STRIPE_PRODUCT_CATALOG } from '@openpo/einvoice';

const cliFlags = new Set(process.argv.slice(2));
const skipR2 = cliFlags.has('--stripe-only') || cliFlags.has('--apply-descriptions-only');
const skipStripe = cliFlags.has('--r2-only');
const applyDescriptionsOnly = cliFlags.has('--apply-descriptions-only');

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

const API_BASE = (process.env.OPENPO_API_BASE_URL ?? 'https://api.openpo.dev').replace(/\/+$/, '');
const APP_BASE = (process.env.OPENPO_APP_BASE_URL ?? 'https://openpo.dev').replace(/\/+$/, '');
const R2_BUCKET = process.env.R2_BUCKET_NAME ?? 'openpo-worm-eu';
const RETENTION_DAYS = Number(process.env.R2_LOCK_RETENTION_DAYS ?? '2922');

// ── Part A: Cloudflare R2 EU-Jurisdiction + 8-Year WORM Bucket Lock ──────────
async function cfRequest(
  cfToken: string,
  method: string,
  reqPath: string,
  body?: unknown,
  allowStatuses: number[] = []
) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${reqPath}`, {
    method,
    headers: {
      authorization: `Bearer ${cfToken}`,
      'content-type': 'application/json',
      // Mandatory on all bucket creation, lock, and lifecycle calls for EU-jurisdiction buckets
      'cf-r2-jurisdiction': 'eu',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : {};
  if (!res.ok && !allowStatuses.includes(res.status)) {
    throw new Error(`Cloudflare API ${method} ${reqPath} failed (${res.status}): ${text}`);
  }
  return { status: res.status, data: parsed };
}

async function provisionCloudflareR2EuWorm() {
  const cfAccountId = requireEnv('CLOUDFLARE_ACCOUNT_ID');
  const cfApiToken = requireEnv('CLOUDFLARE_API_TOKEN');

  console.log(`\n[1/4] Provisioning Cloudflare R2 EU bucket "${R2_BUCKET}"...`);
  const createRes = await cfRequest(
    cfApiToken,
    'POST',
    `/accounts/${cfAccountId}/r2/buckets`,
    { name: R2_BUCKET, storageClass: 'Standard' },
    [409]
  );
  console.log(
    createRes.status === 409
      ? '  -> Bucket already exists (EU jurisdiction).'
      : '  -> Created EU-jurisdiction bucket.'
  );

  // 8-year GoBD WORM Bucket Lock Rule on `invoices/` prefix (2922 * 86400 = 252,460,800s)
  const maxAgeSeconds = RETENTION_DAYS * 86_400;
  await cfRequest(cfApiToken, 'PUT', `/accounts/${cfAccountId}/r2/buckets/${R2_BUCKET}/lock`, {
    rules: [
      {
        id: 'gobd-invoices-8y',
        enabled: true,
        prefix: 'invoices/',
        condition: { type: 'Age', maxAgeSeconds },
      },
    ],
  });
  console.log(
    `  -> Bucket Lock active: prefix="invoices/" locked for ${RETENTION_DAYS} days (${maxAgeSeconds}s).`
  );

  // Abort incomplete multipart uploads after 7 days
  await cfRequest(cfApiToken, 'PUT', `/accounts/${cfAccountId}/r2/buckets/${R2_BUCKET}/lifecycle`, {
    rules: [
      {
        id: 'abort-incomplete-multipart-7d',
        enabled: true,
        conditions: { prefix: '' },
        abortMultipartUploadsTransition: {
          condition: { type: 'Age', maxAge: 7 * 86_400 },
        },
      },
    ],
  });
  console.log('  -> Lifecycle rule active: incomplete multipart uploads aborted after 7 days.');

  return {
    euS3Endpoint: `https://${cfAccountId}.eu.r2.cloudflarestorage.com`,
    bucket: R2_BUCKET,
  };
}

// ── Part B: Stripe Products, Prices, Billing Portal & Webhook ────────────────
function toFormBody(obj: Record<string, unknown>, prefix = ''): URLSearchParams {
  const params = new URLSearchParams();
  const append = (key: string, val: unknown) => {
    if (val === undefined || val === null) return;
    if (Array.isArray(val)) {
      val.forEach((item, idx) => append(`${key}[${idx}]`, item));
    } else if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        append(`${key}[${k}]`, v);
      }
    } else {
      params.append(key, String(val));
    }
  };
  for (const [k, v] of Object.entries(obj)) {
    append(prefix ? `${prefix}[${k}]` : k, v);
  }
  return params;
}

async function stripeRequest<T = any>(
  stripeKey: string,
  method: 'GET' | 'POST',
  reqPath: string,
  body?: Record<string, unknown>
): Promise<T> {
  const url =
    method === 'GET' && body
      ? `https://api.stripe.com/v1${reqPath}?${toFormBody(body).toString()}`
      : `https://api.stripe.com/v1${reqPath}`;
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${stripeKey}`,
      'stripe-version': '2025-02-24.acacia',
      ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    ...(method === 'POST' && body ? { body: toFormBody(body).toString() } : {}),
  });
  const data = (await res.json()) as { error?: unknown };
  if (!res.ok) {
    throw new Error(
      `Stripe API ${method} ${reqPath} failed (${res.status}): ${JSON.stringify(data.error ?? data)}`
    );
  }
  return data as T;
}

async function ensureStripeProduct(
  stripeKey: string,
  params: {
    id: string;
    name: string;
    description: string;
    metadata: Record<string, string>;
  },
  updateExisting = false
): Promise<string> {
  try {
    const existing = await stripeRequest(stripeKey, 'GET', `/products/${params.id}`);
    if (updateExisting) {
      await stripeRequest(stripeKey, 'POST', `/products/${params.id}`, {
        name: params.name,
        description: params.description,
        metadata: params.metadata,
      });
      console.log(`  -> Updated Product "${params.name}" (${existing.id}).`);
    } else {
      console.log(`  -> Product "${params.name}" exists (${existing.id}).`);
    }
    return existing.id;
  } catch {
    const created = await stripeRequest(stripeKey, 'POST', '/products', {
      id: params.id,
      name: params.name,
      description: params.description,
      tax_code: 'txcd_10103001', // SaaS - Business Use (for EU Reverse Charge & VAT)
      metadata: params.metadata,
    });
    console.log(`  -> Created Product "${params.name}" (${created.id}).`);
    return created.id;
  }
}

async function ensureStripePrice(
  stripeKey: string,
  params: {
    lookupKey: string;
    productId: string;
    currency: 'usd' | 'eur';
    unitAmount: number;
    interval: 'month' | 'year';
    tier: 'growth' | 'scale' | 'enterprise';
  }
): Promise<string> {
  const list = await stripeRequest(stripeKey, 'GET', '/prices', {
    lookup_keys: [params.lookupKey],
    active: 'true',
  });
  if (list.data?.length > 0) {
    console.log(`  -> Price ${params.lookupKey} exists (${list.data[0].id}).`);
    return list.data[0].id;
  }
  const created = await stripeRequest(stripeKey, 'POST', '/prices', {
    product: params.productId,
    lookup_key: params.lookupKey,
    currency: params.currency,
    unit_amount: params.unitAmount,
    tax_behavior: 'exclusive',
    recurring: { interval: params.interval },
    metadata: { plan_tier: params.tier },
  });
  console.log(`  -> Created Price ${params.lookupKey} (${created.id}).`);
  return created.id;
}

async function provisionStripeBilling() {
  const stripeKey = requireEnv('STRIPE_SECRET_KEY');

  const requiredWebhookEvents = [
    'checkout.session.completed',
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'invoice.payment_failed',
  ];

  console.log(
    applyDescriptionsOnly
      ? '\n[Wave A4] Updating Stripe product descriptions & webhook events only (zero price changes)...'
      : '\n[2/4] Provisioning Stripe Growth, Scale & Enterprise Products and 12 Prices...'
  );
  const growthProdId = await ensureStripeProduct(
    stripeKey,
    { ...STRIPE_PRODUCT_CATALOG.growth, metadata: { ...STRIPE_PRODUCT_CATALOG.growth.metadata } },
    applyDescriptionsOnly
  );
  const scaleProdId = await ensureStripeProduct(
    stripeKey,
    { ...STRIPE_PRODUCT_CATALOG.scale, metadata: { ...STRIPE_PRODUCT_CATALOG.scale.metadata } },
    applyDescriptionsOnly
  );
  const enterpriseProdId = await ensureStripeProduct(
    stripeKey,
    {
      ...STRIPE_PRODUCT_CATALOG.enterprise,
      metadata: { ...STRIPE_PRODUCT_CATALOG.enterprise.metadata },
    },
    applyDescriptionsOnly
  );

  if (applyDescriptionsOnly) {
    const webhookUrl = `${API_BASE}/webhooks/stripe`;
    const existingHooks = await stripeRequest(stripeKey, 'GET', '/webhook_endpoints', { limit: 100 });
    const foundHook = existingHooks.data?.find(
      (h: any) => h.url === webhookUrl && h.status === 'enabled'
    );
    if (foundHook) {
      await stripeRequest(stripeKey, 'POST', `/webhook_endpoints/${foundHook.id}`, {
        enabled_events: requiredWebhookEvents,
      });
      console.log(`  -> Synced webhook events on ${foundHook.id} (${requiredWebhookEvents.length} events).`);
    }
    return null;
  }

  const prices = {
    growthMonthlyUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_growth_monthly_usd',
      productId: growthProdId,
      currency: 'usd',
      unitAmount: 14900,
      interval: 'month',
      tier: 'growth',
    }),
    growthAnnualUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_growth_annual_usd',
      productId: growthProdId,
      currency: 'usd',
      unitAmount: 149000,
      interval: 'year',
      tier: 'growth',
    }),
    growthMonthlyEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_growth_monthly_eur',
      productId: growthProdId,
      currency: 'eur',
      unitAmount: 13900,
      interval: 'month',
      tier: 'growth',
    }),
    growthAnnualEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_growth_annual_eur',
      productId: growthProdId,
      currency: 'eur',
      unitAmount: 139000,
      interval: 'year',
      tier: 'growth',
    }),
    scaleMonthlyUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_scale_monthly_usd',
      productId: scaleProdId,
      currency: 'usd',
      unitAmount: 39900,
      interval: 'month',
      tier: 'scale',
    }),
    scaleAnnualUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_scale_annual_usd',
      productId: scaleProdId,
      currency: 'usd',
      unitAmount: 399000,
      interval: 'year',
      tier: 'scale',
    }),
    scaleMonthlyEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_scale_monthly_eur',
      productId: scaleProdId,
      currency: 'eur',
      unitAmount: 36900,
      interval: 'month',
      tier: 'scale',
    }),
    scaleAnnualEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_scale_annual_eur',
      productId: scaleProdId,
      currency: 'eur',
      unitAmount: 369000,
      interval: 'year',
      tier: 'scale',
    }),
    enterpriseMonthlyUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_enterprise_monthly_usd',
      productId: enterpriseProdId,
      currency: 'usd',
      unitAmount: 269000,
      interval: 'month',
      tier: 'enterprise',
    }),
    enterpriseAnnualUsd: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_enterprise_annual_usd',
      productId: enterpriseProdId,
      currency: 'usd',
      unitAmount: 2690000,
      interval: 'year',
      tier: 'enterprise',
    }),
    enterpriseMonthlyEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_enterprise_monthly_eur',
      productId: enterpriseProdId,
      currency: 'eur',
      unitAmount: 249000,
      interval: 'month',
      tier: 'enterprise',
    }),
    enterpriseAnnualEur: await ensureStripePrice(stripeKey, {
      lookupKey: 'openpo_enterprise_annual_eur',
      productId: enterpriseProdId,
      currency: 'eur',
      unitAmount: 2490000,
      interval: 'year',
      tier: 'enterprise',
    }),
  };

  console.log('\n[3/4] Configuring Stripe Self-Serve Customer Billing Portal...');
  const portalCfg = await stripeRequest(stripeKey, 'POST', '/billing_portal/configurations', {
    business_profile: {
      headline: 'Manage your OpenPO workspace subscription & EU VAT invoices',
    },
    default_return_url: `${APP_BASE}/billing`,
    features: {
      customer_update: { enabled: true, allowed_updates: ['email', 'address', 'tax_id'] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end' },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: 'create_prorations',
        products: [
          {
            product: growthProdId,
            prices: [
              prices.growthMonthlyUsd,
              prices.growthAnnualUsd,
              prices.growthMonthlyEur,
              prices.growthAnnualEur,
            ],
          },
          {
            product: scaleProdId,
            prices: [
              prices.scaleMonthlyUsd,
              prices.scaleAnnualUsd,
              prices.scaleMonthlyEur,
              prices.scaleAnnualEur,
            ],
          },
        ],
      },
    },
  });
  console.log(`  -> Billing Portal Config ready (${portalCfg.id}).`);

  console.log('\n[4/4] Ensuring Stripe Production Webhook Endpoint...');
  const webhookUrl = `${API_BASE}/webhooks/stripe`;
  const existingHooks = await stripeRequest(stripeKey, 'GET', '/webhook_endpoints', { limit: 100 });
  const foundHook = existingHooks.data?.find(
    (h: any) => h.url === webhookUrl && h.status === 'enabled'
  );
  let webhookSecret = '<EXISTING_WEBHOOK_SECRET_IN_STRIPE_DASHBOARD>';
  if (foundHook) {
    await stripeRequest(stripeKey, 'POST', `/webhook_endpoints/${foundHook.id}`, {
      enabled_events: requiredWebhookEvents,
    });
    console.log(`  -> Webhook already registered (${foundHook.id}) -> synced ${requiredWebhookEvents.length} events.`);
  } else {
    const createdHook = await stripeRequest(stripeKey, 'POST', '/webhook_endpoints', {
      url: webhookUrl,
      enabled_events: requiredWebhookEvents,
      description: 'OpenPO v2 Workspace Entitlement Sync (openpo.dev)',
    });
    webhookSecret = createdHook.secret;
    console.log(`  -> Created Webhook (${createdHook.id}) -> ${webhookUrl}`);
  }

  return { prices, portalConfigId: portalCfg.id, webhookSecret };
}

async function main() {
  const r2 = skipR2 ? null : await provisionCloudflareR2EuWorm();
  const stripe = skipStripe ? null : await provisionStripeBilling();

  const envLines: string[] = [];
  if (r2) {
    envLines.push(`WORM_PROVIDER=r2_bucket_lock`);
    envLines.push(`WORM_S3_ENDPOINT=${r2.euS3Endpoint}`);
    envLines.push(`WORM_S3_REGION=auto`);
    envLines.push(`WORM_S3_BUCKET=${r2.bucket}`);
  }
  if (stripe) {
    envLines.push(`STRIPE_WEBHOOK_SECRET=${stripe.webhookSecret}`);
    envLines.push(`STRIPE_PRICE_GROWTH=${stripe.prices.growthMonthlyUsd}`);
    envLines.push(`STRIPE_PRICE_GROWTH_ANNUAL=${stripe.prices.growthAnnualUsd}`);
    envLines.push(`STRIPE_PRICE_GROWTH_EUR=${stripe.prices.growthMonthlyEur}`);
    envLines.push(`STRIPE_PRICE_GROWTH_ANNUAL_EUR=${stripe.prices.growthAnnualEur}`);
    envLines.push(`STRIPE_PRICE_SCALE=${stripe.prices.scaleMonthlyUsd}`);
    envLines.push(`STRIPE_PRICE_SCALE_ANNUAL=${stripe.prices.scaleAnnualUsd}`);
    envLines.push(`STRIPE_PRICE_SCALE_EUR=${stripe.prices.scaleMonthlyEur}`);
    envLines.push(`STRIPE_PRICE_SCALE_ANNUAL_EUR=${stripe.prices.scaleAnnualEur}`);
    envLines.push(`STRIPE_PRICE_ENTERPRISE=${stripe.prices.enterpriseMonthlyUsd}`);
    envLines.push(`STRIPE_PRICE_ENTERPRISE_ANNUAL=${stripe.prices.enterpriseAnnualUsd}`);
    envLines.push(`STRIPE_PRICE_ENTERPRISE_EUR=${stripe.prices.enterpriseMonthlyEur}`);
    envLines.push(`STRIPE_PRICE_ENTERPRISE_ANNUAL_EUR=${stripe.prices.enterpriseAnnualEur}`);
    envLines.push(`STRIPE_PORTAL_CONFIG_ID=${stripe.portalConfigId}`);
  }

  console.log('\n====================================================================');
  console.log('1) Paste into Hetzner EU VPS `.env` (then run docker compose up -d):');
  console.log('====================================================================\n');
  console.log(envLines.join('\n'));

  console.log('\n====================================================================');
  console.log('2) Or set on Fly.io (`openpo-api-eu`):');
  console.log('====================================================================\n');
  console.log(
    `fly secrets set --app openpo-api-eu \\\n  ${envLines.map((l) => l.replace(/=(.*)$/, '="$1"')).join(' \\\n  ')}\n`
  );
}

main().catch((err) => {
  console.error('\n[PROVISION FAILED]', err);
  process.exit(1);
});
