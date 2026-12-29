// Service Worker — Offline-Betrieb & Installation
const CACHE = 'cutplan-v30-3';
const IMG_CACHE = 'kaizen-uebungsbilder';   // bleibt über App-Versionen hinweg erhalten
const D3_CACHE = 'kaizen-3d-uebungen';      // 3D-Daten: einmal angesehen, danach offline — auch über App-Versionen hinweg
const ASSETS = [
  './manifest.json',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.jsdelivr.net/npm/@zxing/library@0.20.0/umd/index.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(ASSETS.map(a => c.add(a))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== IMG_CACHE && k !== D3_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = e.request.url;

  // Nur GET-Anfragen der App selbst cachen; KI-Erkennung und alle POST-Anfragen immer direkt
  if (e.request.method !== 'GET' || url.includes('api.anthropic.com')) return;

  // Synchronisation (Supabase): immer live, nie aus dem Cache
  if (url.includes('.supabase.co') || url.includes('/auth/v1/') || url.includes('/rest/v1/')) return;

  // Wetter: immer live, nie aus dem Cache (sonst rechnet die Prognose mit altem Wetter)
  if (url.includes('open-meteo.com')) { e.respondWith(fetch(e.request)); return; }

  // Übungsbilder (nur auf Knopfdruck geladen): einmal geladen, danach auch offline verfügbar
  if (url.includes('free-exercise-db')) {
    e.respondWith(caches.open(IMG_CACHE).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }

  // 3D-Übungen (fester Versionsstand): erst Cache, sonst laden und merken — die Erreichbarkeitsprüfung (.json mit no-store) läuft immer live
  if (url.includes('talktofit-3d-exercises')) {
    if (e.request.cache === 'no-store') return;
    e.respondWith(caches.open(D3_CACHE).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }

  // Lebensmittel-Suche: immer live, nie aus dem Cache
  if (url.includes('openfoodfacts.org')) {
    e.respondWith(fetch(e.request).catch(() => new Response('{"products":[]}', {headers:{'Content-Type':'application/json'}})));
    return;
  }

  // Die App-Seite selbst (index.html / Navigation): NETWORK-FIRST.
  // So kommt jede neue Version sofort an, sobald Internet da ist —
  // ohne dass ein Cache-Name manuell hochgezählt werden muss.
  // Nur ohne Internetverbindung greift der zuletzt gespeicherte Stand.
  if (e.request.mode === 'navigate' || url.endsWith('/') || url.endsWith('index.html')) {
    e.respondWith(
      fetch(e.request).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }).catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // Statische Assets (Icons, manifest, Chart.js): CACHE-FIRST — ändern sich selten,
  // schnell und funktioniert offline.
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok && e.request.method === 'GET') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }))
  );
});
