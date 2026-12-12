// Inventario de un centro de acopio: una donación permanente del centro (inventory = 1).
// Entra lo que dejan los vecinos (sin publicar nada) y las donaciones que dicen estar en el centro;
// sale por entregas a necesidades (como cualquier donación), por reparto directo en el centro y por
// pérdidas. Para no borrar nunca un producto, todo lo que sale suma a qty_delivered ("ya no está"):
// libre = disponible − apartado − salido. Quién: los miembros de la organización del centro
// registran entradas, repartos y recepciones; activar y registrar pérdidas, sus administradores;
// coordinación, todo.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import { CATEGORIES, DONATION_OPEN, MAX_ITEMS, UNIT_LABELS, UNITS, type Unit } from '../../shared/constants.js';
import { actorLabel, getActor, requireUser } from '../access.js';
import { donationStatusStmt, movementStmt, notifyStmt, pubRecipient } from '../domain.js';
import { fail, isoDateSchema, newId, nowIso, optionalText, readJson, runAtomic } from '../http.js';
import { publicPoint } from '../privacy.js';
import { resolveItems } from './publications.js';

const n = (v: unknown) => Number(v ?? 0);
const unitText = (u: unknown) => UNIT_LABELS[u as Unit] ?? String(u);
const ORIGINS = ['vecino', 'donacion', 'compra', 'otro'] as const;
const LOSS_REASONS = ['vencido', 'danado', 'conteo', 'otro'] as const;
const LOSS_TEXT: Record<(typeof LOSS_REASONS)[number], string> = { vencido: 'Vencido', danado: 'Dañado', conteo: 'Corrección de conteo', otro: 'Otro motivo' };

export const inventoryRoutes = new Hono<AppEnv>();

interface Ctx {
  db: Db;
  actor: Actor;
  point: Row;
  inv: Row | null;
  member: boolean;
  admin: boolean;
}

async function loadCtx(c: AppContext, pointId: string): Promise<Ctx> {
  const db = c.get('db');
  const actor = await getActor(c);
  const point = await db.get<Row>(
    'SELECT p.*, o.name AS org_name FROM collection_points p LEFT JOIN organizations o ON o.id = p.org_id WHERE p.id = ? AND p.active = 1',
    [pointId],
  );
  if (!point) fail(404, 'No encontramos ese centro.');
  const org = typeof point!.org_id === 'string' ? point!.org_id : null;
  const member = actor.isStaff || Boolean(org && actor.orgs.has(org));
  const admin = actor.isStaff || Boolean(org && actor.orgs.get(org) === 'admin');
  if (!member) fail(403, 'Solo quienes forman parte de la organización del centro pueden ver y llevar su inventario.');
  const inv = await db.get<Row>("SELECT * FROM donations WHERE point_id = ? AND inventory = 1 AND status <> 'cancelada'", [pointId]);
  return { db, actor, point: point!, inv: inv ?? null, member, admin };
}

const needInventory = (x: Ctx): Row => x.inv ?? fail(409, 'Este centro aún no tiene el inventario activado.');

/** Lo que el centro tiene, con lo libre y lo apartado por producto. */
async function inventoryItems(db: Db, invId: string) {
  const rows = await db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ? ORDER BY category, label', [invId]);
  return rows.map((r) => ({
    id: String(r.id),
    product_id: r.product_id ?? null,
    category: r.category,
    label: r.label,
    unit: r.unit,
    free: Math.max(0, n(r.qty_available) - n(r.qty_committed) - n(r.qty_delivered)),
    reserved: n(r.qty_committed),
    expires_at: r.expires_at ?? null,
  }));
}

// ---------- Los inventarios que gestiono (para "Dar desde el inventario") ----------
inventoryRoutes.get('/inventories/mine', requireUser, async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const orgs = [...actor.orgs.keys()];
  if (!orgs.length && !actor.isStaff) return c.json({ items: [] });
  const rows = await db.all<Row>(
    `SELECT d.id AS donation_id, p.id AS point_id, p.name AS point_name
     FROM donations d JOIN collection_points p ON p.id = d.point_id
     WHERE d.inventory = 1 AND d.status <> 'cancelada' AND p.active = 1 AND p.org_id IN (${orgs.length ? orgs.map(() => '?').join(', ') : "''"})
     ORDER BY p.name`,
    orgs,
  );
  const items = [];
  for (const r of rows) items.push({ ...r, items: (await inventoryItems(db, String(r.donation_id))).filter((i) => i.free > 0) });
  return c.json({ items });
});

