import type { Metadata, Viewport } from 'next';
import './globals.css';
import { alamiConfig } from '@/config/alami.config';
import { Providers } from '@/components/Providers';
import { SwRegister } from '@/components/SwRegister';
import { EntryGate } from '@/components/ClientLock';

export const metadata: Metadata = {
  title: `${alamiConfig.brand.name} · ${alamiConfig.brand.nameAr}`,
  description: alamiConfig.brand.tagline.darja,
  manifest: '/manifest.webmanifest',
  applicationName: `${alamiConfig.brand.name} ${alamiConfig.brand.nameAr}`,
  appleWebApp: { capable: true, title: alamiConfig.brand.nameAr, statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: alamiConfig.ui.themeColor.dark },
    { media: '(prefers-color-scheme: light)', color: alamiConfig.ui.themeColor.light },
  ],
};

// Runs before paint: applies saved theme + language → no flash.
const noFlash = `(function(){try{
var k=${JSON.stringify(alamiConfig.storageKeys)};
var t=localStorage.getItem(k.theme)||${JSON.stringify(alamiConfig.ui.defaultTheme)};
var l=localStorage.getItem(k.lang)||${JSON.stringify(alamiConfig.ui.defaultLang)};
var d=document.documentElement;
if(t==='dark'){d.classList.add('dark')}else{d.classList.remove('dark')}
d.setAttribute('data-lang',l);d.setAttribute('lang',l==='ar'?'ar':'ar-MA');
}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar-MA" dir="rtl" className={alamiConfig.ui.defaultTheme === 'dark' ? 'dark' : ''} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: noFlash }} />
      </head>
      <body className="font-sans">
        <Providers>
          <EntryGate>{children}</EntryGate>
        </Providers>
        <SwRegister />
      </body>
    </html>
  );
}
