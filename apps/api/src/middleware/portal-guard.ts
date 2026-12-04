import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';
import { S3Client } from '@aws-sdk/client-s3';

export function createPortalCors(allowedOrigin: string): MiddlewareHandler {
  return cors({
    origin: allowedOrigin.split(',').map((s) => s.trim()),
    allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id'],
    exposeHeaders: ['Mcp-Session-Id', 'X-Request-Id'],
    maxAge: 600,
  });
}

/**
 * Pass 6 Custom-Domain CORS: applies Access-Control-Allow-Origin: * (credentials: false)
 * exclusively to /portal/o/*, which authenticates via unguessable URL token and never cookies.
 */
export function createPublicSupplierPortalCors(): MiddlewareHandler {
  return cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    credentials: false,
    maxAge: 600,
  });
}

/** Sliding-window limiter (default: 20 uploads/requests per token+IP per 5 min) */
export function createPortalRateLimit(maxHits = 20, windowMs = 5 * 60_000): MiddlewareHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return async (c, next) => {
    const token = c.req.param('token') || c.req.path.split('/')[3] || 'global';
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    const key = `${token}:${ip}`;
    const now = Date.now();
    const hit = buckets.get(key);

    if (!hit || now > hit.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
    } else if (hit.count >= maxHits) {
      return c.json(
        { error: 'RATE_LIMIT_EXCEEDED', retry_after_sec: Math.ceil((hit.resetAt - now) / 1000) },
        429
      );
    } else {
      hit.count += 1;
    }

    // Opportunistic sweep to bound memory
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }

    return next();
  };
}

export function createWormS3Client(): S3Client {
  const endpoint = process.env.WORM_S3_ENDPOINT;
  return new S3Client({
    region: process.env.WORM_S3_REGION ?? 'eu-central-1',
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(process.env.WORM_S3_ACCESS_KEY && process.env.WORM_S3_SECRET_KEY
      ? {
          credentials: {
            accessKeyId: process.env.WORM_S3_ACCESS_KEY,
            secretAccessKey: process.env.WORM_S3_SECRET_KEY,
          },
        }
      : {}),
  });
}
