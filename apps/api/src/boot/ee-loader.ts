import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { eeRegistry, type EeFeature } from '@openpo/core';

export interface EeLicenseClaims {
  iss: 'openpo-licensing';
  sub: string; // Customer org name / ID
  features: EeFeature[];
  max_entities: number;
  iat: number;
  exp: number;
}

export function verifyEeLicenseKey(token: string, publicKeyPem: string): EeLicenseClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed OpenPO EE license key');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
  };
  if (header.alg !== 'EdDSA') throw new Error(`Unsupported license alg: ${header.alg ?? 'none'}`);

  const valid = crypto.verify(
    null,
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKeyPem,
    Buffer.from(sigB64, 'base64url')
  );
  if (!valid) throw new Error('Invalid Ed25519 EE license signature');

  const claims = JSON.parse(
    Buffer.from(payloadB64, 'base64url').toString('utf8')
  ) as EeLicenseClaims;
  if (claims.iss !== 'openpo-licensing') throw new Error('Invalid license issuer');
  if (Math.floor(Date.now() / 1000) >= claims.exp) throw new Error('OpenPO EE license expired');
  return claims;
}

export async function bootEnterpriseModules(): Promise<{
  mode: 'community_agpl' | 'enterprise';
  features: EeFeature[];
}> {
  const licenseKey = process.env.OPENPO_LICENSE_KEY;
  const pubKeyPem = (process.env.OPENPO_LICENSE_PUBLIC_KEY_PEM ?? '').replace(/\\n/g, '\n').trim();
  if (!licenseKey || !pubKeyPem) {
    return { mode: 'community_agpl', features: [] };
  }

  // Runtime-computed path prevents bundlers/tsc from creating a static dependency on ee/
  const eeEntryCandidates = [
    path.resolve(process.cwd(), 'ee/register.js'),
    path.resolve(process.cwd(), 'ee/register.ts'),
    path.resolve(process.cwd(), '../../ee/register.js'),
    path.resolve(process.cwd(), '../../ee/register.ts'),
  ];
  const entryPath = eeEntryCandidates.find((p) => fs.existsSync(p));
  if (!entryPath) {
    // Clean deletion verified: ee/ directory absent -> run pure AGPLv3 core
    return { mode: 'community_agpl', features: [] };
  }

  const claims = verifyEeLicenseKey(licenseKey, pubKeyPem);
  const dynamicImport = new Function('u', 'return import(u)') as (u: string) => Promise<{
    registerEnterprise: (reg: typeof eeRegistry, claims: EeLicenseClaims) => Promise<void> | void;
  }>;
  const mod = await dynamicImport(pathToFileURL(entryPath).href);
  eeRegistry.licenseOrg = claims.sub;
  for (const f of claims.features) eeRegistry.licensedFeatures.add(f);
  await mod.registerEnterprise(eeRegistry, claims);
  return { mode: 'enterprise', features: claims.features };
}
