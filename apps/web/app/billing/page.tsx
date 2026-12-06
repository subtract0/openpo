import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';
import { BillingClient } from './BillingClient';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'billing');
}

export default async function BillingPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  return <BillingClient initialBrand={brand} />;
}
