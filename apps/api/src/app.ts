import { Hono } from 'hono';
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
} from './middleware/portal-guard';
import { createMcpRouter, type McpPrincipal } from './mcp/server';
import { createApprovalWebhookRouter } from './webhooks/approvals';
import { createStripeWebhookRouter } from './webhooks/stripe';
import { createSupplierPortalRouter } from './routes/supplier-portal';
import { createFinanceAdminRouter, type HumanAdminPrincipal } from './routes/finance-admin';
import { createBillingRouter } from './routes/billing';

export interface OpenPoAppDeps {
  db: PostgresJsDatabase<typeof schema>;
  wormStorage: WormStorageAdapter;
  leasePrivateKeyPem: string;
  masterKeyHex: string;
  eeStatus: { mode: 'community_agpl' | 'enterprise'; features: EeFeature[] };
  allowedOrigins?: string;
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

  const authenticateBearer = deps.authenticateBearer ?? createDbBearerAuthenticator(deps.db);
  const authenticateHuman = deps.authenticateHuman ?? createHumanAdminAuthenticator(deps.db);
  const portalBase = deps.publicPortalBaseUrl ?? 'http://localhost:3000';
  const appBase = deps.appBaseUrl ?? portalBase;

  app.route(
    '/',
    createMcpRouter({
      db: deps.db,
      wormStorage: deps.wormStorage,
      leasePrivateKeyPem: deps.leasePrivateKeyPem,
      masterKeyHex: deps.masterKeyHex,
      publicPortalBaseUrl: portalBase,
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

  return app;
}
