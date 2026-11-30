import type { Metadata } from 'next';
import { SITE } from '@/lib/site';

/** Owner dashboard & barber wallets: private, not indexed. */
export const metadata: Metadata = {
  title: 'لوحة التحكم',
  description: SITE.shortDescription,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { type: 'website', siteName: SITE.name, title: 'لوحة التحكم – النوبة', description: SITE.shortDescription, locale: SITE.locale, images: [{ ...SITE.ogImage }] },
  twitter: { card: 'summary_large_image', title: 'لوحة التحكم – النوبة', description: SITE.shortDescription, images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }] },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}