// Envíos sin duplicados. Con mala señal, el servidor puede guardar una publicación y la respuesta no
// llegar al teléfono: la persona vuelve a tocar "Publicar" y quedaría repetida. La página manda una
// clave aleatoria por envío (Idempotency-Key) y la repite al reintentar; si esa clave ya se usó, el
// servidor devuelve la misma respuesta en vez de volver a crear nada.
//
// Privacidad: la clave se guarda como hash y la respuesta va cifrada (AES-GCM) con una llave derivada
// de la propia clave. Solo quien tiene la clave (el teléfono que envió) puede leerla; así el enlace de
// gestión que trae la respuesta no queda legible en la base. Se borran a las 24 horas.
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from './env.js';
import { fail, nowIso } from './http.js';

const KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const TTL_MS = 24 * 60 * 60 * 1000;
/** Un envío que quedó "en curso" más que esto se da por perdido (el servidor se reinició a la mitad). */
const STUCK_MS = 2 * 60 * 1000;

const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function derive(key: string) {
  const id = toHex(await crypto.subtle.digest('SHA-256', enc.encode(`ea-idem-id:${key}`)));
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`ea-idem-enc:${key}`));
  const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { id, aes };
}

async function seal(aes: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, enc.encode(text)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64(out);
}

async function open(aes: CryptoKey, sealed: string): Promise<string> {
  const bytes = fromB64(sealed);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, aes, bytes.slice(12));
  return new TextDecoder().decode(plain);
}

interface Stored {
  route: string;
  status: number | null;
  body: string | null;
  created_at: string;
}

export const idempotency = (): MiddlewareHandler<AppEnv> => async (c, next) => {
  const key = c.req.header('idempotency-key');
  if (c.req.method !== 'POST' || !key) return next();
  if (!KEY_RE.test(key)) fail(400, 'La clave de envío no es válida.');

  const db = c.get('db');
  const route = new URL(c.req.url).pathname;
  const { id, aes } = await derive(key);
  const now = Date.now();
  await db.run('DELETE FROM idempotency_keys WHERE created_at < ?', [new Date(now - TTL_MS).toISOString()]);

  const prev = await db.get<Stored>('SELECT route, status, body, created_at FROM idempotency_keys WHERE key_hash = ?', [id]);
  if (prev) {
    if (prev.route !== route) fail(409, 'Esta clave de envío ya se usó para otra acción. Recarga la página.');
    if (prev.status !== null && prev.status !== undefined && prev.body) {
      const text = await open(aes, prev.body);
      return new Response(text, {
        status: Number(prev.status),
        headers: { 'content-type': 'application/json; charset=UTF-8', 'idempotent-replayed': 'true' },
      });
    }
    // Sigue en curso: puede ser el mismo envío que aún no termina, o uno que se perdió a la mitad.
    if (now - Date.parse(prev.created_at) < STUCK_MS) fail(409, 'Ya lo estamos enviando. Espera unos segundos y vuelve a intentarlo.');
    await db.run('DELETE FROM idempotency_keys WHERE key_hash = ?', [id]);
  }

  try {
    await db.run('INSERT INTO idempotency_keys (key_hash, route, created_at) VALUES (?, ?, ?)', [id, route, nowIso()]);
  } catch {
    // Otro envío con la misma clave entró justo ahora.
    fail(409, 'Ya lo estamos enviando. Espera unos segundos y vuelve a intentarlo.');
  }

  let saved = false;
  try {
    await next();
    const res = c.res;
    const type = res.headers.get('content-type') ?? '';
    if (res.status >= 200 && res.status < 300 && type.includes('application/json')) {
      const text = await res.clone().text();
      await db.run('UPDATE idempotency_keys SET status = ?, body = ? WHERE key_hash = ?', [res.status, await seal(aes, text), id]);
      saved = true;
    }
  } finally {
    // Si falló (datos inválidos, sin permiso, error), no queda nada guardado: se puede corregir y reintentar.
    if (!saved) await db.run('DELETE FROM idempotency_keys WHERE key_hash = ?', [id]).catch(() => undefined);
  }
};
