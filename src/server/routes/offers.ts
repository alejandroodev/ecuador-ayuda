import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { CATEGORIES, OFFER_STATUSES } from '../../shared/constants.js';
import { isStaff, requireRole } from '../auth.js';
import {
  fail,
  insertStmt,
  isoDateSchema,
  latSchema,
  lngSchema,
  newId,
  nowIso,
  parseLimit,
  phoneSchema,
  rateLimit,
  readJson,
  readPublicForm,
  updateStmt,
  verifyTurnstile,
} from '../http.js';
import { publicOffer, staffOffer } from '../privacy.js';
import type { Db, Row, SqlParam } from '../db/types.js';

const baseFields = {
  category: z.enum(CATEGORIES),
  title: z.string().trim().min(3).max(120),
  // Sin .default(): en Zod 4 los defaults se aplican incluso en .partial() y pisarían datos al editar.
  description: z.string().trim().max(1000).optional(),
  quantity: z.string().trim().max(120).optional(),
  donor_name: z.string().trim().min(2).max(80),
  donor_phone: phoneSchema,
  zone: z.string().trim().min(2).max(120),
  lat: latSchema.nullable().optional(),
  lng: lngSchema.nullable().optional(),
  available_until: isoDateSchema.nullable().optional(),
  request_id: z.string().uuid().nullable().optional(),
};

const createSchema = z.object({
  ...baseFields,
  website: z.string().optional(),
  turnstileToken: z.string().optional(),
});

const updateSchema = z
  .object({
    ...baseFields,
    status: z.enum(OFFER_STATUSES),
    verified: z.boolean(),
    hidden: z.boolean(),
  })
  .partial();

const UPDATABLE = [...Object.keys(baseFields), 'status', 'verified', 'hidden'] as const;

async function assertRequestExists(db: Db, id: string | null | undefined) {
  if (!id) return;
  const r = await db.get('SELECT id FROM help_requests WHERE id = ? AND hidden = 0', [id]);
  if (!r) fail(400, 'El pedido de ayuda indicado no existe.');
}

export const offerRoutes = new Hono<AppEnv>();

offerRoutes.get('/', async (c) => {
  const staff = isStaff(c);
  const { status, category, request_id: requestId, all } = c.req.query();
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (!(staff && all === '1')) where.push('hidden = 0');
  if (status && (OFFER_STATUSES as readonly string[]).includes(status)) {
    where.push('status = ?');
    params.push(status);
  } else if (!status) {
    where.push("status IN ('disponible', 'asignada')");
  }
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    where.push('category = ?');
    params.push(category);
  }
  if (requestId) {
    where.push('request_id = ?');
    params.push(requestId);
  }
  const sql = `SELECT * FROM donation_offers ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC LIMIT ?`;
  const rows = await c.get('db').all<Row>(sql, [...params, parseLimit(c.req.query('limit'))]);
  return c.json({ items: rows.map(staff ? staffOffer : publicOffer) });
});

offerRoutes.get('/:id', async (c) => {
  const row = await c.get('db').get<Row>('SELECT * FROM donation_offers WHERE id = ?', [c.req.param('id')]);
  const staff = isStaff(c);
  if (!row || (Number(row.hidden) === 1 && !staff)) fail(404, 'Donación no encontrada.');
  return c.json(staff ? staffOffer(row!) : publicOffer(row!));
});

offerRoutes.post('/', async (c) => {
  const body = await readPublicForm(c, createSchema);
  if (!body) return c.json({ ok: true }, 201); // campo trampa rellenado: se ignora
  if (!isStaff(c)) {
    await verifyTurnstile(c, body.turnstileToken);
    await rateLimit(c, 'new-offer', 8, 60 * 60);
  }
  await assertRequestExists(c.get('db'), body.request_id);
  const now = nowIso();
  const row = {
    id: newId(),
    category: body.category,
    title: body.title,
    description: body.description ?? '',
    quantity: body.quantity ?? '',
    donor_name: body.donor_name,
    donor_phone: body.donor_phone,
    zone: body.zone,
    lat: body.lat ?? null,
    lng: body.lng ?? null,
    available_until: body.available_until ?? null,
    request_id: body.request_id ?? null,
    status: 'disponible',
    verified: isStaff(c) ? 1 : 0,
    hidden: 0,
    created_at: now,
    updated_at: now,
  };
  const { sql, params } = insertStmt('donation_offers', row);
  await c.get('db').run(sql, params);
  return c.json(isStaff(c) ? staffOffer(row) : publicOffer(row), 201);
});

offerRoutes.patch('/:id', requireRole(), async (c) => {
  const id = c.req.param('id');
  const body = await readJson(c, updateSchema);
  await assertRequestExists(c.get('db'), body.request_id);
  const stmt = updateStmt('donation_offers', id, body, UPDATABLE);
  if (!stmt) fail(400, 'No hay cambios.');
  const r = await c.get('db').run(stmt!.sql, stmt!.params);
  if (!r.changes) fail(404, 'Donación no encontrada.');
  const row = await c.get('db').get<Row>('SELECT * FROM donation_offers WHERE id = ?', [id]);
  return c.json(staffOffer(row!));
});
