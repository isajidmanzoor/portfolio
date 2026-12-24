// Job Center's service worker: (1) opens the page offline with the last jobs, (2) shows
// notifications on browsers that only allow them from a service worker (Android Chrome).
//
// The page and its files are kept in a cache after the first visit and refreshed from the network
// whenever it answers; the last /api/jobs and /api/companies replies are kept too, so an offline
// open still shows the jobs from the last visit (the page says how old they are). Everything
// else — other APIs, job boards, Google — is never cached.
const VERSION = 'jc-v2';
const SHELL = ['/job-center/', '/job-center/privacy.html', '/job-center/manifest.webmanifest', '/job-center/icons/icon-192.png', '/job-center/icons/icon-512.png', '/favicon.svg'];
const API_CACHED = /^\/api\/(?:jobs|companies)$/;
// A network that hangs (no connection, captive wifi) counts as down after this long when a copy is cached.
const WAIT_MS = 6000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Network first; the cached copy when the network fails or doesn't answer in time.
async function networkFirst(req, key) {
  const cache = await caches.open(VERSION);
  const cached = cache.match(key || req, { ignoreSearch: !!key });
  const net = fetch(req).then((res) => { if (res.ok) cache.put(key || req, res.clone()).catch(() => {}); return res; });
  const timer = new Promise((r) => setTimeout(() => r('timeout'), WAIT_MS));
  try {
    const first = await Promise.race([net, timer]);
    if (first !== 'timeout') return first;
    const hit = await cached;
    return hit || await net;
  } catch (err) {
    const hit = await cached;
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate' && url.pathname.startsWith('/job-center/')) {
    e.respondWith(networkFirst(req, url.pathname === '/job-center/' || url.pathname === '/job-center/index.html' ? '/job-center/' : req).catch(() => caches.match('/job-center/')));
    return;
  }
  if (API_CACHED.test(url.pathname)) { e.respondWith(networkFirst(req, url.pathname)); return; }
  if (SHELL.includes(url.pathname)) e.respondWith(networkFirst(req));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL('./#live', self.registration.scope).href;
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find((c) => c.url.startsWith(self.registration.scope));
    if (tab) { await tab.focus(); return tab.navigate(url).catch(() => {}); }
    return self.clients.openWindow(url);
  })());
});
