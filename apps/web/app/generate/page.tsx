import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { detectBrandFromHost, getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';
import { GenerateClient } from './GenerateClient';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'generate');
}

export default async function GenerateXRechnungPage() {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  return <GenerateClient initialBrand={brand} />;
}
