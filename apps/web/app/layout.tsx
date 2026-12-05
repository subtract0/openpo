import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

const title = 'OpenPO | Invoice checks before payment';
const description = 'Compare invoices with purchase orders, receipts and approved supplier bank details. Try a sample, inspect a discrepancy and see what finance needs to review.';

export const metadata: Metadata = {
  metadataBase: new URL('https://openpo.dev'),
  title,
  description,
  openGraph: { type: 'website', siteName: 'OpenPO', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body className="min-h-screen bg-white text-neutral-900 antialiased">{children}</body></html>;
}
