import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SeoGuidePage } from '../_components/SeoGuidePage';
import { getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'reverseChargeErechnung');
}

export default async function ReverseChargeErechnungPage() {
  return <SeoGuidePage slug="reverse-charge-erechnung" />;
}
