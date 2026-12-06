import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SeoGuidePage } from '../_components/SeoGuidePage';
import { getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'zugferdPruefen');
}

export default async function ZugferdPruefenPage() {
  return <SeoGuidePage slug="zugferd-pruefen" />;
}
