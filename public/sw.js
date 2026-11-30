/* Alami (النوبة) service worker
 * - App shell + static assets: cache-first (/_next/static, icons, manifest)
 * - Pages: network-first, fall back to cached page, then /offline
 * - /api/*: always network (live data). Pages keep their own data snapshots
 *   in localStorage, so the owner/barbers still see last-loaded data offline.
 */
const VERSION = 'alami-v3';
// Registered as /sw.js?mode=dev during development: push only, no caching (keeps hot reload clean).
const DEV = new URL(self.location.href).searchParams.get('mode') === 'dev';
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const SHELL = ['/', '/offline', '/barber', '/admin', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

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
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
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

  // Navigations: network first, cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match('/offline')) || Response.error()),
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
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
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
