// Service worker de Ecuador Ayuda: la página abre sin señal con los últimos datos públicos guardados.
// Nunca guarda respuestas con datos privados: las que llegan con sesión o enlace de gestión traen
// "X-Private: 1", y gestión, entregas, mensajes, avisos, cuenta y archivos no se guardan nunca.
const VERSION = 'ea-v6';
// Lo mínimo al instalar: el logo y los íconos se guardan la primera vez que se usan (solo el
// tamaño y la versión clara u oscura que de verdad pide el teléfono).
const SHELL = ['/', '/manifest.webmanifest'];
// Solo lecturas públicas: listados, fichas, mapa, catálogo, estadísticas, centros, organizaciones y seguimiento.
const PUBLIC_API = [
  /^\/api\/(config|catalog|stats|zones|map|points|organizations|needs|donations|track)(\/[^/]+)?$/,
  /^\/api\/(needs|donations)\/[^/]+\/matches$/,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    if (res.ok && res.headers.get('X-Private') !== '1') cache.put(fallbackUrl ?? request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(fallbackUrl ?? request);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, '/'));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Con enlace de gestión la respuesta es privada: ni se guarda ni se sirve de la copia.
    const isPublic = PUBLIC_API.some((re) => re.test(url.pathname)) && !req.headers.has('X-Manage-Token');
    if (isPublic) event.respondWith(networkFirst(req));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/brand/')) {
    event.respondWith(cacheFirst(req));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/#/avisos';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate?.(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
