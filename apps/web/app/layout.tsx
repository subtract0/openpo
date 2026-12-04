import './globals.css';
import type { ReactNode } from 'react';

export const metadata = {
  title: 'OpenPO — Open-Source E-Rechnung 3-Way Match, IBAN Fraud Guard & AI Agent Procurement',
  description:
    'Deterministic EN 16931 (XRechnung / ZUGFeRD 2.4) 3-way match, BEC IBAN-swap fraud halt, 8-year GoBD WORM, DATEV/SEPA XML, and MCP Ed25519 Spend Leases. Free tier & €149/€399 flat EU Cloud.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
