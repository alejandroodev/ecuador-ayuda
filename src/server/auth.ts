import { getCookie } from 'hono/cookie';
import { sign, verify } from 'hono/jwt';
import type { MiddlewareHandler } from 'hono';
import type { AppContext, AppEnv, SessionUser } from './env.js';
import type { Role } from '../shared/constants.js';
import { fail } from './http.js';

export const SESSION_COOKIE = 'al_session';
export const SESSION_DAYS = 7;

const enc = new TextEncoder();

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** Formato: pbkdf2$sha256$<iteraciones>$<sal base64>$<hash base64> */
export async function hashPassword(password: string, iterations: number): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  const expected = fromB64(parts[4]);
  const actual = await pbkdf2(password, fromB64(parts[3]), iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export async function createSessionToken(user: SessionUser, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: user.id, role: user.role, iat: now, exp: now + SESSION_DAYS * 86400 }, secret, 'HS256');
}

/** Carga el usuario de la cookie de sesión (y comprueba que siga activo). */
export async function loadSessionUser(c: AppContext): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  const secret = c.get('config').jwtSecret;
  if (!token || !secret) return null;
  try {
    const payload = await verify(token, secret, 'HS256');
    if (typeof payload.sub !== 'string') return null;
    const row = await c
      .get('db')
      .get<SessionUser & { active: number }>('SELECT id, name, email, role, active FROM users WHERE id = ?', [
        payload.sub,
      ]);
    if (!row || !Number(row.active)) return null;
    return { id: row.id, name: row.name, email: row.email, role: row.role };
  } catch {
    return null;
  }
}

/** Exige sesión iniciada. `admin` también pasa los controles de `coordinador`. */
export const requireRole =
  (role: Role = 'coordinador'): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const user = c.get('user');
    if (!user) fail(401, 'Inicia sesión para continuar.');
    if (role === 'admin' && user!.role !== 'admin') fail(403, 'Solo un administrador puede hacer esto.');
    await next();
  };

export const isStaff = (c: AppContext) => c.get('user') !== null;

/** La cookie es Secure salvo en http://localhost durante el desarrollo. */
export function isSecureRequest(c: AppContext): boolean {
  const url = new URL(c.req.url);
  if (url.protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https') return true;
  return !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}
