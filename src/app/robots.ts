import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

/** /robots.txt – public entry pages indexable; dashboards, wallets, tickets, QR logins and APIs not. */
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [
      // link-preview bots only render the share card (no indexing) → allow everywhere except APIs
      {
        userAgent: ['facebookexternalhit', 'Facebot', 'Twitterbot', 'WhatsApp', 'TelegramBot', 'Slackbot', 'LinkedInBot', 'Discordbot'],
        allow: '/',
        disallow: ['/api/'],
      },
      {
        userAgent: '*',
        allow: ['/', '/salon/'],
        disallow: ['/admin', '/barber', '/b/', '/ticket/', '/api/', '/offline'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
