// Quién puede hacer qué. Una publicación se gestiona con la cuenta que la creó, siendo miembro
// de su organización o con su enlace de gestión (para quien publicó sin cuenta).
import type { MiddlewareHandler } from 'hono';
import type { Actor, AppContext, AppEnv } from './env.js';
import type { OrgRole } from '../shared/constants.js';
import { fail } from './http.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_TOKENS = 40;

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Enlace de gestión: 32 bytes aleatorios en base64url. Solo se guarda su hash. */
export function newManageToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function readTokens(c: AppContext): string[] {
  const raw = c.req.header('x-manage-token') ?? '';
  return [...new Set(raw.split(',').map((t) => t.trim()).filter((t) => TOKEN_RE.test(t)))].slice(0, MAX_TOKENS);
}

export async function getActor(c: AppContext): Promise<Actor> {
  const cached = c.get('actor');
  if (cached) return cached;
  const user = c.get('user');
  const tokenHashes = new Set(await Promise.all(readTokens(c).map(sha256Hex)));
  const orgs = new Map<string, OrgRole>();
  if (user) {
    const rows = await c.get('db').all<{ org_id: string; role: OrgRole }>('SELECT org_id, role FROM org_members WHERE user_id = ?', [user.id]);
    for (const r of rows) orgs.set(r.org_id, r.role);
  }
  const actor: Actor = {
    user,
    isStaff: user?.role === 'verificador' || user?.role === 'admin',
    isAdmin: user?.role === 'admin',
    tokenHashes,
    orgs,
  };
  c.set('actor', actor);
  return actor;
}

export interface Owned {
  owner_user_id?: unknown;
  org_id?: unknown;
  manage_token_hash?: unknown;
}

/** La persona (o su organización) es dueña de la publicación. El personal NO cuenta como dueño. */
export function ownsPub(a: Actor, p: Owned | null | undefined): boolean {
  if (!p) return false;
  if (a.user && p.owner_user_id === a.user.id) return true;
  if (typeof p.org_id === 'string' && a.orgs.has(p.org_id)) return true;
  if (typeof p.manage_token_hash === 'string' && a.tokenHashes.has(p.manage_token_hash)) return true;
  return false;
}

/**
 * ¿Puede ver las cantidades del inventario de los centros? Coordinación y quien gestiona una
 * necesidad abierta (para saber cuánto pedir). Se calcula una vez por petición.
 */
export async function seesStock(c: AppContext): Promise<boolean> {
  const a = await getActor(c);
  if (a.isStaff) return true;
  const conds: string[] = [];
  const params: string[] = [];
  if (a.user) {
    conds.push('owner_user_id = ?');
    params.push(a.user.id);
  }
  const orgs = [...a.orgs.keys()];
  if (orgs.length) {
    conds.push(`org_id IN (${orgs.map(() => '?').join(', ')})`);
    params.push(...orgs);
  }
  const hashes = [...a.tokenHashes];
  if (hashes.length) {
    conds.push(`manage_token_hash IN (${hashes.map(() => '?').join(', ')})`);
    params.push(...hashes);
  }
  if (!conds.length) return false;
  const row = await c
    .get('db')
    .get(`SELECT 1 AS ok FROM needs WHERE hidden = 0 AND status IN ('abierta', 'parcialmente_cubierta') AND (${conds.join(' OR ')}) LIMIT 1`, params);
  return Boolean(row);
}

/** Dueño o personal de coordinación (verificadores y administradores). */
export const canCoordinate = (a: Actor, p: Owned | null | undefined) => a.isStaff || ownsPub(a, p);

/** Texto para el historial: nombre de la cuenta o "enlace de gestión". */
export function actorLabel(a: Actor, side?: 'need' | 'donation' | 'transport'): string {
  if (a.user) return a.isStaff && side === undefined ? `${a.user.name} (coordinación)` : a.user.name;
  if (side === 'need') return 'Quien necesita la ayuda (enlace de gestión)';
  if (side === 'donation') return 'Quien dona (enlace de gestión)';
  return 'Enlace de gestión';
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) fail(401, 'Inicia sesión para continuar.');
  await next();
};

export const requireStaff: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = c.get('user');
  if (!u) fail(401, 'Inicia sesión para continuar.');
  if (u!.role !== 'verificador' && u!.role !== 'admin') fail(403, 'Solo verificadores y administradores pueden hacer esto.');
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const u = c.get('user');
  if (!u) fail(401, 'Inicia sesión para continuar.');
  if (u!.role !== 'admin') fail(403, 'Solo un administrador puede hacer esto.');
  await next();
};
