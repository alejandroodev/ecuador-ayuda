// Llamados: mingas de limpieza, "se necesitan manos" y repartos de ayuda. Los hace cualquiera, con o sin
// cuenta. El punto de encuentro es un lugar público (escuela, parque, casa comunal) y se muestra exacto,
// como un centro de acopio, para que la gente llegue. "Voy" se cuenta por teléfono, sin pedir datos.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext, AppEnv } from '../env.js';
import type { Db, Row } from '../db/types.js';
import { BRING_ITEMS, CALL_KINDS, CATEGORIES } from '../../shared/constants.js';
import { getActor, newManageToken, ownsPub, sha256Hex } from '../access.js';
import { fail, isoDateSchema, latSchema, lngSchema, newId, nowIso, optionalText, phoneSchema, rateLimit, readJson, readPublicForm, verifyTurnstile } from '../http.js';
import { checkPlace } from './publications.js';

const HOUR = 3600_000;
/** Cuánto sigue visible un llamado sin hora de fin, desde que empieza. */
const DEFAULT_LENGTH_H = 12;
const MAX_AHEAD_DAYS = 60;

const list = (v: unknown, allowed: readonly string[]) =>
  String(v ?? '')
    .split(',')
    .filter((x) => allowed.includes(x));

/** Lo público de un llamado. El teléfono solo está si quien convoca lo escribió para publicarlo. */
export function publicCall(r: Row, going: number) {
  return {
    id: String(r.id),
    kind: String(r.kind),
    title: String(r.title),
    description: String(r.description ?? ''),
    province_code: String(r.province_code),
    canton_code: String(r.canton_code),
    locality: String(r.locality ?? ''),
    meeting_point: String(r.meeting_point ?? ''),
    lat: Number(r.lat),
    lng: Number(r.lng),
    starts_at: String(r.starts_at),
    ends_at: r.ends_at ? String(r.ends_at) : null,
    people_needed: r.people_needed == null ? null : Number(r.people_needed),
    going,
    bring: list(r.bring, BRING_ITEMS),
    categories: list(r.categories, CATEGORIES),
    for_whom: String(r.for_whom ?? ''),
    by_label: String(r.by_label ?? ''),
    contact_phone: String(r.contact_phone ?? ''),
    status: String(r.status),
    status_note: String(r.status_note ?? ''),
  };
}

async function goingCounts(db: Db, ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const rows = await db.all<Row>(
    `SELECT call_id, CAST(SUM(people) AS INTEGER) AS n FROM call_rsvps WHERE call_id IN (${ids.map(() => '?').join(', ')}) GROUP BY call_id`,
    ids,
  );
  for (const r of rows) out.set(String(r.call_id), Number(r.n ?? 0));
  return out;
}

/** Llamados vigentes (que no terminaron), los más próximos primero. */
export async function upcomingCalls(
  db: Db,
  opts: { province?: string; canton?: string; kind?: string; includeCancelled?: boolean; limit?: number } = {},
) {
  const where = ['hidden = 0', 'visible_until > ?'];
  const params: (string | number)[] = [nowIso()];
  if (opts.province && /^\d{2}$/.test(opts.province)) {
    where.push('province_code = ?');
    params.push(opts.province);
  }
  if (opts.canton && /^\d{4}$/.test(opts.canton)) {
    where.push('canton_code = ?');
    params.push(opts.canton);
  }
  if (opts.kind && (CALL_KINDS as readonly string[]).includes(opts.kind)) {
    where.push('kind = ?');
    params.push(opts.kind);
  }
  if (!opts.includeCancelled) where.push("status <> 'cancelado'");
  params.push(Math.min(opts.limit ?? 100, 300));
  const rows = await db.all<Row>(`SELECT * FROM calls WHERE ${where.join(' AND ')} ORDER BY starts_at LIMIT ?`, params);
  const going = await goingCounts(
    db,
    rows.map((r) => String(r.id)),
  );
  return rows.map((r) => publicCall(r, going.get(String(r.id)) ?? 0));
}

export const callRoutes = new Hono<AppEnv>();

const createSchema = z.object({
  kind: z.enum(CALL_KINDS),
  title: z.string().trim().min(5, 'Escribe un título de al menos 5 letras.').max(120),
  description: optionalText(1000),
  province_code: z.string().regex(/^\d{2}$/),
  canton_code: z.string().regex(/^\d{4}$/),
  locality: optionalText(120),
  meeting_point: z.string().trim().min(3, 'Escribe el punto de encuentro.').max(200),
  lat: latSchema,
  lng: lngSchema,
  starts_at: isoDateSchema,
  ends_at: isoDateSchema.nullable().optional(),
  people_needed: z.number().int('Usa números enteros').min(1, 'Mínimo 1').max(10_000).nullable().optional(),
  bring: z.array(z.enum(BRING_ITEMS)).max(BRING_ITEMS.length).optional(),
  categories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional(),
  for_whom: optionalText(200),
  by_label: optionalText(80),
  contact_phone: phoneSchema.or(z.literal('')).optional(),
  turnstile_token: z.string().max(4096).optional(),
});

