import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import type { WormStorageAdapter } from './hooks';

export type WormProviderMode = 'r2_bucket_lock' | 's3_object_lock' | 'none';

export interface WormAdapterConfig {
  provider: WormProviderMode;
  bucket: string;
  region: string; // "auto" for Cloudflare R2; "eu-central-1" for AWS S3 / MinIO
  endpoint?: string; // https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com for R2 EU
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  keyPrefix?: string; // Default "invoices/" to match R2 8-year GoBD Bucket Lock prefix
}

export function createWormStorageAdapter(
  cfg: WormAdapterConfig,
  injectedClient?: Pick<S3Client, 'send'>
): WormStorageAdapter {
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

  const normalizedPrefix = (cfg.keyPrefix ?? 'invoices/').replace(/^\/+/, '');

  return {
    async putImmutable({ key, bytes, contentType, sha256Hex, retentionYears }) {
      const fullKey = key.startsWith(normalizedPrefix) ? key : `${normalizedPrefix}${key}`;
      const retainUntil = new Date();
      retainUntil.setUTCFullYear(retainUntil.getUTCFullYear() + retentionYears);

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
