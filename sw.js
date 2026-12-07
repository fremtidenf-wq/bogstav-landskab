const CACHE_NAME = 'bogstav-landskab-v1.5';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './js/main.js',
  './js/data/danishContent.js',
  './js/audio/danishAudio.js',
  './js/controls/tiltControls.js',
  './js/physics/ballPhysics.js',
  './js/game/wordManager.js',
  './js/world/terrain.js',
  './js/world/geologicalEdges.js',
  './js/world/sceneryProps.js',
  './js/world/letterStations.js',
  './js/world/ballTrail.js',
  './js/world/skyWord.js',
  './vendor/three.module.min.js',
  './vendor/addons/loaders/FontLoader.js',
  './vendor/addons/geometries/TextGeometry.js',
  './vendor/fonts/helvetiker_bold.typeface.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
