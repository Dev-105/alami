import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/**
 * `next dev` writes to .next-dev and `next build` to .next, so building while
 * the dev server runs can no longer corrupt it ("Cannot find module './NNN.js'").
 * @param {string} phase
 * @returns {import('next').NextConfig}
 */
export default function config(phase) {
  return {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    reactStrictMode: true,
    // no Next.js corner badge / dev indicator during preview & testing
    devIndicators: false,
    poweredByHeader: false,
    eslint: { ignoreDuringBuilds: true },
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
          source: '/manifest.webmanifest',
          headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
        },
      ];
    },
  };
}
