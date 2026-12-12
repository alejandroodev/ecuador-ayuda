import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { CATEGORIES, REQUEST_STATUSES, URGENCIES } from '../../shared/constants.js';
import { isStaff, requireRole } from '../auth.js';
import {
  fail,
  insertStmt,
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
import { publicRequest, staffRequest } from '../privacy.js';
import type { Row, SqlParam } from '../db/types.js';

const baseFields = {
  category: z.enum(CATEGORIES),
  title: z.string().trim().min(3).max(120),
  // Sin .default(): en Zod 4 los defaults se aplican incluso en .partial() y pisarían datos al editar.
  description: z.string().trim().max(1000).optional(),
  quantity: z.string().trim().max(120).optional(),
  people_count: z.number().int().min(1).max(100_000).nullable().optional(),
  urgency: z.enum(URGENCIES),
  zone: z.string().trim().min(2).max(120),
  lat: latSchema.nullable().optional(),
  lng: lngSchema.nullable().optional(),
  contact_name: z.string().trim().min(2).max(80),
  contact_phone: phoneSchema,
};

const createSchema = z.object({
  ...baseFields,
  website: z.string().optional(), // campo trampa (honeypot): las personas no lo ven
  turnstileToken: z.string().optional(),
});

const updateSchema = z
  .object({
    ...baseFields,
    status: z.enum(REQUEST_STATUSES),
    verified: z.boolean(),
    hidden: z.boolean(),
  })
  .partial();

const UPDATABLE = [...Object.keys(baseFields), 'status', 'verified', 'hidden'] as const;

export const URGENCY_ORDER_SQL =
  "CASE urgency WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END";

export const requestRoutes = new Hono<AppEnv>();

requestRoutes.get('/', async (c) => {
  const staff = isStaff(c);
  const { status, category, urgency, all } = c.req.query();
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (!(staff && all === '1')) where.push('hidden = 0');
  if (status && (REQUEST_STATUSES as readonly string[]).includes(status)) {
    where.push('status = ?');
    params.push(status);
  } else if (!status) {
    where.push("status IN ('abierto', 'en_proceso')");
  }
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    where.push('category = ?');
    params.push(category);
  }
  if (urgency && (URGENCIES as readonly string[]).includes(urgency)) {
    where.push('urgency = ?');
    params.push(urgency);
  }
  const sql = `SELECT * FROM help_requests ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY ${URGENCY_ORDER_SQL}, created_at DESC LIMIT ?`;
  const rows = await c.get('db').all<Row>(sql, [...params, parseLimit(c.req.query('limit'))]);
  return c.json({ items: rows.map(staff ? staffRequest : publicRequest) });
});

requestRoutes.get('/:id', async (c) => {
  const row = await c.get('db').get<Row>('SELECT * FROM help_requests WHERE id = ?', [c.req.param('id')]);
  const staff = isStaff(c);
  if (!row || (Number(row.hidden) === 1 && !staff)) fail(404, 'Pedido no encontrado.');
  return c.json(staff ? staffRequest(row!) : publicRequest(row!));
});

requestRoutes.post('/', async (c) => {
  const body = await readPublicForm(c, createSchema);
  // Si un bot rellenó el campo trampa, respondemos como si todo fuera bien pero no guardamos nada.
  if (!body) return c.json({ ok: true }, 201);
  if (!isStaff(c)) {
    await verifyTurnstile(c, body.turnstileToken);
    await rateLimit(c, 'new-request', 8, 60 * 60);
  }
  const now = nowIso();
  const row = {
    id: newId(),
    category: body.category,
    title: body.title,
    description: body.description ?? '',
    quantity: body.quantity ?? '',
    people_count: body.people_count ?? null,
    urgency: body.urgency,
    zone: body.zone,
    lat: body.lat ?? null,
    lng: body.lng ?? null,
    contact_name: body.contact_name,
    contact_phone: body.contact_phone,
    status: 'abierto',
    verified: isStaff(c) ? 1 : 0,
    hidden: 0,
    created_at: now,
    updated_at: now,
  };
  const { sql, params } = insertStmt('help_requests', row);
  await c.get('db').run(sql, params);
  return c.json(isStaff(c) ? staffRequest(row) : publicRequest(row), 201);
});

requestRoutes.patch('/:id', requireRole(), async (c) => {
  const id = c.req.param('id');
  const body = await readJson(c, updateSchema);
  const stmt = updateStmt('help_requests', id, body, UPDATABLE);
  if (!stmt) fail(400, 'No hay cambios.');
  const r = await c.get('db').run(stmt!.sql, stmt!.params);
  if (!r.changes) fail(404, 'Pedido no encontrado.');
  const row = await c.get('db').get<Row>('SELECT * FROM help_requests WHERE id = ?', [id]);
  return c.json(staffRequest(row!));
});
