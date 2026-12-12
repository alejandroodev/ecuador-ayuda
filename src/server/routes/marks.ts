// Marcas de entrega: "aquí ya se entregó ayuda". Las deja cualquiera, con o sin cuenta, aunque la entrega
// no se haya coordinado en la plataforma; las entregas que quien recibe confirmó aquí aparecen solas.
// Sirven para que otros vean qué barrios ya recibieron y vayan a los que todavía no.
// En público se ve la zona aproximada (~1 km), nunca el punto exacto.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import type { Db, Row } from '../db/types.js';
import { CATEGORIES } from '../../shared/constants.js';
import { getActor, newManageToken, ownsPub, sha256Hex } from '../access.js';
import { fail, latSchema, lngSchema, marks, newId, nowIso, optionalText, rateLimit, readPublicForm, verifyTurnstile } from '../http.js';
import { placeOf } from '../privacy.js';
import { checkPlace } from './publications.js';

export const PEOPLE_UNITS = ['familias', 'personas'] as const;
/** Hasta cuántos días atrás se puede marcar una entrega, y cuánto se muestra por defecto. */
export const MARK_MAX_AGE_DAYS = 60;
export const GIVEN_DEFAULT_DAYS = 30;

/** Fecha de hoy en Ecuador continental (UTC−5), como AAAA-MM-DD. */
export const todayEc = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Fecha en Ecuador de un instante ISO. */
const dayEc = (iso: string) => new Date(Date.parse(iso) - 5 * 3600_000).toISOString().slice(0, 10);

const splitCats = (v: unknown) =>
  String(v ?? '')
    .split(',')
    .filter((c) => (CATEGORIES as readonly string[]).includes(c));

export interface Given {
  id: string;
  /** marca: la dejó alguien a mano; entrega: la confirmó quien recibió una entrega de la plataforma. */
  source: 'marca' | 'entrega';
  lat: number;
  lng: number;
  approx: boolean;
  province_code: string;
  canton_code: string;
  locality: string;
  categories: string[];
  people_count: number | null;
  people_unit: string;
  delivered_on: string;
  by_label: string;
  need_id: string | null;
}

/** Lo entregado en una zona y un periodo: marcas a mano y entregas confirmadas, lo más reciente primero. */
export async function givenItems(db: Db, opts: { province?: string; canton?: string; days?: number; category?: string; limit?: number }): Promise<Given[]> {
  const days = Math.min(Math.max(Math.trunc(opts.days ?? GIVEN_DEFAULT_DAYS), 1), 90);
  const since = shiftDay(todayEc(), -days);
  const limit = Math.min(opts.limit ?? 500, 1000);
  const zone: string[] = [];
  const zoneParams: string[] = [];
  if (opts.province && /^\d{2}$/.test(opts.province)) {
    zone.push('province_code = ?');
    zoneParams.push(opts.province);
  }
  if (opts.canton && /^\d{4}$/.test(opts.canton)) {
    zone.push('canton_code = ?');
    zoneParams.push(opts.canton);
  }
  const and = (prefix: string) => zone.map((z) => ` AND ${prefix}.${z}`).join('');
  const [markRows, delRows] = await Promise.all([
    db.all<Row>(`SELECT * FROM aid_marks m WHERE m.hidden = 0 AND m.delivered_on >= ?${and('m')} ORDER BY m.delivered_on DESC, m.created_at DESC LIMIT ?`, [
      since,
      ...zoneParams,
      limit,
    ]),
    db.all<Row>(
      `SELECT d.id, d.received_at, n.id AS need_id, n.lat, n.lng, n.province_code, n.canton_code, n.locality
       FROM deliveries d JOIN needs n ON n.id = d.need_id
       WHERE d.status IN ('recibida', 'recibida_parcial') AND d.received_at >= ? AND n.hidden = 0${and('n')}
       ORDER BY d.received_at DESC LIMIT ?`,
      [`${since}T05:00:00.000Z`, ...zoneParams, limit],
    ),
  ]);
  // Qué llegó en cada entrega: las categorías de lo recibido.
  const cats = new Map<string, Set<string>>();
  if (delRows.length) {
    const rows = await db.all<Row>(
      `SELECT l.delivery_id, ni.category FROM delivery_lines l JOIN commitments c ON c.id = l.commitment_id JOIN need_items ni ON ni.id = c.need_item_id
       WHERE l.qty_received > 0 AND l.delivery_id IN (${marks(delRows.length)})`,
      delRows.map((r) => String(r.id)),
    );
    for (const r of rows) {
      const k = String(r.delivery_id);
      if (!cats.has(k)) cats.set(k, new Set());
      cats.get(k)!.add(String(r.category));
    }
  }
  const out: Given[] = [];
  for (const r of markRows) {
    const pl = placeOf(r);
    if (!pl) continue;
    out.push({
      id: String(r.id),
      source: 'marca',
      ...pl,
      province_code: String(r.province_code),
      canton_code: String(r.canton_code),
      locality: String(r.locality ?? ''),
      categories: splitCats(r.categories),
      people_count: r.people_count == null ? null : Number(r.people_count),
      people_unit: String(r.people_unit || 'familias'),
      delivered_on: String(r.delivered_on),
      by_label: String(r.by_label ?? ''),
      need_id: null,
    });
  }
  for (const r of delRows) {
    // Se dibuja donde la necesidad (la misma zona aproximada que ya es pública).
    const pl = placeOf({ ...r, id: r.need_id });
    if (!pl) continue;
    out.push({
      id: String(r.id),
      source: 'entrega',
      ...pl,
      province_code: String(r.province_code),
      canton_code: String(r.canton_code),
      locality: String(r.locality ?? ''),
      categories: [...(cats.get(String(r.id)) ?? [])],
      people_count: null,
      people_unit: 'familias',
      delivered_on: dayEc(String(r.received_at)),
      by_label: '',
      need_id: String(r.need_id),
    });
  }
  const filtered = opts.category ? out.filter((g) => g.categories.includes(opts.category!)) : out;
  return filtered.sort((a, b) => b.delivered_on.localeCompare(a.delivered_on)).slice(0, limit);
}

