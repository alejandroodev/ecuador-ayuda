// Voluntariado y centros de acopio.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext, AppEnv } from '../env.js';
import type { Row } from '../db/types.js';
import { CATEGORIES, POINT_STATUSES, POINT_TYPES } from '../../shared/constants.js';
import { isValidCanton } from '../../shared/territory.js';
import { getActor, requireStaff, requireUser } from '../access.js';
import { auditStmt } from '../domain.js';
import { fail, latSchema, lngSchema, newId, nowIso, optionalText, readJson, updateStmt } from '../http.js';
import { publicPoint } from '../privacy.js';

// ---------- Voluntariado ----------
export const volunteerRoutes = new Hono<AppEnv>();

const volunteerSchema = z.object({
  province_code: z.string().regex(/^\d{2}$/).or(z.literal('')).optional(),
  canton_code: z.string().regex(/^\d{4}$/).or(z.literal('')).optional(),
  availability: optionalText(200),
  skills: optionalText(300),
  has_vehicle: z.boolean().optional(),
  vehicle_type: optionalText(80),
  capacity_kg: z.number().int().min(0).max(100_000).nullable().optional(),
  active: z.boolean().optional(),
});

volunteerRoutes.get('/me', requireUser, async (c) => {
  const row = await c.get('db').get<Row>('SELECT * FROM volunteer_profiles WHERE user_id = ?', [c.get('user')!.id]);
  return c.json({ profile: row ? { ...row, has_vehicle: Number(row.has_vehicle) === 1, active: Number(row.active) === 1 } : null });
});

volunteerRoutes.put('/me', requireUser, async (c) => {
  const b = await readJson(c, volunteerSchema);
  if (b.canton_code && (!b.province_code || !isValidCanton(b.province_code, b.canton_code))) fail(400, 'El cantón no corresponde a la provincia.');
  const db = c.get('db');
  const user = c.get('user')!;
  const now = nowIso();
  await db.run(
    `INSERT INTO volunteer_profiles (user_id, province_code, canton_code, availability, skills, has_vehicle, vehicle_type, capacity_kg, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET province_code = excluded.province_code, canton_code = excluded.canton_code,
       availability = excluded.availability, skills = excluded.skills, has_vehicle = excluded.has_vehicle,
       vehicle_type = excluded.vehicle_type, capacity_kg = excluded.capacity_kg, active = excluded.active, updated_at = excluded.updated_at`,
    [
      user.id,
      b.province_code ?? '',
      b.canton_code ?? '',
      b.availability ?? '',
      b.skills ?? '',
      b.has_vehicle ? 1 : 0,
      b.vehicle_type ?? '',
      b.capacity_kg ?? null,
      b.active === false ? 0 : 1,
      now,
      now,
    ],
  );
  return c.json({ ok: true });
});

// Lista para coordinación (con teléfono para organizar los traslados).
volunteerRoutes.get('/', requireStaff, async (c) => {
  const province = c.req.query('province');
  const rows = await c.get('db').all<Row>(
    `SELECT v.*, u.name, u.phone, u.email FROM volunteer_profiles v JOIN users u ON u.id = v.user_id
     WHERE v.active = 1 AND u.active = 1 ${province ? 'AND v.province_code = ?' : ''} ORDER BY v.updated_at DESC LIMIT 300`,
    province ? [province] : [],
  );
  return c.json({ items: rows.map((r) => ({ ...r, has_vehicle: Number(r.has_vehicle) === 1 })) });
});

// ---------- Centros de acopio ----------
export const pointRoutes = new Hono<AppEnv>();

const pointFields = {
  name: z.string().trim().min(3).max(120),
  type: z.enum(POINT_TYPES),
  address: optionalText(200),
  province_code: z.string().regex(/^\d{2}$/),
  canton_code: z.string().regex(/^\d{4}$/),
  lat: latSchema,
  lng: lngSchema,
  schedule: optionalText(120),
  responsible: optionalText(120),
  contact: optionalText(120),
  accepts: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length).optional(),
  needs: optionalText(500),
  status: z.enum(POINT_STATUSES).optional(),
  org_id: z.string().max(64).nullable().optional(),
};

