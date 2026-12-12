// Service worker de Ecuador Ayuda: la página abre sin señal con los últimos datos públicos guardados.
// Con señal lenta no se queda esperando: si la red tarda más de unos segundos y hay una copia
// guardada, muestra esa copia (marcada con la hora en que se guardó) y sigue descargando lo nuevo;
// cuando llega, lo guarda y avisa a la página para que ofrezca actualizar.
// Nunca guarda respuestas con datos privados: las que llegan con sesión o enlace de gestión traen
// "X-Private: 1", y gestión, entregas, mensajes, avisos, cuenta y archivos no se guardan nunca.
const VERSION = 'ea-v7';
/** Cuánto se espera a la red antes de mostrar lo guardado (datos y página). */
const API_WAIT_MS = 4000;
const PAGE_WAIT_MS = 3000;
// Lo mínimo al instalar: el logo y los íconos se guardan la primera vez que se usan (solo el
// tamaño y la versión clara u oscura que de verdad pide el teléfono).
const SHELL = ['/', '/manifest.webmanifest'];
// Solo lecturas públicas: listados, fichas, mapa, catálogo, estadísticas, centros, organizaciones y seguimiento.
const PUBLIC_API = [
  /^\/api\/(config|catalog|stats|zones|map|points|organizations|needs|donations|track|marks|calls)(\/[^/]+)?$/,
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

/** Copia para guardar, con la hora en que se guardó (la página la usa para decir "hace 5 min"). */
async function stamped(res) {
  const headers = new Headers(res.headers);
  headers.set('X-EA-Saved-At', new Date().toISOString());
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

async function save(cache, key, res) {
  if (!res.ok || res.headers.get('X-Private') === '1') return;
  await cache.put(key, await stamped(res));
}

/** Avisa a las pestañas abiertas que ya llegó la versión nueva de `url`. */
async function tellFresh(url) {
  const list = await self.clients.matchAll({ type: 'window' });
  for (const client of list) client.postMessage({ type: 'ea:fresh', url });
}

/**
 * Red primero, pero sin esperar de más: si en `wait` ms no llegó respuesta y hay copia guardada, se
 * usa la copia y la descarga sigue; si no hay copia, se espera a la red. Sin red, la copia.
 */
async function networkFirst(event, request, { key = request, wait, notify }) {
  const cache = await caches.open(VERSION);
  const network = fetch(request).then(async (res) => {
    await save(cache, key, res.clone());
    return res;
  });
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, wait, 'late');
  });
  try {
    const first = await Promise.race([network, late]);
    if (first !== 'late') return first;
    const hit = await cache.match(key);
    if (!hit) return await network;
    event.waitUntil(network.then(() => (notify ? tellFresh(request.url) : undefined), () => undefined));
    return hit;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  } finally {
    clearTimeout(timer);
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
    event.respondWith(networkFirst(event, req, { key: '/', wait: PAGE_WAIT_MS, notify: false }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    // Con enlace de gestión la respuesta es privada: ni se guarda ni se sirve de la copia.
    const isPublic = PUBLIC_API.some((re) => re.test(url.pathname)) && !req.headers.has('X-Manage-Token');
    if (isPublic) event.respondWith(networkFirst(event, req, { wait: API_WAIT_MS, notify: true }));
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
