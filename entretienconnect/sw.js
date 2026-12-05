// EntretienConnect · service worker : réseau d’abord, le cache ne sert que hors ligne. Il ne garde que les fichiers de l’application.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const PREFIX = 'entretienconnect@', CACHE = PREFIX + VERSION;
const CORE = ['./', 'index.html', 'app.js', 'model.mjs', 'auth.mjs', 'styles.css', 'manifest.json', 'vendor/ge-sans-Regular.ttf', 'vendor/ge-sans-Bold.ttf', 'assets/icon-64.png', 'assets/icon-180.png', 'assets/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  const key = u.origin + u.pathname;
  e.respondWith(fetch(key, {cache: 'no-cache', credentials: 'same-origin'}).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; })
    .catch(() => caches.match(key, {cacheName: CACHE}).then(hit => hit || caches.match(key)).then(hit => hit || (r.mode === 'navigate' ? caches.match(new URL('index.html', self.registration.scope).href) : Response.error()))));
});
