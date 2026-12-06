import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';
import { CheckClient } from './CheckClient';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'check');
}

export default async function EinvoiceCheckerPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  return <CheckClient initialBrand={brand} />;
}
