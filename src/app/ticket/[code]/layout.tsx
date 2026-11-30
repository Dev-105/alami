import type { Metadata } from 'next';
import { SITE } from '@/lib/site';

/** Private ticket page: shareable preview card, never indexed (no client data in tags). */
export const metadata: Metadata = {
  title: 'النوبة ديالي',
  description: SITE.shortDescription,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { type: 'website', siteName: SITE.name, title: 'تابع النوبة ديالي مباشرة', description: SITE.shortDescription, locale: SITE.locale, images: [{ ...SITE.ogImage }] },
  twitter: { card: 'summary_large_image', title: 'تابع النوبة ديالي مباشرة', description: SITE.shortDescription, images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }] },
};

export default function TicketLayout({ children }: { children: React.ReactNode }) {
  return children;
}