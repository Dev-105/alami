import type { Metadata } from 'next';
import { SITE } from '@/lib/site';

/** Barber quick-login QR links: private, not indexed. */
export const metadata: Metadata = {
  title: 'دخول الحلاق',
  description: SITE.shortDescription,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { type: 'website', siteName: SITE.name, title: 'دخول الحلاق – النوبة', description: SITE.shortDescription, locale: SITE.locale, images: [{ ...SITE.ogImage }] },
  twitter: { card: 'summary_large_image', title: 'دخول الحلاق – النوبة', description: SITE.shortDescription, images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }] },
};

export default function QrLoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}