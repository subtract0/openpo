import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import {
  deriveEd25519PublicJwk,
  normalizePemKey,
  OPENPO_BENCHMARK_ARTIFACT,
} from '@openpo/einvoice';
import {
  detectBrandFromHost,
  getHeaderHost,
  getIssuerBaseUrlForBrand,
  getReceiptSigningKeyPem,
} from '../../_lib/brand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const brand = detectBrandFromHost(getHeaderHost(req.headers));
  const issuerBase = getIssuerBaseUrlForBrand(brand);
  const keyPem = getReceiptSigningKeyPem();

  let signature: {
    alg: 'Ed25519';
    kid: string;
    jwksUrl: string;
    signedMessage: string;
    value: string;
  } | null = null;

  if (keyPem) {
    try {
      const pem = normalizePemKey(keyPem);
      const jwk = deriveEd25519PublicJwk(pem);
      const signedMessage = `openpo.benchmark.v1\n${OPENPO_BENCHMARK_ARTIFACT.corpusSha256}\n${OPENPO_BENCHMARK_ARTIFACT.resultSha256}`;
      const sig = crypto
        .sign(null, Buffer.from(signedMessage, 'utf8'), crypto.createPrivateKey(pem))
        .toString('base64url');
      signature = {
        alg: 'Ed25519',
        kid: jwk.kid,
        jwksUrl: `${issuerBase}/.well-known/openbeleg-jwks.json`,
        signedMessage,
        value: sig,
      };
    } catch {
      signature = null;
    }
  }

  return NextResponse.json(
    {
      ...OPENPO_BENCHMARK_ARTIFACT,
      issuer: issuerBase,
      ...(signature ? { signature } : {}),
    },
    {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'x-openpo-corpus-sha256': OPENPO_BENCHMARK_ARTIFACT.corpusSha256,
        'x-openpo-result-sha256': OPENPO_BENCHMARK_ARTIFACT.resultSha256,
        'cache-control': 'public, max-age=300, stale-while-revalidate=3600',
        'vary': 'Host',
        'access-control-allow-origin': '*',
      },
    }
  );
}
