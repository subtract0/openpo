import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { getHeaderHost, getRobotsForHost } from './_lib/brand';

export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = getHeaderHost(await headers());
  return getRobotsForHost(host);
}
