/* Alami (النوبة) service worker
 * - App shell + static assets: cache-first (/_next/static, icons, manifest)
 * - Pages: network-first, fall back to cached page, then /offline
 * - /api/*: always network (live data). Pages keep their own data snapshots
 *   in localStorage, so the owner/barbers still see last-loaded data offline.
 */
// Registered as /sw.js?v=<build id>: every deploy installs a NEW worker whose `activate`
// deletes the previous build's caches – a stale page / old scripts can never stick.
const PARAMS = new URL(self.location.href).searchParams;
const VERSION = `alami-${PARAMS.get('v') || 'v4'}`;
// Registered as /sw.js?mode=dev during development: push only, no caching (keeps hot reload clean).
const DEV = PARAMS.get('mode') === 'dev';
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
// offline.html is plain HTML (no app scripts) → it always works, whatever the build
const SHELL = ['/', '/offline.html', '/barber', '/admin', '/bank', '/manifest.webmanifest', '/bank.webmanifest', '/icons/logo-192.png', '/icons/mark-on-dark.webp', '/icons/mark-on-light.webp'];
// pages that must always reflect the server right now (codes are verified live) – never cached
const NO_CACHE = /^\/(r|gifts|redeem)\//;

self.addEventListener('install', (event) => {
  if (DEV) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches
      .open(PAGE_CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (DEV) return;
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // live data: network only

  // Static assets: cache first
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname.endsWith('.webmanifest')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Navigations: network first (only 200s are cached, never errors / 404s), cache fallback offline
  if (req.mode === 'navigate') {
    if (NO_CACHE.test(url.pathname)) {
      event.respondWith(fetch(req).catch(async () => (await caches.match('/offline.html')) || Response.error()));
      return;
    }
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match('/offline.html')) || Response.error()),
    );
  }
});

// ---------------------------------------------------------------------------
// Web Push: show the alert even when the app / tab is closed.
// Same `tag` replaces the previous alert instead of stacking (no spam);
// a short memory of recent event keys drops exact duplicates.
// ---------------------------------------------------------------------------
const recentKeys = [];
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'النوبة', body: event.data ? event.data.text() : '' };
  }
  if (data.key) {
    if (recentKeys.includes(data.key)) return;
    recentKeys.push(data.key);
    if (recentKeys.length > 50) recentKeys.shift();
  }
  event.waitUntil(
    Promise.all([
      // also tell every open tab (in-app toast) – covers OS/browser settings that hide system alerts
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((list) => list.forEach((c) => c.postMessage({ type: 'alami-push', title: data.title, body: data.body, url: data.url, key: data.key, kind: data.kind }))),
      self.registration.showNotification(data.title || 'النوبة', {
      body: data.body || '',
      // the bank is its own space: its alerts carry its own icon
      icon: String(data.url || '').startsWith('/bank') ? '/icons/bank-192.png' : '/icons/logo-192.png',
      badge: String(data.url || '').startsWith('/bank') ? '/icons/bank-badge-96.png' : '/icons/badge-96.png',
      tag: data.tag || data.key || 'alami',
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [120, 60, 120],
      data: { url: data.url || '/' },
      }),
    ]),
  );
});

// Tap → focus an open app window on that page, or open it.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.split('#')[0] === target.split('#')[0] && 'focus' in c) {
          if ('navigate' in c && c.url !== target) c.navigate(target);
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

// Browser rotated the subscription → tell the page to re-sync on next open.
self.addEventListener('pushsubscriptionchange', () => {
  self.clients.matchAll({ type: 'window' }).then((list) => list.forEach((c) => c.postMessage({ type: 'alami-push-resync' })));
});
