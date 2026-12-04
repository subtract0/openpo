#!/usr/bin/env tsx
/**
 * OpenPO v2 Production Infrastructure Provisioner (Idempotent)
 * Provisions:
 *  1. Cloudflare R2 EU-Jurisdiction Bucket + 8-Year GoBD Bucket Lock + Lifecycle Rule
 *  2. Stripe Growth ($149/mo) & Scale ($399/mo) Products, USD/EUR Monthly+Annual Prices,
 *     Customer Billing Portal, and Production Webhook Endpoint
 */

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing required environment variable: ${name}`);
  return val;
}

const CF_ACCOUNT_ID = requireEnv('CLOUDFLARE_ACCOUNT_ID');
const CF_API_TOKEN = requireEnv('CLOUDFLARE_API_TOKEN');
const STRIPE_SECRET_KEY = requireEnv('STRIPE_SECRET_KEY');
const API_BASE = requireEnv('OPENPO_API_BASE_URL').replace(/\/+$/, '');
const APP_BASE = requireEnv('OPENPO_APP_BASE_URL').replace(/\/+$/, '');
const R2_BUCKET = process.env.R2_BUCKET_NAME ?? 'openpo-worm-eu';
const RETENTION_DAYS = Number(process.env.R2_LOCK_RETENTION_DAYS ?? '2922');

// ── Part A: Cloudflare R2 EU-Jurisdiction + 8-Year WORM Bucket Lock ──────────
async function cfRequest(
  method: string,
  reqPath: string,
  body?: unknown,
  allowStatuses: number[] = []
) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${reqPath}`, {
    method,
    headers: {
      authorization: `Bearer ${CF_API_TOKEN}`,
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
  console.log(`\n[1/4] Provisioning Cloudflare R2 EU bucket "${R2_BUCKET}"...`);
  const createRes = await cfRequest(
    'POST',
    `/accounts/${CF_ACCOUNT_ID}/r2/buckets`,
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
  await cfRequest('PUT', `/accounts/${CF_ACCOUNT_ID}/r2/buckets/${R2_BUCKET}/lock`, {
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
  await cfRequest('PUT', `/accounts/${CF_ACCOUNT_ID}/r2/buckets/${R2_BUCKET}/lifecycle`, {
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
    euS3Endpoint: `https://${CF_ACCOUNT_ID}.eu.r2.cloudflarestorage.com`,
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
      authorization: `Bearer ${STRIPE_SECRET_KEY}`,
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

async function ensureStripeProduct(params: {
  id: string;
  name: string;
  description: string;
  metadata: Record<string, string>;
}): Promise<string> {
  try {
    const existing = await stripeRequest('GET', `/products/${params.id}`);
    console.log(`  -> Product "${params.name}" exists (${existing.id}).`);
    return existing.id;
  } catch {
    const created = await stripeRequest('POST', '/products', {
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

async function ensureStripePrice(params: {
  lookupKey: string;
  productId: string;
  currency: 'usd' | 'eur';
  unitAmount: number;
  interval: 'month' | 'year';
  tier: 'growth' | 'scale';
}): Promise<string> {
  const list = await stripeRequest('GET', '/prices', {
    lookup_keys: [params.lookupKey],
    active: 'true',
  });
  if (list.data?.length > 0) {
    console.log(`  -> Price ${params.lookupKey} exists (${list.data[0].id}).`);
    return list.data[0].id;
  }
  const created = await stripeRequest('POST', '/prices', {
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
  console.log('\n[2/4] Provisioning Stripe Growth & Scale Products and Prices...');
  const growthProdId = await ensureStripeProduct({
    id: 'prod_openpo_growth_v2',
    name: 'OpenPO Growth',
    description:
      'Unlimited human & agent seats, 150 POs/month, 10 cost-center budgets, custom supplier portal domain, EN 16931 3-way match, DATEV & SEPA pain.001.',
    metadata: { plan_tier: 'growth', max_pos_per_month: '150', max_budgets: '10' },
  });
  const scaleProdId = await ensureStripeProduct({
    id: 'prod_openpo_scale_v2',
    name: 'OpenPO Scale',
    description:
      'Unlimited seats, unlimited POs & budgets, multi-stage approvals, RFQ comparison, 60-day renewal watchdog, and high-throughput MCP leases.',
    metadata: { plan_tier: 'scale', max_pos_per_month: 'unlimited', max_budgets: 'unlimited' },
  });

  const prices = {
    growthMonthlyUsd: await ensureStripePrice({
      lookupKey: 'openpo_growth_monthly_usd',
      productId: growthProdId,
      currency: 'usd',
      unitAmount: 14900,
      interval: 'month',
      tier: 'growth',
    }),
    growthAnnualUsd: await ensureStripePrice({
      lookupKey: 'openpo_growth_annual_usd',
      productId: growthProdId,
      currency: 'usd',
      unitAmount: 149000,
      interval: 'year',
      tier: 'growth',
    }),
    growthMonthlyEur: await ensureStripePrice({
      lookupKey: 'openpo_growth_monthly_eur',
      productId: growthProdId,
      currency: 'eur',
      unitAmount: 13900,
      interval: 'month',
      tier: 'growth',
    }),
    growthAnnualEur: await ensureStripePrice({
      lookupKey: 'openpo_growth_annual_eur',
      productId: growthProdId,
      currency: 'eur',
      unitAmount: 139000,
      interval: 'year',
      tier: 'growth',
    }),
    scaleMonthlyUsd: await ensureStripePrice({
      lookupKey: 'openpo_scale_monthly_usd',
      productId: scaleProdId,
      currency: 'usd',
      unitAmount: 39900,
      interval: 'month',
      tier: 'scale',
    }),
    scaleAnnualUsd: await ensureStripePrice({
      lookupKey: 'openpo_scale_annual_usd',
      productId: scaleProdId,
      currency: 'usd',
      unitAmount: 399000,
      interval: 'year',
      tier: 'scale',
    }),
    scaleMonthlyEur: await ensureStripePrice({
      lookupKey: 'openpo_scale_monthly_eur',
      productId: scaleProdId,
      currency: 'eur',
      unitAmount: 36900,
      interval: 'month',
      tier: 'scale',
    }),
    scaleAnnualEur: await ensureStripePrice({
      lookupKey: 'openpo_scale_annual_eur',
      productId: scaleProdId,
      currency: 'eur',
      unitAmount: 369000,
      interval: 'year',
      tier: 'scale',
    }),
  };

  console.log('\n[3/4] Configuring Stripe Customer Billing Portal...');
  const portalCfg = await stripeRequest('POST', '/billing_portal/configurations', {
    business_profile: {
      headline: 'Manage your OpenPO workspace subscription & VAT invoices',
    },
    default_return_url: `${APP_BASE}/dashboard`,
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
  const existingHooks = await stripeRequest('GET', '/webhook_endpoints', { limit: 100 });
  const foundHook = existingHooks.data?.find(
    (h: any) => h.url === webhookUrl && h.status === 'enabled'
  );
  let webhookSecret = '<EXISTING_WEBHOOK_SECRET_IN_STRIPE_DASHBOARD>';
  if (foundHook) {
    console.log(`  -> Webhook already registered (${foundHook.id}) -> ${webhookUrl}`);
  } else {
    const createdHook = await stripeRequest('POST', '/webhook_endpoints', {
      url: webhookUrl,
      enabled_events: [
        'checkout.session.completed',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'invoice.payment_failed',
      ],
      description: 'OpenPO v2 Workspace Entitlement Sync (Fly.io fra)',
    });
    webhookSecret = createdHook.secret;
    console.log(`  -> Created Webhook (${createdHook.id}) -> ${webhookUrl}`);
  }

  return { prices, portalConfigId: portalCfg.id, webhookSecret };
}

async function main() {
  const r2 = await provisionCloudflareR2EuWorm();
  const stripe = await provisionStripeBilling();

  console.log('\n====================================================================');
  console.log('OpenPO v2 Production Provisioning Complete — Paste into Fly.io CLI:');
  console.log('====================================================================\n');
  console.log('fly secrets set --app openpo-api-eu \\');
  console.log(`  WORM_S3_ENDPOINT="${r2.euS3Endpoint}" \\`);
  console.log(`  STRIPE_WEBHOOK_SECRET="${stripe.webhookSecret}" \\`);
  console.log(`  STRIPE_PRICE_GROWTH="${stripe.prices.growthMonthlyUsd}" \\`);
  console.log(`  STRIPE_PRICE_GROWTH_ANNUAL="${stripe.prices.growthAnnualUsd}" \\`);
  console.log(`  STRIPE_PRICE_GROWTH_EUR="${stripe.prices.growthMonthlyEur}" \\`);
  console.log(`  STRIPE_PRICE_GROWTH_ANNUAL_EUR="${stripe.prices.growthAnnualEur}" \\`);
  console.log(`  STRIPE_PRICE_SCALE="${stripe.prices.scaleMonthlyUsd}" \\`);
  console.log(`  STRIPE_PRICE_SCALE_ANNUAL="${stripe.prices.scaleAnnualUsd}" \\`);
  console.log(`  STRIPE_PRICE_SCALE_EUR="${stripe.prices.scaleMonthlyEur}" \\`);
  console.log(`  STRIPE_PRICE_SCALE_ANNUAL_EUR="${stripe.prices.scaleAnnualEur}" \\`);
  console.log(`  STRIPE_PORTAL_CONFIG_ID="${stripe.portalConfigId}"\n`);
}

main().catch((err) => {
  console.error('\n[PROVISION FAILED]', err);
  process.exit(1);
});
