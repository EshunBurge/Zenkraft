/* Zenkraft service worker: app-shell cache so the app opens offline. API calls and Firebase traffic are never cached. */
const VERSION = 'zk-v2-' + 'static';
const SHELL = ['./', 'index.html', 'config.js', 'css/main.css', 'css/base.css', 'css/components.css', 'css/app.css', 'css/session.css', 'manifest.webmanifest', 'icons/icon.svg', 'vendor/icons.svg', 'vendor/fonts.css', 'vendor/katex/katex.min.css'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.includes('/api/')) return;   // network only
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try { const res = await fetch(r); if (res.ok && (u.pathname.match(/\.(js|css|woff2|svg|png|json|webmanifest|html)$/) || u.pathname.endsWith('/'))) cache.put(r, res.clone()); return res; }   // network first: fresh code after each deploy
    catch { return (await cache.match(r)) || (r.mode === 'navigate' ? await cache.match('index.html') : Response.error()); }
  })());
});
