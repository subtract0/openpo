import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';
import { VerifyClient } from './VerifyClient';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'verify');
}

export default async function VerifyInvoiceSealPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  return <VerifyClient initialBrand={brand} />;
}
