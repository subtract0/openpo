import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  metadataBase: new URL('https://openpo.dev'),
  title: 'OpenPO — Open-Source E-Rechnung 3-Way Match, IBAN Fraud Guard & AI Agent Procurement',
  description:
    'Deterministic EN 16931 (XRechnung / ZUGFeRD 2.4) 3-way match, BEC IBAN-swap fraud halt, 8-year GoBD WORM, DATEV/SEPA XML, and MCP Ed25519 Spend Leases. Free tier & €149/€399 flat EU Cloud.',
  openGraph: {
    type: 'website',
    url: 'https://openpo.dev',
    siteName: 'OpenPO',
    title: 'OpenPO — Stop IBAN-Swap Invoice Fraud & Govern AI Agent Spend',
    description:
      'Open-source EN 16931 (XRechnung / ZUGFeRD) 3-way match, anti-smurfing MCP spend guard, Ed25519 Spend Leases, 8-year GoBD WORM & DATEV/SEPA XML.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'OpenPO — E-Rechnung 3-Way Match & AI Agent Spend Guard',
    description:
      'Test XRechnung & ZUGFeRD invoices against BEC IBAN-swap fraud free at openpo.dev/check. AGPLv3 core + MIT MCP CLI.',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
