/**
 * Site identity for SEO / Open Graph / link previews.
 * Base URL: NEXT_PUBLIC_SITE_URL (set it to your real domain on Vercel), then Vercel's
 * production URL, then the deployment URL, then localhost.
 */
export function siteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`) ||
    (process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`) ||
    'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export const SITE = {
  name: 'Alami · النوبة',
  shortName: 'النوبة',
  title: 'النوبة – Alami | شد النوبة ديالك فالصالون من التليفون',
  description:
    'Alami (النوبة): نظام ذكي لتنظيم الدور فصالونات الحلاقة بالمغرب. شد النوبة من التليفون، شوف الطابور مباشرة، الوقت التقريبي ديالك، وحجز لغدا – بلا تسناية فالصالون.',
  shortDescription: 'شد النوبة ديالك من التليفون: طابور مباشر، أوقات تقريبية، حجز لغدا وإشعارات فوقتها.',
  keywords: [
    'النوبة',
    'Alami',
    'نوبة الحلاق',
    'صالون حلاقة',
    'حلاق',
    'الدور',
    'طابور',
    'حجز موعد حلاقة',
    'barbershop queue',
    'barber queue management',
    'real-time queue',
    'file d’attente coiffeur',
    'salon de coiffure Maroc',
    'coiffeur Salé',
    'Salé',
    'Rabat',
    'Maroc',
    'Morocco',
  ],
  locale: 'ar_MA',
  alternateLocales: ['ar_AR', 'fr_MA'],
  ogImage: { url: '/og.jpg', width: 1200, height: 630, alt: 'Alami · النوبة – شد النوبة ديالك فالصالون من التليفون', type: 'image/jpeg' },
} as const;