// ---------- Ver el inventario ----------
inventoryRoutes.get('/:id/inventory', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const { db, point, inv } = x;
  // Donaciones publicadas que dicen estar en este centro y aún tienen algo sin apartar.
  const leftRows = await db.all<Row>(
    `SELECT d.id, d.title, d.created_at FROM donations d
     WHERE d.point_id = ? AND d.inventory = 0 AND d.delivery_mode = 'centro' AND d.hidden = 0
       AND d.status IN (${DONATION_OPEN.map((s) => `'${s}'`).join(', ')})
     ORDER BY d.created_at`,
    [point.id as string],
  );
  const leftHere = [];
  for (const d of leftRows) {
    const items = (await db.all<Row>('SELECT label, unit, qty_available, qty_committed, qty_delivered FROM donation_items WHERE donation_id = ?', [String(d.id)]))
      .map((i) => ({ label: i.label, unit: i.unit, free: Math.max(0, n(i.qty_available) - n(i.qty_committed) - n(i.qty_delivered)) }))
      .filter((i) => i.free > 0);
    if (items.length) leftHere.push({ id: d.id, title: d.title, created_at: d.created_at, items });
  }
  if (!inv) return c.json({ point: publicPoint(point), inventory: null, can_admin: x.admin, left_here: leftHere });
  const invId = String(inv.id);
  // "Hoy" en hora de Ecuador continental (UTC−5).
  const today = new Date(`${new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)}T05:00:00.000Z`).toISOString();
  const [requests, toDispatch, todayIn, todayOut, history] = await Promise.all([
    db.get<{ k: number }>("SELECT CAST(COUNT(DISTINCT need_id) AS INTEGER) AS k FROM commitments WHERE donation_id = ? AND status = 'propuesto' AND proposed_by <> 'donante'", [invId]),
    db.get<{ k: number }>(
      "SELECT CAST(COUNT(*) AS INTEGER) AS k FROM deliveries WHERE donation_id = ? AND status IN ('pendiente_coordinacion', 'coordinada', 'en_preparacion')",
      [invId],
    ),
    db.get<{ k: number }>("SELECT CAST(COUNT(*) AS INTEGER) AS k FROM quantity_movements WHERE donation_id = ? AND kind = 'ingreso' AND created_at >= ?", [invId, today]),
    db.get<{ k: number }>(
      "SELECT CAST(COUNT(*) AS INTEGER) AS k FROM quantity_movements WHERE donation_id = ? AND kind IN ('reparto', 'merma', 'recepcion') AND created_at >= ?",
      [invId, today],
    ),
    db.all<Row>(
      `SELECT m.kind, m.qty, m.origin, m.note, m.actor, m.created_at, m.delivery_id, i.label, i.unit
       FROM quantity_movements m LEFT JOIN donation_items i ON i.id = m.donation_item_id
       WHERE m.donation_id = ? ORDER BY m.created_at DESC LIMIT 80`,
      [invId],
    ),
  ]);
  return c.json({
    point: publicPoint(point),
    inventory: { id: invId, items: await inventoryItems(db, invId) },
    can_admin: x.admin,
    left_here: leftHere,
    requests: n(requests?.k),
    to_dispatch: n(toDispatch?.k),
    today: { in: n(todayIn?.k), out: n(todayOut?.k) },
    history,
  });
});

// ---------- Activar el inventario ----------
inventoryRoutes.post('/:id/inventory', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  if (!x.admin) fail(403, 'Solo quien administra la organización del centro puede activar el inventario.');
  if (x.inv) fail(409, 'Este centro ya tiene inventario.');
  const p = x.point;
  if (!p.org_id) fail(400, 'Primero asigna una organización al centro: el inventario se lleva en su nombre.');
  const now = nowIso();
  const id = newId();
  await runAtomic(x.db, [
    {
      sql: `INSERT INTO donations (id, title, description, province_code, canton_code, locality, address, lat, lng, delivery_mode, point_id,
              status, owner_user_id, org_id, contact_name, contact_phone, share_contact, confirmed_at, created_at, updated_at, inventory)
            VALUES (?, ?, '', ?, ?, '', ?, ?, ?, 'centro', ?, 'disponible', ?, ?, ?, ?, 1, ?, ?, ?, 1)`,
      params: [
        id,
        `Inventario · ${String(p.name)}`.slice(0, 120),
        String(p.province_code),
        String(p.canton_code),
        String(p.address ?? ''),
        p.lat as number,
        p.lng as number,
        String(p.id),
        x.actor.user?.id ?? null,
        String(p.org_id),
        String(p.responsible || p.org_name || p.name).slice(0, 80),
        String(p.contact ?? '').slice(0, 24),
        now,
        now,
        now,
      ],
    },
  ]);
  return c.json({ id }, 201);
});

