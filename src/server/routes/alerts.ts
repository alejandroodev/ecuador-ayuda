import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { ALERT_KINDS, ALERT_LEVELS } from '../../shared/constants.js';
import { isStaff, requireRole } from '../auth.js';
import { fail, insertStmt, isoDateSchema, latSchema, lngSchema, newId, nowIso, readJson, updateStmt } from '../http.js';
import { toAlert } from '../privacy.js';
import type { Row } from '../db/types.js';

// Sin .default(): en Zod 4 los defaults se aplican incluso en .partial() y pisarían datos al editar.
const fields = {
  kind: z.enum(ALERT_KINDS),
  level: z.enum(ALERT_LEVELS),
  title: z.string().trim().min(3).max(140),
  message: z.string().trim().max(2000).optional(),
  zone: z.string().trim().max(120).optional(),
  lat: latSchema.nullable().optional(),
  lng: lngSchema.nullable().optional(),
  radius_km: z.number().positive().max(2000).nullable().optional(),
  starts_at: isoDateSchema.nullable().optional(),
  expires_at: isoDateSchema.nullable().optional(),
  active: z.boolean().optional(),
};

const createSchema = z.object(fields);
const updateSchema = z.object(fields).partial();
const UPDATABLE = Object.keys(fields);

const normDate = (v: string | null | undefined) => (v ? new Date(v).toISOString() : v);

export const alertRoutes = new Hono<AppEnv>();

/** Alertas vigentes (o todas, para el panel con ?all=1). */
alertRoutes.get('/', async (c) => {
  const db = c.get('db');
  if (isStaff(c) && c.req.query('all') === '1') {
    const rows = await db.all<Row>('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 300');
    return c.json({ items: rows.map(toAlert) });
  }
  const now = nowIso();
  const rows = await db.all<Row>(
    `SELECT * FROM alerts
     WHERE active = 1 AND (starts_at IS NULL OR starts_at <= ?) AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC LIMIT 200`,
    [now, now],
  );
  return c.json({ items: rows.map(toAlert) });
});

alertRoutes.post('/', requireRole(), async (c) => {
  const b = await readJson(c, createSchema);
  if ((b.lat == null) !== (b.lng == null)) fail(400, 'Indica latitud y longitud juntas, o ninguna.');
  const now = nowIso();
  const row = {
    id: newId(),
    kind: b.kind,
    level: b.kind === 'ayuda' ? 'info' : b.level,
    title: b.title,
    message: b.message ?? '',
    zone: b.zone ?? '',
    lat: b.lat ?? null,
    lng: b.lng ?? null,
    radius_km: b.radius_km ?? null,
    starts_at: normDate(b.starts_at) ?? null,
    expires_at: normDate(b.expires_at) ?? null,
    active: b.active === false ? 0 : 1,
    created_by: c.get('user')!.id,
    created_at: now,
    updated_at: now,
  };
  const { sql, params } = insertStmt('alerts', row);
  await c.get('db').run(sql, params);
  return c.json(toAlert(row), 201);
});

alertRoutes.patch('/:id', requireRole(), async (c) => {
  const id = c.req.param('id');
  const b = await readJson(c, updateSchema);
  const data = { ...b, starts_at: normDate(b.starts_at), expires_at: normDate(b.expires_at) };
  const stmt = updateStmt('alerts', id, data, UPDATABLE);
  if (!stmt) fail(400, 'No hay cambios.');
  const r = await c.get('db').run(stmt!.sql, stmt!.params);
  if (!r.changes) fail(404, 'Alerta no encontrada.');
  const row = await c.get('db').get<Row>('SELECT * FROM alerts WHERE id = ?', [id]);
  return c.json(toAlert(row!));
});

alertRoutes.delete('/:id', requireRole(), async (c) => {
  const r = await c.get('db').run('DELETE FROM alerts WHERE id = ?', [c.req.param('id')]);
  if (!r.changes) fail(404, 'Alerta no encontrada.');
  return c.json({ ok: true });
});
