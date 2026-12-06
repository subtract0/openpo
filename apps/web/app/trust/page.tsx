import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';
import { TrustClient } from './TrustClient';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'trust');
}

export default async function TrustAndStandardsPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  return <TrustClient initialBrand={brand} />;
}
