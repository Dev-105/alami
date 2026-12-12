import type { Metadata, Viewport } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';
import { alamiConfig } from '@/config/alami.config';
import { Providers } from '@/components/Providers';
import { SwRegister } from '@/components/SwRegister';
import { EntryGate } from '@/components/ClientLock';
import { ConsoleBrand } from '@/components/ConsoleBrand';
import { SITE, siteUrl } from '@/lib/site';

// one clear family for Arabic and French (downloaded at build time, served by the app itself)
const font = Cairo({ subsets: ['arabic', 'latin'], variable: '--font-app', display: 'swap' });

// SEO + link previews (WhatsApp, Facebook, X, Telegram, iMessage…). Relative URLs below are
// resolved against metadataBase, so og:image / canonical are always absolute.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: SITE.title, template: `%s · ${SITE.name}` },
  description: SITE.description,
  keywords: [...SITE.keywords],
  applicationName: SITE.name,
  authors: [{ name: 'Alami' }],
  creator: 'Alami',
  publisher: 'Alami',
  category: 'business',
  manifest: '/manifest.webmanifest',
  alternates: { canonical: '/', languages: { 'ar-MA': '/', ar: '/' } },
  openGraph: {
    type: 'website',
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.shortDescription,
    url: '/',
    locale: SITE.locale,
    alternateLocale: [...SITE.alternateLocales],
    images: [{ ...SITE.ogImage }],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE.title,
    description: SITE.shortDescription,
    images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
  },
  formatDetection: { telephone: false, email: false, address: false },
  appleWebApp: { capable: true, title: alamiConfig.brand.nameAr, statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/icons/mark-32.png', sizes: '64x64', type: 'image/png' },
      { url: '/icons/logo-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/logo-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/icons/mark-32.png',
    apple: [{ url: '/icons/logo-180.png', sizes: '180x180', type: 'image/png' }],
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
var u=navigator.userAgent||'';if(/iPhone|iPad|iPod/.test(u)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)){d.classList.add('ios')}
}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar-MA" dir="rtl" className={`${font.variable} ${alamiConfig.ui.defaultTheme === 'dark' ? 'dark' : ''}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: noFlash }} />
      </head>
      <body className="font-sans">
        <Providers>
          <EntryGate>{children}</EntryGate>
        </Providers>
        <SwRegister />
        <ConsoleBrand />
      </body>
    </html>
  );
}
