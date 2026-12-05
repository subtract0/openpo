import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import type { WormStorageAdapter } from './hooks';

export type WormProviderMode = 'r2_bucket_lock' | 's3_object_lock' | 'local_fs' | 'none';

export interface WormAdapterConfig {
  provider: WormProviderMode;
  bucket: string;
  region: string; // "auto" for Cloudflare R2; "eu-central-1" for AWS S3 / MinIO
  endpoint?: string; // https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com for R2 EU
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  keyPrefix?: string; // Default "invoices/" to match R2 8-year GoBD Bucket Lock prefix
  localDir?: string; // Used only when provider === "local_fs" (dev/CI without S3/MinIO)
}

export function createWormStorageAdapter(
  cfg: WormAdapterConfig,
  injectedClient?: Pick<S3Client, 'send'>
): WormStorageAdapter {
  const normalizedPrefix = (cfg.keyPrefix ?? 'invoices/').replace(/^\/+/, '');

  if (cfg.provider === 'local_fs') {
    const rootDir = path.resolve(cfg.localDir ?? '.openpo-worm-local');
    return {
      async putImmutable({ key, bytes, sha256Hex }) {
        const computedSha = crypto.createHash('sha256').update(bytes).digest('hex');
        if (computedSha !== sha256Hex.toLowerCase()) {
          throw new Error('WORM_SHA256_MISMATCH');
        }
        const fullKey = key.startsWith(normalizedPrefix) ? key : `${normalizedPrefix}${key}`;
        const dest = path.resolve(rootDir, fullKey);
        if (!dest.startsWith(`${rootDir}${path.sep}`)) {
          throw new Error('WORM_INVALID_KEY_PATH');
        }
        await fs.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
        // Publish a fully written file, including on concurrent uploads. A killed
        // writer can leave a temporary file but cannot leave a partial original.
        const temporary = `${dest}.${crypto.randomUUID()}.tmp`;
        try {
          await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o400, flush: true });
          try {
            await fs.link(temporary, dest);
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') throw err;
            const existing = await fs.readFile(dest);
            if (crypto.createHash('sha256').update(existing).digest('hex') !== computedSha) {
              throw new Error('WORM_KEY_COLLISION_DIFFERENT_BYTES');
            }
          }
        } finally {
          await fs.rm(temporary, { force: true });
        }
        return `file://${dest}`;
      },
    };
  }

  const client =
    injectedClient ??
    new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint, forcePathStyle: cfg.forcePathStyle ?? true } : {}),
      ...(cfg.accessKeyId && cfg.secretAccessKey
        ? {
            credentials: {
              accessKeyId: cfg.accessKeyId,
              secretAccessKey: cfg.secretAccessKey,
            },
          }
        : {}),
    });

  return {
    async putImmutable({ key, bytes, contentType, sha256Hex, retentionYears }) {
      const fullKey = key.startsWith(normalizedPrefix) ? key : `${normalizedPrefix}${key}`;
      // § 14b UStG / § 147 AO retention begins at end of calendar year of issuance
      const now = new Date();
      const retainUntil = new Date(
        Date.UTC(now.getUTCFullYear() + retentionYears, 11, 31, 23, 59, 59)
      );

      const baseInput = {
        Bucket: cfg.bucket,
        Key: fullKey,
        Body: bytes,
        ContentType: contentType,
        ChecksumSHA256: Buffer.from(sha256Hex, 'hex').toString('base64'),
        // Conditional write guarantees first-write wins; R2 Bucket Lock also rejects overwrites with 409
        IfNoneMatch: '*',
        Metadata: {
          'openpo-sha256': sha256Hex,
          'openpo-retention-years': String(retentionYears),
        },
      };

      if (cfg.provider === 's3_object_lock') {
        await client.send(
          new PutObjectCommand({
            ...baseInput,
            ObjectLockMode: 'COMPLIANCE',
            ObjectLockRetainUntilDate: retainUntil,
          })
        );
      } else {
        // Cloudflare R2 enforces immutability via Bucket Lock Rule on the `invoices/` prefix
        await client.send(new PutObjectCommand(baseInput));
      }

      return `s3://${cfg.bucket}/${fullKey}`;
    },
  };
}
