import type { VerificationBrand } from '@openpo/einvoice';

export function detectBrandFromHost(rawHost: string | null | undefined): VerificationBrand {
  const host = (rawHost ?? '').toLowerCase().trim().split(':')[0] ?? '';
  if (host === 'openbeleg.de' || host.endsWith('.openbeleg.de')) {
    return 'openbeleg';
  }
  return 'openpo';
}

export function getReceiptSigningKeyPem(): string | null {
  const dedicated = process.env.OPENBELEG_SIGNING_PRIVATE_KEY_PEM?.trim();
  if (dedicated) return dedicated;
  const shared = process.env.OPENPO_LEASE_PRIVATE_KEY_PEM?.trim();
  if (shared) return shared;
  return null;
}

export function getIssuerBaseUrlForBrand(brand: VerificationBrand): string {
  return brand === 'openbeleg' ? 'https://openbeleg.de' : 'https://openpo.dev';
}
