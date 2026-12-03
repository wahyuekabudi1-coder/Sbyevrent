/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const CACHE_VERSION = 'v1';
const FONTS_CACHE = `sjt-evrent-${CACHE_VERSION}-fonts`;
const STATIC_ASSETS_CACHE = `sjt-evrent-${CACHE_VERSION}-static`;
const PUBLIC_CATALOG_CACHE = `sjt-evrent-${CACHE_VERSION}-public-catalog`;

// Precache Vite build assets + static icons + /offline.html
precacheAndRoute(self.__WB_MANIFEST || []);
cleanupOutdatedCaches();
clientsClaim();

// Remove any legacy non-current custom runtime caches on activation
self.addEventListener('activate', (event) => {
  const allowedCaches = new Set([FONTS_CACHE, STATIC_ASSETS_CACHE, PUBLIC_CATALOG_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key.startsWith('sjt-evrent-') && !allowedCaches.has(key)) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      )
    )
  );
});

// Controlled Service Worker update trigger from app UI
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// STRICT SECURITY LIST: Never cache sensitive endpoints, payments, bookings, invoices, auth, admin, or driver routes
function isSensitiveOrDynamicPath(pathname: string): boolean {
  return (
    pathname.startsWith('/api/bookings') ||
    pathname.startsWith('/api/payments') ||
    pathname.startsWith('/api/webhooks') ||
    pathname.startsWith('/api/invoices') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/driver') ||
    pathname.startsWith('/api/travel/bookings') ||
    pathname.startsWith('/api/travel/route')
  );
}

// Safe public read-only catalog endpoints eligible for Network-First caching
function isSafePublicCatalogApi(pathname: string): boolean {
  return (
    pathname === '/api/pricing' ||
    pathname === '/api/reviews' ||
    pathname === '/api/travel/config' ||
    pathname === '/api/travel/provinces' ||
    pathname === '/api/travel/cities'
  );
}

// 1. Network-First for safe, non-sensitive public catalog GET data (always fresh online; read-only fallback offline)
registerRoute(
  ({ request, url }) => {
    if (request.method !== 'GET') return false;
    if (url.origin !== self.location.origin) return false;
    if (request.headers.has('authorization') || request.headers.has('x-admin-key')) return false;
    if (isSensitiveOrDynamicPath(url.pathname)) return false;
    return isSafePublicCatalogApi(url.pathname);
  },
  new NetworkFirst({
    cacheName: PUBLIC_CATALOG_CACHE,
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
    ],
  })
);

// 2. Cache-First for Google Fonts & Leaflet static stylesheet
registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    (url.origin === 'https://fonts.googleapis.com' ||
      url.origin === 'https://fonts.gstatic.com' ||
      (url.origin === 'https://unpkg.com' && url.pathname.startsWith('/leaflet@'))),
  new CacheFirst({
    cacheName: FONTS_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
      }),
    ],
  })
);

// 3. Cache-First for safe static brand images, icons, and fonts on same origin
registerRoute(
  ({ request, url }) => {
    if (request.method !== 'GET') return false;
    if (url.origin !== self.location.origin) return false;
    if (url.pathname.startsWith('/api/')) return false;
    return (
      url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/assets/') ||
      url.pathname === '/apple-touch-icon.png' ||
      url.pathname === '/logo-official.png' ||
      url.pathname === '/logo.png'
    );
  },
  new CacheFirst({
    cacheName: STATIC_ASSETS_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 60,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
      }),
    ],
  })
);

// 4. Navigation requests: Network-First for SPA pages with clean offline fallback
// Payment result, booking confirmation, admin, and driver navigations NEVER serve stale cached HTML when offline
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isLiveOnlyNavigation =
    url.pathname.startsWith('/payment/') ||
    url.pathname.startsWith('/booking/confirmation') ||
    url.pathname.startsWith('/admin') ||
    url.pathname.startsWith('/driver');

  event.respondWith(
    (async () => {
      try {
        const networkResponse = await fetch(request);
        return networkResponse;
      } catch {
        if (!isLiveOnlyNavigation) {
          const cachedIndex = await matchPrecache('/index.html');
          if (cachedIndex) return cachedIndex;
        }
        const offlinePage = await matchPrecache('/offline.html');
        if (offlinePage) return offlinePage;
        return new Response(
          '<!doctype html><html lang="id"><meta charset="utf-8"><title>Offline - Surabaya EV Rent</title><body style="font-family:sans-serif;padding:24px;text-align:center"><h1>Koneksi Internet Terputus</h1><p>Silakan periksa koneksi Anda lalu muat ulang halaman.</p><button onclick="location.reload()">Coba Lagi</button></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })()
  );
});

// 5. Optional Web Push Notification Architecture (activates ONLY after real user opt-in & backend VAPID delivery)
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'Surabaya EV Rent', body: event.data.text() };
  }

  const title = payload.title || 'Surabaya EV Rent';
  const targetUrl = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || 'Ada pembaruan terkait layanan Surabaya EV Rent Anda.',
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-96x96.png',
      tag: payload.tag || 'surabaya-ev-rent-update',
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    typeof event.notification.data?.url === 'string' && event.notification.data.url.startsWith('/')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          if ('navigate' in client) {
            (client as WindowClient).navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