// ---------- Entrada: lo que llega al centro ----------
const inSchema = z.object({
  origin: z.enum(ORIGINS),
  note: optionalText(300),
  items: z
    .array(
      z.object({
        product_id: z.string().max(64).nullable().optional(),
        category: z.enum(CATEGORIES).optional(),
        label: z.string().trim().min(2).max(80).optional(),
        unit: z.enum(UNITS),
        qty: z.number().int().min(1).max(1_000_000),
        expires_at: isoDateSchema.nullable().optional(),
      }),
    )
    .min(1, 'Agrega al menos un producto')
    .max(MAX_ITEMS),
});

const itemKey = (it: { product_id?: unknown; label?: unknown; unit?: unknown }) =>
  `${it.product_id ?? String(it.label ?? '').trim().toLowerCase()}|${it.unit}`;

/** Suma productos al inventario (los existentes crecen; los nuevos se crean). Devuelve las sentencias. */
async function addToInventory(
  db: Db,
  inv: Row,
  items: { product_id: string | null; category: string; label: string; unit: string; qty: number; expires_at: string | null }[],
  mv: { actor: string; actor_user_id?: string | null; origin: string; note?: string; ref_donation_id?: string | null },
  now: string,
): Promise<Statement[]> {
  const invId = String(inv.id);
  const existing = new Map((await db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [invId])).map((r) => [itemKey(r), r]));
  let sort = existing.size;
  const stmts: Statement[] = [];
  for (const it of items) {
    const k = itemKey(it);
    const cur = existing.get(k);
    let itemId: string;
    if (cur) {
      itemId = String(cur.id);
      // La caducidad que se muestra es la más próxima.
      const exp = it.expires_at && (!cur.expires_at || it.expires_at < String(cur.expires_at)) ? it.expires_at : (cur.expires_at ?? null);
      stmts.push({ sql: 'UPDATE donation_items SET qty_available = qty_available + ?, expires_at = ? WHERE id = ?', params: [it.qty, exp as string | null, itemId] });
      cur.expires_at = exp;
    } else {
      itemId = newId();
      stmts.push({
        sql: 'INSERT INTO donation_items (id, donation_id, product_id, category, label, unit, qty_available, expires_at, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params: [itemId, invId, it.product_id, it.category, it.label, it.unit, it.qty, it.expires_at, sort++],
      });
      existing.set(k, { id: itemId, expires_at: it.expires_at });
    }
    stmts.push(
      movementStmt(
        { kind: 'ingreso', qty: it.qty, donation_id: invId, donation_item_id: itemId, actor: mv.actor, actor_user_id: mv.actor_user_id, origin: mv.origin, note: mv.note, ref_donation_id: mv.ref_donation_id },
        now,
      ),
    );
  }
  // Cada entrada confirma que el centro sigue activo.
  stmts.push({ sql: 'UPDATE donations SET confirmed_at = ?, updated_at = ? WHERE id = ?', params: [now, now, invId] });
  return stmts;
}

inventoryRoutes.post('/:id/inventory/in', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const inv = needInventory(x);
  const b = await readJson(c, inSchema);
  const items = await resolveItems(
    x.db,
    b.items.map((i) => ({ ...i, product_id: i.product_id ?? null, category: i.category, label: i.label, expires_at: i.expires_at ?? null })) as Parameters<typeof resolveItems>[1],
  );
  const now = nowIso();
  const stmts = await addToInventory(x.db, inv, items, { actor: actorLabel(x.actor), actor_user_id: x.actor.user?.id, origin: b.origin, note: b.note }, now);
  await runAtomic(x.db, stmts);
  return c.json({ ok: true, items: await inventoryItems(x.db, String(inv.id)) }, 201);
});

// ---------- Salida: reparto en el centro o pérdida ----------
const outSchema = z.object({
  kind: z.enum(['reparto', 'merma']),
  reason: z.enum(LOSS_REASONS).optional(),
  note: optionalText(300),
  lines: z
    .array(z.object({ item_id: z.string().max(64), qty: z.number().int().min(1).max(1_000_000) }))
    .min(1, 'Indica al menos un producto')
    .max(MAX_ITEMS),
});

