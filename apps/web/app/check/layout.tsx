import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { getHeaderHost, getRouteMetadataForHost } from '../_lib/brand';

export async function generateMetadata(): Promise<Metadata> {
  return getRouteMetadataForHost(getHeaderHost(await headers()), 'check');
}

export default function CheckLayout({ children }: { children: ReactNode }) {
  return children;
}