callRoutes.post('/', async (c) => {
  await rateLimit(c, 'llamado', 10, 3600);
  const b = await readPublicForm(c, createSchema);
  if (!b) return c.json({ id: newId() }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  checkPlace(b);
  const start = Date.parse(b.starts_at);
  const end = b.ends_at ? Date.parse(b.ends_at) : null;
  const now = Date.now();
  if (start < now - DEFAULT_LENGTH_H * HOUR) fail(400, 'La fecha ya pasó. Revisa el día y la hora.');
  if (start > now + MAX_AHEAD_DAYS * 24 * HOUR) fail(400, `Los llamados se publican hasta ${MAX_AHEAD_DAYS} días antes.`);
  if (end !== null && end <= start) fail(400, 'La hora de fin tiene que ser después de la de inicio.');
  if (end !== null && end > start + 3 * 24 * HOUR) fail(400, 'Un llamado dura como máximo 3 días. Si es más largo, haz otro.');
  if (b.kind === 'reparto' && !b.categories?.length) fail(400, 'Elige qué se reparte.');
  const db = c.get('db');
  const actor = await getActor(c);
  const id = newId();
  const ts = nowIso();
  const token = actor.user ? null : newManageToken();
  const isReparto = b.kind === 'reparto';
  await db.run(
    `INSERT INTO calls (id, kind, title, description, province_code, canton_code, locality, meeting_point, lat, lng, starts_at, ends_at, visible_until,
       people_needed, bring, categories, for_whom, by_label, contact_phone, status, owner_user_id, manage_token_hash, hidden, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abierto', ?, ?, 0, ?, ?)`,
    [
      id,
      b.kind,
      b.title,
      b.description ?? '',
      b.province_code,
      b.canton_code,
      b.locality ?? '',
      b.meeting_point,
      b.lat,
      b.lng,
      new Date(start).toISOString(),
      end === null ? null : new Date(end).toISOString(),
      new Date(end ?? start + DEFAULT_LENGTH_H * HOUR).toISOString(),
      isReparto ? null : (b.people_needed ?? null),
      isReparto ? '' : [...new Set(b.bring ?? [])].join(','),
      isReparto ? [...new Set(b.categories ?? [])].join(',') : '',
      isReparto ? (b.for_whom ?? '') : '',
      b.by_label ?? '',
      b.contact_phone ?? '',
      actor.user?.id ?? null,
      token ? await sha256Hex(token) : null,
      ts,
      ts,
    ],
  );
  return c.json({ id, manage_token: token }, 201);
});

callRoutes.get('/', async (c) => {
  const q = c.req.query();
  const items = await upcomingCalls(c.get('db'), {
    province: q.province,
    canton: q.canton,
    kind: q.kind,
    includeCancelled: q.cancelled === '1',
    limit: q.limit ? Number(q.limit) || 100 : 100,
  });
  return c.json({ items });
});

async function loadCall(c: AppContext) {
  const db = c.get('db');
  const actor = await getActor(c);
  const r = await db.get<Row>('SELECT * FROM calls WHERE id = ?', [c.req.param('id') ?? '']);
  const own = ownsPub(actor, r);
  if (!r || (Number(r.hidden) === 1 && !own && !actor.isStaff)) fail(404, 'No encontramos ese llamado. Puede que lo hayan quitado.');
  return { db, actor, r: r!, own };
}

callRoutes.get('/:id', async (c) => {
  const { db, actor, r, own } = await loadCall(c);
  const going = (await goingCounts(db, [String(r.id)])).get(String(r.id)) ?? 0;
  return c.json({
    ...publicCall(r, going),
    ended: Date.parse(String(r.visible_until)) <= Date.now(),
    hidden: Number(r.hidden) === 1,
    created_at: r.created_at,
    can_manage: own || actor.isStaff,
  });
});

// "Voy": un registro por teléfono (una clave al azar que guarda el teléfono), con cuántos van.
const deviceSchema = z.string().min(16).max(80);

callRoutes.post('/:id/going', async (c) => {
  await rateLimit(c, 'voy', 60, 3600);
  const b = await readJson(c, z.object({ device: deviceSchema, people: z.number().int().min(1, 'Mínimo 1').max(30, 'Máximo 30 por teléfono') }));
  const { db, r } = await loadCall(c);
  if (r.status === 'cancelado') fail(409, 'Este llamado se canceló.');
  if (Date.parse(String(r.visible_until)) <= Date.now()) fail(409, 'Este llamado ya terminó.');
  if (r.kind === 'reparto') fail(409, 'En un reparto no hace falta avisar que vas.');
  const ts = nowIso();
  await db.run(
    `INSERT INTO call_rsvps (call_id, device_hash, people, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (call_id, device_hash) DO UPDATE SET people = excluded.people, updated_at = excluded.updated_at`,
    [String(r.id), await sha256Hex(b.device), b.people, ts, ts],
  );
  return c.json({ going: (await goingCounts(db, [String(r.id)])).get(String(r.id)) ?? 0 });
});

callRoutes.post('/:id/not-going', async (c) => {
  await rateLimit(c, 'voy', 60, 3600);
  const b = await readJson(c, z.object({ device: deviceSchema }));
  const { db, r } = await loadCall(c);
  await db.run('DELETE FROM call_rsvps WHERE call_id = ? AND device_hash = ?', [String(r.id), await sha256Hex(b.device)]);
  return c.json({ going: (await goingCounts(db, [String(r.id)])).get(String(r.id)) ?? 0 });
});

// Quien convoca: "ya hay suficiente gente", reabrir o cancelar (con el motivo, que se muestra).
callRoutes.post('/:id/status', async (c) => {
  const b = await readJson(c, z.object({ status: z.enum(['abierto', 'completo', 'cancelado']), note: optionalText(200) }));
  const { db, r, own, actor } = await loadCall(c);
  if (!own && !actor.isStaff) fail(403, 'Solo quien hizo el llamado puede cambiarlo.');
  if (r.status === 'cancelado') fail(409, 'Este llamado ya se canceló.');
  if (b.status === 'cancelado' && !b.note) fail(400, 'Cuenta brevemente por qué se cancela: lo verán quienes pensaban ir.');
  await db.run('UPDATE calls SET status = ?, status_note = ?, updated_at = ? WHERE id = ?', [b.status, b.note ?? '', nowIso(), String(r.id)]);
  return c.json({ ok: true });
});
