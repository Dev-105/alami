import type { Metadata } from 'next';
import { db } from '@/lib/server/supabase';
import { SITE } from '@/lib/site';

/** Public salon page: indexable, with its own title / description / canonical / preview. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  let name = '';
  let address = '';
  try {
    const { data } = await db().from('branches').select('name,address').eq('slug', slug).eq('is_active', true).maybeSingle();
    name = (data as { name?: string } | null)?.name ?? '';
    address = (data as { address?: string } | null)?.address ?? '';
  } catch {
    /* DB unreachable at render → generic tags, never an error page */
  }
  const title = name ? `${name} – شد النوبة` : 'شد النوبة فالصالون';
  const description = name
    ? `شد النوبة عند ${name}${address ? ` (${address})` : ''} من التليفون: شوف الطابور مباشرة، الوقت التقريبي ديالك و حجز لغدا – بلا تسناية.`
    : SITE.shortDescription;
  const url = `/salon/${slug}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', siteName: SITE.name, title, description, url, locale: SITE.locale, images: [{ ...SITE.ogImage }] },
    twitter: { card: 'summary_large_image', title, description, images: [{ url: SITE.ogImage.url, alt: SITE.ogImage.alt }] },
  };
}

export default function SalonLayout({ children }: { children: React.ReactNode }) {
  return children;
}
