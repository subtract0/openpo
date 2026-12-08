import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SeoGuidePage } from '../_components/SeoGuidePage';
import { getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'intraCommunityErechnung');
}

export default async function IntraCommunityErechnungPage() {
  return <SeoGuidePage slug="innergemeinschaftliche-lieferung-erechnung" />;
}
