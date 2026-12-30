// Service worker de GiftFinder : rend l'application installable et garde l'interface
// disponible hors ligne. Les données (API) ne sont jamais mises en cache.
//
// L'interface passe d'abord par le réseau (une mise à jour du serveur se voit tout de suite) ;
// la copie en cache ne sert que si le réseau manque. Les polices, elles, ne changent jamais.
const CACHE = 'gf-shell-v10';
const SHELL = [
  './',
  'css/app.css',
  'js/api.js',
  'js/app.js',
  'js/capture.js',
  'js/config-validate.js',
  'js/engines.js',
  'js/gifts.js',
  'js/notes.js',
  'js/outbox.js',
  'js/paper.js',
  'js/parse.js',
  'js/photos.js',
  'js/pwa.js',
  'js/runtime-config.js',
  'js/state.js',
  'js/telemetry.js',
  'js/taste-chart.js',
  'js/theme.js',
  'js/ui.js',
  'js/wish.js',
  'js/views/about.js',
  'js/views/account.js',
  'js/views/admin-config.js',
  'js/views/admin-topics.js',
  'js/views/admin.js',
  'js/views/auth.js',
  'js/views/board.js',
  'js/views/changelog.js',
  'js/views/discover.js',
  'js/views/groups.js',
  'js/views/guest.js',
  'js/views/home.js',
  'js/views/interests.js',
  'js/views/invite.js',
  'js/views/offline.js',
  'js/views/overview.js',
  'js/views/person-form.js',
  'js/views/person.js',
  'js/views/reset.js',
  'js/views/tab-belongings.js',
  'js/views/tab-circle.js',
  'js/views/tab-ideas.js',
  'js/views/tab-notebook.js',
  'js/views/tab-profile.js',
  'js/views/tab-tastes.js',
  'js/views/tab-wishes.js',
  'js/views/wishlist-public.js',
  'favicon.svg',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'fonts/display.woff2',
  'fonts/text.woff2',
];

const scope = new URL(self.registration.scope);
const inScope = (url) => url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
const relPath = (url) => url.pathname.slice(scope.pathname.length);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Une ressource manquante (portail SSO, réseau instable) ne doit pas bloquer l'installation.
      .then((cache) => Promise.all(SHELL.map((p) => cache.add(new Request(p, { cache: 'no-cache', credentials: 'same-origin' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gf-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/** Seules les vraies réponses de l'application vont en cache, jamais une redirection vers le portail de connexion. */
const cacheable = (res) => res && res.ok && res.type === 'basic' && !res.redirected;

async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (cacheable(res)) cache.put(cacheKey, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!inScope(url)) return;
  const rel = relPath(url);
  if (rel.startsWith('api/') || rel === 'sw.js') return;

  if (request.mode === 'navigate') {
    // Toutes les pages sont la même coquille (routage par #) : une seule copie, rangée sous './'.
    event.respondWith(networkFirst(request, new URL('./', scope).href));
  } else if (rel.startsWith('fonts/')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});
