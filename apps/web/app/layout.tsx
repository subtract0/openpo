import './globals.css';
import type { ReactNode } from 'react';

export const metadata = {
  title: 'OpenPO v2 — Agent-First Procurement & EN 16931 3-Way Match',
  description:
    'Open-source double-entry budget encumbrance, anti-smurfing spend leases, branded supplier portal, and deterministic EN 16931 3-way matching.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-neutral-900 antialiased">{children}</body>
    </html>
  );
}
