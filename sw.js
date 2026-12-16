// OrbitV2 service worker: gör appen installerbar och startbar även med dåligt nät.
// Hämtar ALLTID senaste versionen när det finns internet – cachen används bara offline.
// Själva datan (Supabase) går direkt mot nätet och cachas aldrig.
const CACHE = 'orbitv2-v2'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/orbit-icon-192.png', './icons/orbit-icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return // Supabase, loggor m.m. går förbi
  e.respondWith(
    // cache: 'no-cache' = fråga alltid servern om det finns en nyare version
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) } return r })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  )
})
