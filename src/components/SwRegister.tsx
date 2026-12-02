'use client';
import { useEffect } from 'react';

/**
 * Registers the service worker.
 * Production: full PWA (cache + push). Development: `?mode=dev` → push only, no caching,
 * so hot reload keeps working while notifications can still be tested.
 */
export function SwRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    // ?v=<build id>: a new deploy = a new worker that clears the old caches
    const url = process.env.NODE_ENV === 'production' ? `/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID || 'v4'}` : '/sw.js?mode=dev';
    navigator.serviceWorker
      .register(url, { scope: '/' })
      .then((reg) => reg.update().catch(() => {})) // pick up a new sw.js (push handlers) right away
      .catch(() => {});
  }, []);
  return null;
}