inventoryRoutes.post('/:id/inventory/out', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const inv = needInventory(x);
  const b = await readJson(c, outSchema);
  if (b.kind === 'merma' && !x.admin) fail(403, 'Solo quien administra la organización puede registrar pérdidas o ajustes.');
  if (b.kind === 'merma' && !b.reason) fail(400, 'Indica el motivo de la pérdida.');
  const invId = String(inv.id);
  const rows = new Map((await x.db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [invId])).map((r) => [String(r.id), r]));
  const now = nowIso();
  const stmts: Statement[] = [];
  const note = b.kind === 'merma' ? [LOSS_TEXT[b.reason!], b.note].filter(Boolean).join(': ') : (b.note ?? '');
  for (const l of b.lines) {
    const r = rows.get(l.item_id);
    if (!r) fail(400, 'Uno de los productos no está en este inventario.');
    const free = n(r!.qty_available) - n(r!.qty_committed) - n(r!.qty_delivered);
    if (l.qty > free) {
      fail(409, `De ${String(r!.label)} solo hay ${Math.max(0, free)} ${unitText(r!.unit)} libres (lo demás está apartado para entregas).`);
    }
    // Lo que sale ya no está en el centro: suma a "salido" para que lo libre baje sin borrar nada.
    stmts.push({ sql: 'UPDATE donation_items SET qty_delivered = qty_delivered + ? WHERE id = ?', params: [l.qty, l.item_id] });
    stmts.push(movementStmt({ kind: b.kind, qty: -l.qty, donation_id: invId, donation_item_id: l.item_id, actor: actorLabel(x.actor), actor_user_id: x.actor.user?.id, note }, now));
  }
  stmts.push(donationStatusStmt(invId, now));
  await runAtomic(x.db, stmts);
  return c.json({ ok: true, items: await inventoryItems(x.db, invId) });
});

// ---------- Recibir en el inventario una donación dejada en el centro ----------
inventoryRoutes.post('/:id/inventory/receive/:donationId', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const inv = needInventory(x);
  const d = await x.db.get<Row>('SELECT * FROM donations WHERE id = ?', [c.req.param('donationId')]);
  if (!d || d.point_id !== x.point.id || n(d.inventory) === 1 || d.delivery_mode !== 'centro') fail(404, 'Esa donación no dice estar en este centro.');
  if (!(DONATION_OPEN as readonly string[]).includes(String(d!.status))) fail(409, 'Esa donación ya no está disponible.');
  const items = await x.db.all<Row>('SELECT * FROM donation_items WHERE donation_id = ?', [String(d!.id)]);
  const now = nowIso();
  const label = actorLabel(x.actor);
  const moving: { product_id: string | null; category: string; label: string; unit: string; qty: number; expires_at: string | null }[] = [];
  const stmts: Statement[] = [];
  for (const it of items) {
    // Solo lo que no está apartado para una necesidad: eso lo sigue entregando quien donó.
    const free = n(it.qty_available) - n(it.qty_committed) - n(it.qty_delivered);
    if (free <= 0) continue;
    moving.push({ product_id: (it.product_id as string) ?? null, category: String(it.category), label: String(it.label), unit: String(it.unit), qty: free, expires_at: (it.expires_at as string) ?? null });
    stmts.push({ sql: 'UPDATE donation_items SET qty_delivered = qty_delivered + ? WHERE id = ?', params: [free, String(it.id)] });
    stmts.push(
      movementStmt({ kind: 'traspaso', qty: -free, donation_id: String(d!.id), donation_item_id: String(it.id), actor: label, actor_user_id: x.actor.user?.id, note: `Recibido en ${String(x.point.name)}` }, now),
    );
  }
  if (!moving.length) fail(409, 'No queda nada libre en esa donación para recibir.');
  stmts.push(donationStatusStmt(String(d!.id), now));
  stmts.push(...(await addToInventory(x.db, inv, moving, { actor: label, actor_user_id: x.actor.user?.id, origin: 'donacion', note: String(d!.title), ref_donation_id: String(d!.id) }, now)));
  stmts.push(
    notifyStmt(
      pubRecipient('donation', d!),
      'centro',
      'Tu donación llegó al centro',
      `${String(x.point.name)} recibió ${moving.map((m) => `${m.qty} ${unitText(m.unit)} de ${m.label.toLowerCase()}`).join(', ')}. ¡Gracias!`,
      `#/gestionar/donacion/${d!.id}`,
      now,
    ),
  );
  await runAtomic(x.db, stmts);
  return c.json({ ok: true, items: await inventoryItems(x.db, String(inv.id)) });
});
