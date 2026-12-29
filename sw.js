// Network first so edits show up at once; cache when the server is off.
const C = 'saber-v7', F = ['./', 'index.html', 'style.css', 'app.js', 'visual.js', 'motion.js', 'synth.js', 'fonts.json', 'manifest.json', 'icon.svg'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('saber-') && k !== C).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.url.endsWith('.flac')) return e.respondWith(caches.open('saberfonts-v1').then(async c => {
    const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r;
  }));
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(C).then(k => k.put(e.request, c))); } return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
