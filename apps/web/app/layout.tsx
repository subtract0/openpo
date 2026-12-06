import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { getHeaderHost, getRootMetadataForHost } from './_lib/brand';

export async function generateMetadata(): Promise<Metadata> {
  const host = getHeaderHost(await headers());
  return getRootMetadataForHost(host).metadata;
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const host = getHeaderHost(await headers());
  const { lang } = getRootMetadataForHost(host);
  return (
    <html lang={lang}>
      <body className="min-h-screen bg-white text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
