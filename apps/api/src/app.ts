import crypto from 'node:crypto';
import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { ZodError } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { OPENPO_VERSION, type EeFeature, type WormStorageAdapter } from '@openpo/core';
import {
  createDbBearerAuthenticator,
  createHumanAdminAuthenticator,
} from './middleware/auth';
import {
  createPortalCors,
  createPortalRateLimit,
  createPublicSupplierPortalCors,
  createRedactedRequestLogger,
} from './middleware/portal-guard';
import { createMcpRouter, type McpPrincipal } from './mcp/server';
import { createApprovalWebhookRouter } from './webhooks/approvals';
import { createStripeWebhookRouter } from './webhooks/stripe';
import { createSupplierPortalRouter } from './routes/supplier-portal';
import { createFinanceAdminRouter, type HumanAdminPrincipal } from './routes/finance-admin';
import { createBillingRouter } from './routes/billing';
import { createPublicCheckerRouter } from './routes/public-checker';
import { createPublicSignupRouter } from './routes/public-signup';

export interface OpenPoAppDeps {
  db: PostgresJsDatabase<typeof schema>;
  wormStorage: WormStorageAdapter;
  leasePrivateKeyPem: string;
  masterKeyHex: string;
  eeStatus: { mode: 'community_agpl' | 'enterprise'; features: EeFeature[] };
  allowedOrigins?: string;
  allowedHosts?: string;
  appBaseUrl?: string;
  publicPortalBaseUrl?: string;
  authenticateBearer?: (token: string) => Promise<McpPrincipal | null>;
  authenticateHuman?: (authHeader: string) => Promise<HumanAdminPrincipal | null>;
}

/**
 * Composable Hono application factory (Pass 7):
 * - Global structured error handler (ZodError -> 400, malformed JSON -> 400, PG 23505 -> 409)
 * - Wildcard CORS (credentials: false) strictly on /portal/o/* for custom CNAME buyer domains
 * - Restricted CORS on /api/* and /v1/*
 * - All 6 production routers wired cleanly for both production server & in-process testing
 */
export function createOpenPoApp(deps: OpenPoAppDeps) {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ZodError) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
        400
      );
    }
    if (err instanceof SyntaxError) {
      return c.json({ error: 'INVALID_JSON_BODY' }, 400);
    }
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return c.json({ error: 'CONFLICT_DUPLICATE_RECORD' }, 409);
    }
    if (pgCode === '22P02') {
      return c.json({ error: 'INVALID_IDENTIFIER' }, 400);
    }
    if (pgCode === '23503') {
      return c.json({ error: 'INVALID_REFERENCE' }, 400);
    }
    console.error('[openpo-api] unhandled error:', err);
    return c.json({ error: 'INTERNAL_SERVER_ERROR' }, 500);
  });

  // Pass 9/10: Redacted access logger (strips /portal/o/<token>), security headers & request-id correlation
  app.use('*', createRedactedRequestLogger());
  app.use('*', async (c, next) => {
    const reqId = c.req.header('x-request-id')?.slice(0, 64) || crypto.randomUUID();
    await next();
    c.header('x-request-id', reqId);
    c.header('x-content-type-options', 'nosniff');
    c.header('x-frame-options', 'DENY');
    c.header('referrer-policy', 'no-referrer');
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/v1/')) {
      c.header('cache-control', 'no-store');
    }
  });

  // Pass 6 Fix #2: Wildcard CORS (credentials: false) strictly on /portal/o/* for customer CNAME domains
  app.use('/portal/o/*', createPublicSupplierPortalCors());
  app.use('/portal/o/*', createPortalRateLimit(25, 5 * 60_000));

  // Restricted CORS for Finance Dashboard, Billing API & MCP endpoint
  const allowedOrigins = deps.allowedOrigins ?? 'http://localhost:3000';
  app.use('/api/*', createPortalCors(allowedOrigins));
  app.use('/v1/*', createPortalCors(allowedOrigins));

  app.get('/health', (c) =>
    c.json({
      ok: true,
      edition: deps.eeStatus.mode,
      ee_features: deps.eeStatus.features,
      version: OPENPO_VERSION,
    })
  );

  // Pass 9: Database-backed readiness probe for Fly.io / Kubernetes load balancers
  app.get('/ready', async (c) => {
    try {
      await deps.db.execute(sql`SELECT 1`);
      return c.json({
        ok: true,
        db: 'connected',
        edition: deps.eeStatus.mode,
        version: OPENPO_VERSION,
      });
    } catch {
      return c.json({ ok: false, db: 'unreachable' }, 503);
    }
  });

  const authenticateBearer = deps.authenticateBearer ?? createDbBearerAuthenticator(deps.db);
  const authenticateHuman = deps.authenticateHuman ?? createHumanAdminAuthenticator(deps.db);
  const portalBase = deps.publicPortalBaseUrl ?? 'http://localhost:3000';
  const appBase = deps.appBaseUrl ?? portalBase;

  const allowedOriginsList = allowedOrigins
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedHostsList = (deps.allowedHosts ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.route(
    '/',
    createMcpRouter({
      db: deps.db,
      wormStorage: deps.wormStorage,
      leasePrivateKeyPem: deps.leasePrivateKeyPem,
      masterKeyHex: deps.masterKeyHex,
      publicPortalBaseUrl: portalBase,
      allowedOrigins: allowedOriginsList,
      allowedHosts: allowedHostsList,
      authenticateBearer,
    })
  );
  app.route(
    '/',
    createFinanceAdminRouter({
      db: deps.db,
      masterKeyHex: deps.masterKeyHex,
      authenticateHuman,
    })
  );
  app.route(
    '/',
    createBillingRouter({
      db: deps.db,
      appBaseUrl: appBase,
      authenticateHuman,
    })
  );
  app.route('/', createApprovalWebhookRouter(deps.db, deps.masterKeyHex));
  app.route('/', createStripeWebhookRouter(deps.db));
  app.route('/', createSupplierPortalRouter({ db: deps.db, wormStorage: deps.wormStorage }));
  app.route('/', createPublicCheckerRouter());
  app.route(
    '/',
    createPublicSignupRouter({
      db: deps.db,
      appBaseUrl: appBase,
      masterKeyHex: deps.masterKeyHex,
    })
  );

  return app;
}
