import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/**
 * `next dev` writes to .next-dev and `next build` to .next, so building while
 * the dev server runs can no longer corrupt it ("Cannot find module './NNN.js'").
 * @param {string} phase
 * @returns {import('next').NextConfig}
 */
// One id per build (the git commit on Vercel): the service worker is registered with it, so
// each deploy installs a fresh worker that drops the previous build's cached pages/scripts.
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12) || Date.now().toString(36);

export default function config(phase) {
  return {
    env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    reactStrictMode: true,
    // no Next.js corner badge / dev indicator during preview & testing
    devIndicators: false,
    poweredByHeader: false,
    eslint: { ignoreDuringBuilds: true },
    // /gifts/<code> (and /redeem/<code>) open the same redemption screen as /r/<code>
    async redirects() {
      return [
        { source: '/gifts/:code', destination: '/r/:code', permanent: false },
        { source: '/redeem/:code', destination: '/r/:code', permanent: false },
      ];
    },
    async headers() {
      return [
        {
          source: '/sw.js',
          headers: [
            { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
            { key: 'Service-Worker-Allowed', value: '/' },
          ],
        },
        {
          // redemption screens are always fresh (never served from a browser / CDN cache)
          source: '/r/:code',
          headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }],
        },
        {
          source: '/bank.webmanifest',
          headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
        },
        {
          source: '/manifest.webmanifest',
          headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
        },
      ];
    },
  };
}
