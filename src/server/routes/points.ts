import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { POINT_TYPES } from '../../shared/constants.js';
import { isStaff, requireRole } from '../auth.js';
import { fail, insertStmt, latSchema, lngSchema, newId, nowIso, readJson, updateStmt } from '../http.js';
import { toPoint } from '../privacy.js';
import type { Row } from '../db/types.js';

// Sin .default(): en Zod 4 los defaults se aplican incluso en .partial() y pisarían datos al editar.
const fields = {
  name: z.string().trim().min(2).max(120),
  type: z.enum(POINT_TYPES),
  address: z.string().trim().max(200).optional(),
  zone: z.string().trim().max(120).optional(),
  lat: latSchema,
  lng: lngSchema,
  schedule: z.string().trim().max(160).optional(),
  contact: z.string().trim().max(160).optional(),
  needs: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
};

const createSchema = z.object(fields);
const updateSchema = z.object(fields).partial();
const UPDATABLE = Object.keys(fields);

export const pointRoutes = new Hono<AppEnv>();

pointRoutes.get('/', async (c) => {
  const all = isStaff(c) && c.req.query('all') === '1';
  const rows = await c
    .get('db')
    .all<Row>(`SELECT * FROM collection_points ${all ? '' : 'WHERE active = 1'} ORDER BY name LIMIT 500`);
  return c.json({ items: rows.map(toPoint) });
});

pointRoutes.post('/', requireRole(), async (c) => {
  const b = await readJson(c, createSchema);
  const now = nowIso();
  const row = {
    id: newId(),
    name: b.name,
    type: b.type,
    address: b.address ?? '',
    zone: b.zone ?? '',
    lat: b.lat,
    lng: b.lng,
    schedule: b.schedule ?? '',
    contact: b.contact ?? '',
    needs: b.needs ?? '',
    active: b.active === false ? 0 : 1,
    created_at: now,
    updated_at: now,
  };
  const { sql, params } = insertStmt('collection_points', row);
  await c.get('db').run(sql, params);
  return c.json(toPoint(row), 201);
});

pointRoutes.patch('/:id', requireRole(), async (c) => {
  const id = c.req.param('id');
  const body = await readJson(c, updateSchema);
  const stmt = updateStmt('collection_points', id, body, UPDATABLE);
  if (!stmt) fail(400, 'No hay cambios.');
  const r = await c.get('db').run(stmt!.sql, stmt!.params);
  if (!r.changes) fail(404, 'Punto no encontrado.');
  const row = await c.get('db').get<Row>('SELECT * FROM collection_points WHERE id = ?', [id]);
  return c.json(toPoint(row!));
});

pointRoutes.delete('/:id', requireRole(), async (c) => {
  const r = await c.get('db').run('DELETE FROM collection_points WHERE id = ?', [c.req.param('id')]);
  if (!r.changes) fail(404, 'Punto no encontrado.');
  return c.json({ ok: true });
});
