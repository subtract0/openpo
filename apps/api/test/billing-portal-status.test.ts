import { afterEach, describe, expect, it } from 'vitest';
import { createBillingRouter } from '../src/routes/billing';

describe('Pass 20: Public billing status & Stripe Customer Portal allowlist', () => {
  const prevEnv = {
    OPENPO_CHECKOUT_ENABLED: process.env.OPENPO_CHECKOUT_ENABLED,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_PORTAL_CONFIG_ID: process.env.STRIPE_PORTAL_CONFIG_ID,
    STRIPE_PORTAL_LOGIN_URL: process.env.STRIPE_PORTAL_LOGIN_URL,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  function makeApp() {
    return createBillingRouter({
      db: {} as any,
      appBaseUrl: 'https://openpo.dev',
      authenticateHuman: async () => null,
    });
  }

  it('exposes valid Stripe portal login URL while keeping checkout paused', async () => {
    process.env.OPENPO_CHECKOUT_ENABLED = 'false';
    process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
    process.env.STRIPE_PORTAL_CONFIG_ID = 'bpc_1TAZzNJpvh3XLeRlFyiJSREK';
    process.env.STRIPE_PORTAL_LOGIN_URL =
      'https://billing.stripe.com/p/login/14A14o2jW2ArcEE7klcs800';

    const res = await makeApp().request('http://localhost/api/v1/public/billing-status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checkoutEnabled: boolean;
      portalConfigured: boolean;
      portalLoginUrl: string | null;
    };
    expect(body).toEqual({
      checkoutEnabled: false,
      portalConfigured: true,
      portalLoginUrl: 'https://billing.stripe.com/p/login/14A14o2jW2ArcEE7klcs800',
    });
  });

  it('rejects non-Stripe portal login URLs to prevent open redirects', async () => {
    delete process.env.STRIPE_PORTAL_CONFIG_ID;
    process.env.STRIPE_PORTAL_LOGIN_URL = 'https://evil.example/p/login/abc123';

    const res = await makeApp().request('http://localhost/api/v1/public/billing-status');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      checkoutEnabled: boolean;
      portalConfigured: boolean;
      portalLoginUrl: string | null;
    };
    expect(body.portalLoginUrl).toBeNull();
    expect(body.portalConfigured).toBe(false);
  });
});