pointRoutes.get('/', async (c) => {
  const q = c.req.query();
  const where = ['p.active = 1'];
  const params: string[] = [];
  if (q.province) {
    where.push('p.province_code = ?');
    params.push(q.province);
  }
  if (q.type) {
    where.push('p.type = ?');
    params.push(q.type);
  }
  if (q.org) {
    where.push('p.org_id = ?');
    params.push(q.org);
  }
  const rows = await c
    .get('db')
    .all<Row>(`SELECT p.*, o.name AS org_name, ${INVENTORY_ID} FROM collection_points p LEFT JOIN organizations o ON o.id = p.org_id WHERE ${where.join(' AND ')} ORDER BY p.name LIMIT 1000`, params);
  return c.json({ items: rows.map(publicPoint) });
});

pointRoutes.get('/:id', async (c) => {
  const row = await c
    .get('db')
    .get<Row>(`SELECT p.*, o.name AS org_name, ${INVENTORY_ID} FROM collection_points p LEFT JOIN organizations o ON o.id = p.org_id WHERE p.id = ? AND p.active = 1`, [c.req.param('id')]);
  if (!row) fail(404, 'No encontramos ese centro.');
  return c.json(publicPoint(row!));
});

/** El inventario del centro, si lo tiene activado (es una donación permanente). */
const INVENTORY_ID = "(SELECT d.id FROM donations d WHERE d.point_id = p.id AND d.inventory = 1 AND d.status <> 'cancelada' AND d.hidden = 0) AS inventory_donation_id";

/** Coordinación o quien administra la organización dueña del centro. */
async function canManagePoint(c: AppContext, orgId: unknown) {
  const actor = await getActor(c);
  if (actor.isStaff) return actor;
  if (typeof orgId === 'string' && actor.orgs.get(orgId) === 'admin') return actor;
  return fail(403, 'Solo coordinación o la organización responsable pueden gestionar este centro.');
}

pointRoutes.post('/', requireUser, async (c) => {
  const b = await readJson(c, z.object(pointFields));
  if (!isValidCanton(b.province_code, b.canton_code)) fail(400, 'Elige una provincia y un cantón válidos.');
  const actor = await canManagePoint(c, b.org_id ?? null);
  const now = nowIso();
  const id = newId();
  await c.get('db').batch([
    {
      sql: `INSERT INTO collection_points (id, name, type, address, province_code, canton_code, lat, lng, schedule, responsible, contact, accepts, needs, status, org_id, active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      params: [
        id, b.name, b.type, b.address ?? '', b.province_code, b.canton_code, b.lat, b.lng, b.schedule ?? '', b.responsible ?? '',
        b.contact ?? '', (b.accepts ?? []).join(','), b.needs ?? '', b.status ?? 'abierto', b.org_id ?? null, now, now,
      ],
    },
    auditStmt(actor.user, 'Centro creado', 'point', id, b.name, now),
  ]);
  return c.json({ id }, 201);
});

pointRoutes.patch('/:id', requireUser, async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const row = await db.get<Row>('SELECT * FROM collection_points WHERE id = ?', [id]);
  if (!row) fail(404, 'No encontramos ese centro.');
  const actor = await canManagePoint(c, row!.org_id);
  const b = await readJson(c, z.object(Object.fromEntries(Object.entries(pointFields).map(([k, v]) => [k, v.optional()]))));
  const data = b as Record<string, unknown>;
  const prov = (data.province_code as string | undefined) ?? String(row!.province_code);
  const cant = (data.canton_code as string | undefined) ?? String(row!.canton_code);
  if (!isValidCanton(prov, cant)) fail(400, 'Elige una provincia y un cantón válidos.');
  if (data.org_id !== undefined && data.org_id !== row!.org_id && !actor.isStaff) fail(403, 'Solo coordinación puede cambiar la organización responsable.');
  if (Array.isArray(data.accepts)) data.accepts = (data.accepts as string[]).join(',');
  const upd = updateStmt('collection_points', id, data, Object.keys(pointFields));
  if (!upd) fail(400, 'No hay cambios.');
  await db.batch([upd!, auditStmt(actor.user, 'Centro editado', 'point', id)]);
  return c.json({ ok: true });
});

pointRoutes.delete('/:id', requireUser, async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const row = await db.get<Row>('SELECT * FROM collection_points WHERE id = ?', [id]);
  if (!row) fail(404, 'No encontramos ese centro.');
  const actor = await canManagePoint(c, row!.org_id);
  await db.batch([
    { sql: 'UPDATE collection_points SET active = 0, updated_at = ? WHERE id = ?', params: [nowIso(), id] },
    auditStmt(actor.user, 'Centro dado de baja', 'point', id, String(row!.name)),
  ]);
  return c.json({ ok: true });
});
