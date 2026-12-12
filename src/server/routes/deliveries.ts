import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { DELIVERY_STATUSES, type DeliveryStatus } from '../../shared/constants.js';
import { requireRole } from '../auth.js';
import { fail, newId, nowIso, parseLimit, readJson } from '../http.js';
import type { Db, Row, Statement } from '../db/types.js';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sin 0/O, 1/I/L

export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `ENT-${Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`;
}

const createSchema = z.object({
  request_id: z.string().uuid().nullable().optional(),
  offer_id: z.string().uuid().nullable().optional(),
  point_id: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(500).optional(),
  responsible: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const updateSchema = z.object({
  status: z.enum(DELIVERY_STATUSES).optional(),
  note: z.string().trim().max(500).optional(),
  description: z.string().trim().max(500).optional(),
  responsible: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  point_id: z.string().uuid().nullable().optional(),
});

/** Cambios de estado en el pedido y la oferta vinculados cuando cambia la entrega. */
function sideEffects(status: DeliveryStatus, d: { request_id: unknown; offer_id: unknown }, now: string): Statement[] {
  const out: Statement[] = [];
  const req = (s: string) =>
    d.request_id && out.push({ sql: 'UPDATE help_requests SET status = ?, updated_at = ? WHERE id = ?', params: [s, now, d.request_id as string] });
  const off = (s: string) =>
    d.offer_id && out.push({ sql: 'UPDATE donation_offers SET status = ?, updated_at = ? WHERE id = ?', params: [s, now, d.offer_id as string] });
  if (status === 'pendiente' || status === 'en_camino') {
    req('en_proceso');
    off('asignada');
  } else if (status === 'entregado') {
    req('atendido');
    off('entregada');
  } else if (status === 'cancelado') {
    req('abierto');
    off('disponible');
  }
  return out;
}

const LIST_SQL = `SELECT d.*, r.title AS request_title, r.zone AS request_zone, r.category AS request_category,
    r.contact_name AS request_contact_name, r.contact_phone AS request_contact_phone,
    o.title AS offer_title, o.donor_name AS offer_donor_name, o.donor_phone AS offer_donor_phone,
    p.name AS point_name
  FROM deliveries d
  LEFT JOIN help_requests r ON r.id = d.request_id
  LEFT JOIN donation_offers o ON o.id = d.offer_id
  LEFT JOIN collection_points p ON p.id = d.point_id`;

async function loadDelivery(db: Db, id: string) {
  const row = await db.get<Row>(`${LIST_SQL} WHERE d.id = ?`, [id]);
  if (!row) return null;
  const events = await db.all<Row>(
    'SELECT status, note, created_at FROM delivery_events WHERE delivery_id = ? ORDER BY created_at, id',
    [id],
  );
  return { ...row, events };
}

async function assertExists(db: Db, table: string, id: string | null | undefined, label: string) {
  if (!id) return;
  if (!(await db.get(`SELECT id FROM ${table} WHERE id = ?`, [id]))) fail(400, `${label} no existe.`);
}

export const deliveryRoutes = new Hono<AppEnv>();
deliveryRoutes.use('*', requireRole());

deliveryRoutes.get('/', async (c) => {
  const status = c.req.query('status');
  const params: (string | number)[] = [];
  let where = '';
  if (status && (DELIVERY_STATUSES as readonly string[]).includes(status)) {
    where = 'WHERE d.status = ?';
    params.push(status);
  }
  const rows = await c
    .get('db')
    .all<Row>(`${LIST_SQL} ${where} ORDER BY d.updated_at DESC LIMIT ?`, [...params, parseLimit(c.req.query('limit'))]);
  return c.json({ items: rows });
});

deliveryRoutes.get('/:id', async (c) => {
  const d = await loadDelivery(c.get('db'), c.req.param('id'));
  if (!d) fail(404, 'Entrega no encontrada.');
  return c.json(d);
});

deliveryRoutes.post('/', async (c) => {
  const db = c.get('db');
  const b = await readJson(c, createSchema);
  if (!b.request_id && !b.offer_id && !b.description) fail(400, 'Indica un pedido, una donación o una descripción.');
  await assertExists(db, 'help_requests', b.request_id, 'El pedido');
  await assertExists(db, 'donation_offers', b.offer_id, 'La donación');
  await assertExists(db, 'collection_points', b.point_id, 'El punto de acopio');

  let code = generateCode();
  for (let i = 0; i < 5 && (await db.get('SELECT id FROM deliveries WHERE code = ?', [code])); i++) code = generateCode();

  const now = nowIso();
  const id = newId();
  const d = { request_id: b.request_id ?? null, offer_id: b.offer_id ?? null };
  const stmts: Statement[] = [
    {
      sql: `INSERT INTO deliveries (id, code, request_id, offer_id, point_id, description, responsible, notes, status, created_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?)`,
      params: [
        id,
        code,
        d.request_id,
        d.offer_id,
        b.point_id ?? null,
        b.description ?? '',
        b.responsible ?? '',
        b.notes ?? '',
        c.get('user')!.id,
        now,
        now,
      ],
    },
    {
      sql: 'INSERT INTO delivery_events (id, delivery_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [newId(), id, 'pendiente', 'Entrega registrada', now],
    },
    ...sideEffects('pendiente', d, now),
  ];
  if (d.offer_id && d.request_id) {
    stmts.push({ sql: 'UPDATE donation_offers SET request_id = ? WHERE id = ?', params: [d.request_id, d.offer_id] });
  }
  await db.batch(stmts);
  return c.json(await loadDelivery(db, id), 201);
});

deliveryRoutes.patch('/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const b = await readJson(c, updateSchema);
  const current = await db.get<Row>('SELECT * FROM deliveries WHERE id = ?', [id]);
  if (!current) fail(404, 'Entrega no encontrada.');
  await assertExists(db, 'collection_points', b.point_id, 'El punto de acopio');

  const now = nowIso();
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  for (const key of ['description', 'responsible', 'notes', 'point_id'] as const) {
    if (b[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(b[key] ?? null);
    }
  }
  const stmts: Statement[] = [];
  const statusChanged = b.status && b.status !== current!.status;
  if (statusChanged) {
    sets.push('status = ?');
    params.push(b.status!);
  }
  if (!sets.length && !b.note) fail(400, 'No hay cambios.');
  sets.push('updated_at = ?');
  params.push(now);
  stmts.push({ sql: `UPDATE deliveries SET ${sets.join(', ')} WHERE id = ?`, params: [...params, id] });
  if (statusChanged || b.note) {
    stmts.push({
      sql: 'INSERT INTO delivery_events (id, delivery_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [newId(), id, (b.status ?? current!.status) as string, b.note ?? '', now],
    });
  }
  if (statusChanged) stmts.push(...sideEffects(b.status!, current as { request_id: unknown; offer_id: unknown }, now));
  await db.batch(stmts);
  return c.json(await loadDelivery(db, id));
});

/** Seguimiento público por código: sin datos personales. */
export const trackRoutes = new Hono<AppEnv>();

trackRoutes.get('/:code', async (c) => {
  const code = c.req.param('code').trim().toUpperCase();
  const db = c.get('db');
  const d = await db.get<Row>(
    `SELECT d.id, d.code, d.status, d.description, d.responsible, d.created_at, d.updated_at,
       r.category AS request_category, r.zone AS request_zone, r.title AS request_title,
       o.title AS offer_title, p.name AS point_name, p.address AS point_address
     FROM deliveries d
     LEFT JOIN help_requests r ON r.id = d.request_id
     LEFT JOIN donation_offers o ON o.id = d.offer_id
     LEFT JOIN collection_points p ON p.id = d.point_id
     WHERE d.code = ?`,
    [code],
  );
  if (!d) fail(404, 'No encontramos una entrega con ese código.');
  const events = await db.all<Row>(
    'SELECT status, note, created_at FROM delivery_events WHERE delivery_id = ? ORDER BY created_at, id',
    [d!.id as string],
  );
  const { id: _id, ...pub } = d!;
  return c.json({ ...pub, events });
});
