import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { getHeaderHost, getSitemapForHost } from './_lib/brand';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = getHeaderHost(await headers());
  return getSitemapForHost(host);
}
