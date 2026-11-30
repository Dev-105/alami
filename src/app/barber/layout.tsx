import type { Metadata } from 'next';
import { SITE } from '@/lib/site';

/** Barber workspace & wallet: private, not indexed. */
export const metadata: Metadata = {
  title: 'فضاء الحلاق',
  description: SITE.shortDescription,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { type: 'website', siteName: SITE.name, title: 'فضاء الحلاق – النوبة', description: SITE.shortDescription, locale: SITE.locale, images: [{ ...SITE.ogImage }] },
  twitter: { card: 'summary_large_image', title: 'فضاء الحلاق – النوبة', description: SITE.shortDescription, images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }] },
};

export default function BarberLayout({ children }: { children: React.ReactNode }) {
  return children;
}