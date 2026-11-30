import type { MetadataRoute } from 'next';
import { db } from '@/lib/server/supabase';
import { siteUrl } from '@/lib/site';

export const revalidate = 3600; // rebuilt at most hourly

/** /sitemap.xml – home + every active salon page (private routes are never listed). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [{ url: `${base}/`, lastModified: now, changeFrequency: 'daily', priority: 1 }];
  try {
    const { data } = await db().from('branches').select('slug').eq('is_active', true);
    for (const b of (data ?? []) as { slug: string }[]) {
      entries.push({ url: `${base}/salon/${b.slug}`, lastModified: now, changeFrequency: 'hourly', priority: 0.8 });
    }
  } catch {
    /* DB not reachable at build/render → sitemap with the home page only */
  }
  return entries;
}
