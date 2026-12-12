import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { AppContext } from './env.js';
import type { SqlParam } from './db/types.js';

z.config(z.locales.es());

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 415 | 429 | 500 | 503, message: string): never => {
  throw new HTTPException(status, { message });
};

function formatIssues(issues: z.core.$ZodIssue[]): string {
  return issues
    .slice(0, 5)
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join(' · ');
}

async function readRawJson(c: AppContext): Promise<unknown> {
  const ct = c.req.header('content-type') ?? '';
  if (!ct.toLowerCase().includes('application/json')) fail(415, 'Se esperaba un cuerpo JSON');
  try {
    return await c.req.json();
  } catch {
    return fail(400, 'JSON inválido');
  }
}

function validate<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) fail(400, `Datos inválidos: ${formatIssues(r.error.issues)}`);
  return (r as { data: z.output<S> }).data;
}

/** Lee el cuerpo JSON y lo valida con Zod. Rechaza otros tipos de contenido. */
export async function readJson<S extends z.ZodType>(c: AppContext, schema: S): Promise<z.output<S>> {
  return validate(schema, await readRawJson(c));
}

/**
 * Igual que readJson, pero devuelve null si se rellenó el campo trampa `website`
 * (las personas no lo ven; los bots sí lo rellenan). Se comprueba antes de validar.
 */
export async function readPublicForm<S extends z.ZodType>(c: AppContext, schema: S): Promise<z.output<S> | null> {
  const data = await readRawJson(c);
  if (data && typeof data === 'object' && typeof (data as { website?: unknown }).website === 'string') {
    if ((data as { website: string }).website.trim() !== '') return null;
  }
  return validate(schema, data);
}

export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

/** IP del cliente según la plataforma (Cloudflare, Vercel o proxy inverso). */
export function clientIp(c: AppContext): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-real-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

export const toFlag = (v: boolean | undefined): number | undefined => (v === undefined ? undefined : v ? 1 : 0);

/** INSERT a partir de un objeto (las claves son columnas de confianza, nunca del usuario). */
export function insertStmt(table: string, row: Record<string, SqlParam | undefined>) {
  const cols = Object.keys(row).filter((k) => row[k] !== undefined);
  return {
    sql: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    params: cols.map((k) => row[k] as SqlParam),
  };
}

/** UPDATE de las columnas permitidas presentes en `data`. Devuelve null si no hay nada que cambiar. */
export function updateStmt(
  table: string,
  id: string,
  data: Record<string, unknown>,
  allowed: readonly string[],
): { sql: string; params: SqlParam[] } | null {
  const cols = allowed.filter((k) => data[k] !== undefined);
  if (!cols.length) return null;
  const params = cols.map((k) => {
    const v = data[k];
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v as SqlParam;
  });
  return {
    sql: `UPDATE ${table} SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    params: [...params, nowIso(), id],
  };
}

export function parseLimit(value: string | undefined, def = 100, max = 300): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.min(Math.floor(n), max);
}

/** Límite de peticiones guardado en la base de datos (funciona también sin servidor fijo). */
export async function rateLimit(c: AppContext, bucket: string, max: number, windowSec: number): Promise<void> {
  const db = c.get('db');
  const key = `${bucket}:${clientIp(c)}`;
  const now = new Date();
  const row = await db.get<{ count: number; reset_at: string }>('SELECT count, reset_at FROM rate_limits WHERE key = ?', [
    key,
  ]);
  if (!row || row.reset_at <= now.toISOString()) {
    const resetAt = new Date(now.getTime() + windowSec * 1000).toISOString();
    await db.run(
      'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
      [key, resetAt],
    );
    return;
  }
  if (Number(row.count) >= max) fail(429, 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.');
  await db.run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', [key]);
}

/** Verificación opcional de Cloudflare Turnstile (si TURNSTILE_SECRET está configurado). */
export async function verifyTurnstile(c: AppContext, token: string | undefined): Promise<void> {
  const secret = c.get('config').turnstileSecret;
  if (!secret) return;
  if (!token) fail(400, 'Completa la verificación anti-spam.');
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token as string);
  body.append('remoteip', clientIp(c));
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const data = (await res.json().catch(() => ({}))) as { success?: boolean };
  if (!data.success) fail(400, 'No se pudo verificar que eres una persona. Recarga la página e inténtalo otra vez.');
}

// Esquemas reutilizables
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+()\-.\s]{6,24}$/, 'Escribe un teléfono válido (solo números, espacios, +, - o paréntesis)');
export const latSchema = z.number().min(-90).max(90);
export const lngSchema = z.number().min(-180).max(180);
export const isoDateSchema = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida');
export const optionalText = (max: number) => z.string().trim().max(max).optional();
