import type { Metadata, Viewport } from 'next';
import './bank.css';

/** The barber's bank: its own identity, its own installable app (scope /bank), never indexed. */
export const metadata: Metadata = {
  title: { absolute: 'Alami Pay' },
  description: 'الرصيد والتحويلات',
  applicationName: 'Alami Pay',
  manifest: '/bank.webmanifest',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  appleWebApp: { capable: true, title: 'Alami Pay', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [{ url: '/icons/bank-192.png', sizes: '192x192', type: 'image/png' }],
    shortcut: '/icons/bank-192.png',
    apple: [{ url: '/icons/bank-180.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#09101d' };

export default function BankLayout({ children }: { children: React.ReactNode }) {
  return children;
}