export const markRoutes = new Hono<AppEnv>();

const createSchema = z.object({
  province_code: z.string().regex(/^\d{2}$/),
  canton_code: z.string().regex(/^\d{4}$/),
  locality: optionalText(120),
  lat: latSchema,
  lng: lngSchema,
  categories: z.array(z.enum(CATEGORIES)).min(1, 'Elige qué se entregó.').max(CATEGORIES.length),
  people_count: z.number().int('Usa números enteros').min(1, 'Mínimo 1').max(100_000).nullable().optional(),
  people_unit: z.enum(PEOPLE_UNITS).optional(),
  delivered_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
  note: optionalText(300),
  by_label: optionalText(80),
  turnstile_token: z.string().max(4096).optional(),
});

markRoutes.post('/', async (c) => {
  await rateLimit(c, 'marcar', 30, 3600);
  const b = await readPublicForm(c, createSchema);
  if (!b) return c.json({ id: newId() }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  checkPlace(b);
  const today = todayEc();
  // Un día de margen por si el teléfono está en otra zona horaria.
  if (b.delivered_on > shiftDay(today, 1)) fail(400, 'La fecha de la entrega no puede ser futura.');
  if (b.delivered_on < shiftDay(today, -MARK_MAX_AGE_DAYS)) fail(400, `Solo se marcan entregas de los últimos ${MARK_MAX_AGE_DAYS} días.`);
  const db = c.get('db');
  const actor = await getActor(c);
  const id = newId();
  const now = nowIso();
  const token = actor.user ? null : newManageToken();
  await db.run(
    `INSERT INTO aid_marks (id, province_code, canton_code, locality, lat, lng, categories, people_count, people_unit, note, by_label, delivered_on,
       owner_user_id, manage_token_hash, hidden, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id,
      b.province_code,
      b.canton_code,
      b.locality ?? '',
      b.lat,
      b.lng,
      [...new Set(b.categories)].join(','),
      b.people_count ?? null,
      b.people_unit ?? 'familias',
      b.note ?? '',
      b.by_label ?? '',
      b.delivered_on > today ? today : b.delivered_on,
      actor.user?.id ?? null,
      token ? await sha256Hex(token) : null,
      now,
      now,
    ],
  );
  return c.json({ id, manage_token: token }, 201);
});

markRoutes.get('/', async (c) => {
  const q = c.req.query();
  const items = await givenItems(c.get('db'), { province: q.province, canton: q.canton, days: q.days ? Number(q.days) : undefined, category: q.category, limit: 200 });
  return c.json({ items });
});

markRoutes.get('/:id', async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const r = await db.get<Row>('SELECT * FROM aid_marks WHERE id = ?', [c.req.param('id')]);
  const own = ownsPub(actor, r);
  if (!r || (Number(r.hidden) === 1 && !own && !actor.isStaff)) fail(404, 'No encontramos esa marca. Puede que la hayan quitado.');
  const pl = placeOf(r!)!;
  const photos = await db.all<{ id: string }>("SELECT id FROM files WHERE entity_type = 'mark' AND entity_id = ? AND visibility = 'publica' ORDER BY created_at", [String(r!.id)]);
  return c.json({
    id: r!.id,
    ...pl,
    province_code: r!.province_code,
    canton_code: r!.canton_code,
    locality: r!.locality,
    categories: splitCats(r!.categories),
    people_count: r!.people_count == null ? null : Number(r!.people_count),
    people_unit: r!.people_unit,
    delivered_on: r!.delivered_on,
    note: r!.note,
    by_label: r!.by_label,
    hidden: Number(r!.hidden) === 1,
    photos: photos.map((p) => p.id),
    created_at: r!.created_at,
    can_manage: own || actor.isStaff,
  });
});

// Quitar del mapa: quien la dejó (o coordinación). Queda oculta, no se borra el registro.
markRoutes.delete('/:id', async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const r = await db.get<Row>('SELECT * FROM aid_marks WHERE id = ?', [c.req.param('id')]);
  if (!r) fail(404, 'No encontramos esa marca.');
  if (!ownsPub(actor, r) && !actor.isStaff) fail(403, 'Solo quien dejó la marca puede quitarla.');
  await db.run('UPDATE aid_marks SET hidden = 1, updated_at = ? WHERE id = ?', [nowIso(), String(r!.id)]);
  return c.json({ ok: true });
});
