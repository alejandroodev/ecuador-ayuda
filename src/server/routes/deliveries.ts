// Entregas (PRD 6.6): varios viajes por compromiso, despacho y recepción parcial.
// La recepción solo la confirma quien recibe (o coordinación), y es lo único que cuenta como entregado.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import {
  DELIVERY_FINAL,
  DELIVERY_MANUAL,
  DELIVERY_STATUS_LABELS,
  TRANSPORT_MODES,
  type DeliveryStatus,
} from '../../shared/constants.js';
import { placeLabel } from '../../shared/territory.js';
import { actorLabel, getActor, ownsPub, requireUser } from '../access.js';
import { donationStatusStmt, movementStmt, needStatusStmt, notifyStmt, pubRecipient } from '../domain.js';
import {
  fail,
  flag,
  idSchema,
  insertStmt,
  isoDateSchema,
  laterThan,
  marks,
  newId,
  nowIso,
  optionalText,
  parseLimit,
  phoneSchema,
  qtySchema,
  readJson,
  runAtomic,
  transition,
} from '../http.js';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // sin 0/O, 1/I/L

export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `ENT-${Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`;
}

const n = (v: unknown) => Number(v ?? 0);
const statusText = (s: string) => DELIVERY_STATUS_LABELS[s as DeliveryStatus] ?? s;

interface Ctx {
  d: Row;
  need: Row;
  donation: Row;
  actor: Actor;
  db: Db;
  isNeedSide: boolean;
  isDonationSide: boolean;
  isTransporter: boolean;
}

async function loadCtx(c: AppContext, id: string): Promise<Ctx> {
  const db = c.get('db');
  const d = await db.get<Row>('SELECT * FROM deliveries WHERE id = ?', [id]);
  if (!d) fail(404, 'No encontramos esa entrega.');
  const need = (await db.get<Row>('SELECT * FROM needs WHERE id = ?', [d!.need_id as string]))!;
  const donation = (await db.get<Row>('SELECT * FROM donations WHERE id = ?', [d!.donation_id as string]))!;
  const actor = await getActor(c);
  const ctx: Ctx = {
    d: d!,
    need,
    donation,
    actor,
    db,
    isNeedSide: ownsPub(actor, need),
    isDonationSide: ownsPub(actor, donation),
    isTransporter: Boolean(actor.user && d!.transporter_user_id === actor.user.id),
  };
  if (!ctx.isNeedSide && !ctx.isDonationSide && !ctx.isTransporter && !actor.isStaff) {
    fail(403, 'Solo las partes de esta entrega pueden verla. Para seguirla sin datos personales usa su código.');
  }
  return ctx;
}

function sideOf(x: Ctx): 'need' | 'donation' | 'transport' | undefined {
  return x.isNeedSide ? 'need' : x.isDonationSide ? 'donation' : x.isTransporter ? 'transport' : undefined;
}

function eventStmt(deliveryId: string, status: string, note: string, actor: string, now: string): Statement {
  return {
    sql: 'INSERT INTO delivery_events (id, delivery_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    params: [newId(), deliveryId, status, note.slice(0, 500), actor.slice(0, 160), now],
  };
}

/** Avisos para las partes que no hicieron el cambio. */
function notifyParties(x: Ctx, title: string, body: string, now: string): Statement[] {
  const out: Statement[] = [];
  const link = `#/entrega/${x.d.id}`;
  if (!x.isNeedSide) out.push(notifyStmt(pubRecipient('need', x.need), 'entrega', title, body, link, now));
  if (!x.isDonationSide) out.push(notifyStmt(pubRecipient('donation', x.donation), 'entrega', title, body, link, now));
  if (x.d.transporter_user_id && !x.isTransporter) out.push(notifyStmt(`user:${x.d.transporter_user_id}`, 'entrega', title, body, link, now));
  return out;
}

async function loadLines(db: Db, deliveryId: string) {
  return db.all<Row>(
    `SELECT l.*, c.qty AS commitment_qty, c.qty_delivered AS commitment_delivered, c.status AS commitment_status,
       c.need_item_id, c.donation_item_id, ni.label, ni.unit, ni.category
     FROM delivery_lines l
     JOIN commitments c ON c.id = l.commitment_id
     JOIN need_items ni ON ni.id = c.need_item_id
     WHERE l.delivery_id = ? ORDER BY ni.sort, ni.id`,
    [deliveryId],
  );
}

/** Contacto de una parte, si lo autorizó (o si quien mira es coordinación). */
function contactOf(x: Ctx, pub: Row) {
  if (!x.actor.isStaff && !flag(pub.share_contact)) return null;
  return { name: pub.contact_name, phone: pub.contact_phone, address: pub.address, lat: pub.lat ?? null, lng: pub.lng ?? null };
}

const createSchema = z.object({
  need_id: idSchema,
  donation_id: idSchema,
  lines: z.array(z.object({ commitment_id: idSchema, qty: qtySchema })).min(1).max(20),
  transport_mode: z.enum(TRANSPORT_MODES),
  needs_volunteer: z.boolean().optional(),
  transporter_name: optionalText(80),
  transporter_phone: phoneSchema.or(z.literal('')).optional(),
  pickup_place: optionalText(200),
  pickup_point_id: z.string().max(64).nullable().optional(),
  dropoff_place: optionalText(200),
  dropoff_point_id: z.string().max(64).nullable().optional(),
  planned_at: isoDateSchema.nullable().optional(),
  notes: optionalText(1000),
});

export const deliveryRoutes = new Hono<AppEnv>();

// Lista: las mías (por cuenta o enlace), las de coordinación (scope=all) o los traslados para voluntarios.
deliveryRoutes.get('/', async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const scope = c.req.query('scope') ?? 'mine';
  const limit = parseLimit(c.req.query('limit'), 50, 200);
  const base = `SELECT d.id, d.code, d.status, d.planned_at, d.received_at, d.transport_mode, d.needs_volunteer, d.transporter_user_id,
      d.created_at, d.updated_at, n.title AS need_title, n.province_code AS need_province, n.canton_code AS need_canton,
      dn.title AS donation_title, dn.province_code AS donation_province, dn.canton_code AS donation_canton
    FROM deliveries d JOIN needs n ON n.id = d.need_id JOIN donations dn ON dn.id = d.donation_id`;
  if (scope === 'all') {
    if (!actor.isStaff) fail(403, 'Solo coordinación.');
    const status = c.req.query('status');
    const rows = status
      ? await db.all<Row>(`${base} WHERE d.status = ? ORDER BY d.updated_at DESC LIMIT ?`, [status, limit])
      : await db.all<Row>(`${base} ORDER BY d.updated_at DESC LIMIT ?`, [limit]);
    return c.json({ items: rows });
  }
  if (scope === 'tasks') {
    if (!actor.user) fail(401, 'Inicia sesión para ver los traslados.');
    const province = c.req.query('province');
    const rows = await db.all<Row>(
      `${base} WHERE d.needs_volunteer = 1 AND d.transporter_user_id IS NULL AND d.status IN ('pendiente_coordinacion', 'coordinada', 'en_preparacion')
       ${province ? 'AND (n.province_code = ? OR dn.province_code = ?)' : ''}
       ORDER BY d.created_at DESC LIMIT ?`,
      province ? [province, province, limit] : [limit],
    );
    const lines = await linesSummary(db, rows.map((r) => String(r.id)));
    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        code: r.code,
        status: r.status,
        planned_at: r.planned_at,
        from: placeLabel(r.donation_province as string, r.donation_canton as string),
        to: placeLabel(r.need_province as string, r.need_canton as string),
        need_province: r.need_province,
        lines: lines.get(String(r.id)) ?? [],
      })),
    });
  }
  // mine
  const conds: string[] = [];
  const params: string[] = [];
  if (actor.user) {
    conds.push('n.owner_user_id = ?', 'dn.owner_user_id = ?', 'd.transporter_user_id = ?');
    params.push(actor.user.id, actor.user.id, actor.user.id);
  }
  const orgs = [...actor.orgs.keys()];
  if (orgs.length) {
    conds.push(`n.org_id IN (${marks(orgs.length)})`, `dn.org_id IN (${marks(orgs.length)})`);
    params.push(...orgs, ...orgs);
  }
  const hashes = [...actor.tokenHashes];
  if (hashes.length) {
    conds.push(`n.manage_token_hash IN (${marks(hashes.length)})`, `dn.manage_token_hash IN (${marks(hashes.length)})`);
    params.push(...hashes, ...hashes);
  }
  if (!conds.length) return c.json({ items: [] });
  const rows = await db.all<Row>(`${base} WHERE ${conds.join(' OR ')} ORDER BY d.updated_at DESC LIMIT ?`, [...params, limit]);
  return c.json({ items: rows });
});

async function linesSummary(db: Db, ids: string[]) {
  const out = new Map<string, { label: unknown; unit: unknown; qty: number }[]>();
  if (!ids.length) return out;
  const rows = await db.all<Row>(
    `SELECT l.delivery_id, l.qty_planned, ni.label, ni.unit FROM delivery_lines l
     JOIN commitments c ON c.id = l.commitment_id JOIN need_items ni ON ni.id = c.need_item_id
     WHERE l.delivery_id IN (${marks(ids.length)})`,
    ids,
  );
  for (const r of rows) {
    const k = String(r.delivery_id);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push({ label: r.label, unit: r.unit, qty: n(r.qty_planned) });
  }
  return out;
}

// Crear una entrega (un viaje) para compromisos aceptados entre una necesidad y una donación.
deliveryRoutes.post('/', async (c) => {
  const db = c.get('db');
  const b = await readJson(c, createSchema);
  const actor = await getActor(c);
  const need = await db.get<Row>('SELECT * FROM needs WHERE id = ?', [b.need_id]);
  const donation = await db.get<Row>('SELECT * FROM donations WHERE id = ?', [b.donation_id]);
  if (!need || !donation) fail(404, 'No encontramos la necesidad o la donación.');
  const isNeedSide = ownsPub(actor, need);
  const isDonationSide = ownsPub(actor, donation);
  if (!isNeedSide && !isDonationSide && !actor.isStaff) fail(403, 'Solo las partes o coordinación pueden programar una entrega.');
  for (const pid of [b.pickup_point_id, b.dropoff_point_id]) {
    if (pid && !(await db.get('SELECT id FROM collection_points WHERE id = ?', [pid]))) fail(400, 'El centro de acopio no existe.');
  }

  const ids = b.lines.map((l) => l.commitment_id);
  if (new Set(ids).size !== ids.length) fail(400, 'Hay un compromiso repetido.');
  const commitments = new Map(
    (await db.all<Row>(`SELECT * FROM commitments WHERE id IN (${marks(ids.length)})`, ids)).map((r) => [String(r.id), r]),
  );
  // Lo que ya va en otras entregas abiertas.
  const inFlight = new Map(
    (
      await db.all<{ commitment_id: string; q: number }>(
        `SELECT l.commitment_id, CAST(SUM(l.qty_planned - l.qty_received) AS INTEGER) AS q FROM delivery_lines l
         JOIN deliveries d ON d.id = l.delivery_id
         WHERE l.commitment_id IN (${marks(ids.length)}) AND d.status NOT IN ('recibida', 'recibida_parcial', 'cancelada')
         GROUP BY l.commitment_id`,
        ids,
      )
    ).map((r) => [r.commitment_id, n(r.q)]),
  );
  for (const l of b.lines) {
    const cm = commitments.get(l.commitment_id);
    if (!cm || cm.need_id !== b.need_id || cm.donation_id !== b.donation_id) fail(400, 'Uno de los compromisos no corresponde a esta necesidad y donación.');
    if (cm!.status !== 'aceptado') fail(409, 'Solo se entregan compromisos aceptados.');
    const left = n(cm!.qty) - n(cm!.qty_delivered) - (inFlight.get(l.commitment_id) ?? 0);
    if (l.qty > left) fail(409, `Ese compromiso solo tiene ${Math.max(0, left)} por entregar.`);
  }

  let code = generateCode();
  for (let i = 0; i < 5 && (await db.get('SELECT id FROM deliveries WHERE code = ?', [code])); i++) code = generateCode();
  const now = nowIso();
  const id = newId();
  const label = actorLabel(actor, isNeedSide ? 'need' : isDonationSide ? 'donation' : undefined);
  const stmts: Statement[] = [
    insertStmt('deliveries', {
      id,
      code,
      need_id: b.need_id,
      donation_id: b.donation_id,
      status: 'pendiente_coordinacion',
      transport_mode: b.transport_mode,
      needs_volunteer: b.transport_mode === 'voluntario' ? true : (b.needs_volunteer ?? false),
      transporter_name: b.transporter_name ?? '',
      transporter_phone: b.transporter_phone ?? '',
      pickup_place: b.pickup_place ?? '',
      pickup_point_id: b.pickup_point_id ?? null,
      dropoff_place: b.dropoff_place ?? '',
      dropoff_point_id: b.dropoff_point_id ?? null,
      planned_at: b.planned_at ?? null,
      notes: b.notes ?? '',
      created_by_user_id: actor.user?.id ?? null,
      created_at: now,
      updated_at: now,
    }),
    ...b.lines.map((l) =>
      insertStmt('delivery_lines', { id: newId(), delivery_id: id, commitment_id: l.commitment_id, qty_planned: l.qty }),
    ),
    eventStmt(id, 'pendiente_coordinacion', 'Entrega registrada', label, now),
  ];
  const x: Ctx = { d: { id, transporter_user_id: null }, need: need!, donation: donation!, actor, db, isNeedSide, isDonationSide, isTransporter: false };
  stmts.push(...notifyParties(x, 'Nueva entrega programada', `Código ${code}. Revisa los detalles y coordinen.`, now));
  await runAtomic(db, stmts);
  return c.json({ id, code }, 201);
});

deliveryRoutes.get('/:id', async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const { d, db } = x;
  const lines = await loadLines(db, String(d.id));
  const events = await db.all<Row>('SELECT status, note, actor, created_at FROM delivery_events WHERE delivery_id = ? ORDER BY created_at, id', [
    d.id as string,
  ]);
  const photos = await db.all<{ id: string }>("SELECT id FROM files WHERE entity_type = 'delivery' AND entity_id = ? ORDER BY created_at", [
    d.id as string,
  ]);
  const points = await db.all<Row>(
    `SELECT id, name, address, lat, lng FROM collection_points WHERE id IN (?, ?)`,
    [(d.pickup_point_id as string) ?? '', (d.dropoff_point_id as string) ?? ''],
  );
  const pointName = (pid: unknown) => points.find((p) => p.id === pid) ?? null;
  const seeContacts = x.actor.isStaff || x.isTransporter;
  return c.json({
    ...d,
    needs_volunteer: flag(d.needs_volunteer),
    // El teléfono del transportista solo lo ven las partes, nunca el público.
    pickup_point: pointName(d.pickup_point_id),
    dropoff_point: pointName(d.dropoff_point_id),
    need: {
      id: x.need.id,
      title: x.need.title,
      province_code: x.need.province_code,
      canton_code: x.need.canton_code,
      locality: x.need.locality,
      contact: x.isNeedSide ? null : seeContacts || x.isDonationSide ? contactOf(x, x.need) : null,
    },
    donation: {
      id: x.donation.id,
      title: x.donation.title,
      province_code: x.donation.province_code,
      canton_code: x.donation.canton_code,
      locality: x.donation.locality,
      contact: x.isDonationSide ? null : seeContacts || x.isNeedSide ? contactOf(x, x.donation) : null,
    },
    lines: lines.map((l) => ({
      id: l.id,
      commitment_id: l.commitment_id,
      label: l.label,
      unit: l.unit,
      category: l.category,
      qty_planned: n(l.qty_planned),
      qty_dispatched: n(l.qty_dispatched),
      qty_received: n(l.qty_received),
    })),
    events,
    photos: photos.map((p) => p.id),
    viewer: {
      need_side: x.isNeedSide,
      donation_side: x.isDonationSide,
      transporter: x.isTransporter,
      staff: x.actor.isStaff,
      can_update: !(DELIVERY_FINAL as readonly string[]).includes(String(d.status)),
      can_receive: (x.isNeedSide || x.actor.isStaff) && !['recibida', 'cancelada'].includes(String(d.status)),
    },
  });
});

const patchSchema = z.object({
  status: z.enum(DELIVERY_MANUAL as unknown as [DeliveryStatus, ...DeliveryStatus[]]).optional(),
  note: optionalText(500),
  planned_at: isoDateSchema.nullable().optional(),
  transport_mode: z.enum(TRANSPORT_MODES).optional(),
  needs_volunteer: z.boolean().optional(),
  transporter_name: optionalText(80),
  transporter_phone: phoneSchema.or(z.literal('')).optional(),
  pickup_place: optionalText(200),
  dropoff_place: optionalText(200),
  notes: optionalText(1000),
});

// Cambiar estado o detalles (cualquiera de las partes, el transportista o coordinación).
deliveryRoutes.patch('/:id', async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const b = await readJson(c, patchSchema);
  const { d, db } = x;
  if ((DELIVERY_FINAL as readonly string[]).includes(String(d.status))) fail(409, 'Esta entrega ya está cerrada.');
  const now = laterThan(d.updated_at);
  const id = String(d.id);
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  for (const key of ['planned_at', 'transport_mode', 'transporter_name', 'transporter_phone', 'pickup_place', 'dropoff_place', 'notes'] as const) {
    if (b[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(b[key] ?? null);
    }
  }
  if (b.needs_volunteer !== undefined) {
    sets.push('needs_volunteer = ?');
    params.push(b.needs_volunteer ? 1 : 0);
  }
  const stmts: Statement[] = [transition(`delivery:${id}:${String(d.updated_at)}`, now)];
  const label = actorLabel(x.actor, sideOf(x));
  const statusChanged = b.status && b.status !== d.status;
  if (statusChanged) {
    if (b.status === 'cancelada') {
      const received = await db.get<{ n: number }>('SELECT CAST(SUM(qty_received) AS INTEGER) AS n FROM delivery_lines WHERE delivery_id = ?', [id]);
      if (n(received?.n) > 0) fail(409, 'Ya hay recepciones registradas: marca una incidencia en lugar de cancelar.');
    }
    if (d.status === 'recibida_parcial' && b.status !== 'con_incidencia') {
      fail(409, 'Esta entrega ya se recibió en parte: registra lo que falta en la recepción o marca una incidencia.');
    }
    sets.push('status = ?');
    params.push(b.status!);
    if (b.status === 'despachada') {
      sets.push('dispatched_at = ?');
      params.push(now);
      stmts.push({ sql: 'UPDATE delivery_lines SET qty_dispatched = qty_planned WHERE delivery_id = ? AND qty_dispatched = 0', params: [id] });
    }
  }
  if (!sets.length && !b.note) fail(400, 'No hay cambios.');
  sets.push('updated_at = ?');
  params.push(now);
  stmts.push({ sql: `UPDATE deliveries SET ${sets.join(', ')} WHERE id = ?`, params: [...params, id] });
  if (statusChanged || b.note) stmts.push(eventStmt(id, String(b.status ?? d.status), b.note ?? '', label, now));
  if (statusChanged) {
    stmts.push(...notifyParties(x, `Entrega ${String(d.code)}: ${statusText(b.status!).toLowerCase()}`, b.note ?? 'Revisa el detalle de la entrega.', now));
  }
  await runAtomic(db, stmts);
  return c.json({ ok: true });
});

// Despacho: cuánto sale realmente (lo registra quien dona, el transportista o coordinación).
deliveryRoutes.post('/:id/dispatch', async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const b = await readJson(c, z.object({ lines: z.array(z.object({ line_id: idSchema, qty: z.number().int().min(0).max(1_000_000) })).min(1), note: optionalText(500) }));
  const { d, db } = x;
  if (!x.isDonationSide && !x.isTransporter && !x.actor.isStaff) fail(403, 'El despacho lo registra quien dona, quien transporta o coordinación.');
  if (!['pendiente_coordinacion', 'coordinada', 'en_preparacion', 'con_incidencia'].includes(String(d.status))) fail(409, 'Esta entrega ya salió o está cerrada.');
  const lines = new Map((await loadLines(db, String(d.id))).map((l) => [String(l.id), l]));
  const now = laterThan(d.updated_at);
  const id = String(d.id);
  const label = actorLabel(x.actor, sideOf(x));
  const stmts: Statement[] = [transition(`delivery:${id}:${String(d.updated_at)}`, now)];
  for (const l of b.lines) {
    const line = lines.get(l.line_id);
    if (!line) fail(400, 'Una de las líneas no pertenece a esta entrega.');
    stmts.push({ sql: 'UPDATE delivery_lines SET qty_dispatched = ? WHERE id = ?', params: [l.qty, l.line_id] });
    stmts.push(
      movementStmt(
        {
          kind: 'despacho',
          qty: l.qty,
          need_id: String(d.need_id),
          need_item_id: String(line!.need_item_id),
          donation_id: String(d.donation_id),
          donation_item_id: String(line!.donation_item_id),
          commitment_id: String(line!.commitment_id),
          delivery_id: id,
          actor: label,
          actor_user_id: x.actor.user?.id,
          note: b.note,
        },
        now,
      ),
    );
  }
  stmts.push({ sql: "UPDATE deliveries SET status = 'despachada', dispatched_at = ?, updated_at = ? WHERE id = ?", params: [now, now, id] });
  stmts.push(eventStmt(id, 'despachada', b.note ?? 'Salió la entrega', label, now));
  stmts.push(...notifyParties(x, `Entrega ${String(d.code)} despachada`, 'La ayuda va en camino. Confirma la recepción cuando llegue.', now));
  await runAtomic(db, stmts);
  return c.json({ ok: true });
});

// Recepción (total o parcial). Solo aquí cambian las cantidades entregadas y recibidas.
deliveryRoutes.post('/:id/receive', async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  const b = await readJson(
    c,
    z.object({ lines: z.array(z.object({ line_id: idSchema, qty: z.number().int().min(0).max(1_000_000) })).min(1), note: optionalText(500) }),
  );
  const { d, db } = x;
  if (!x.isNeedSide && !x.actor.isStaff) fail(403, 'La recepción la confirma quien recibe la ayuda (o coordinación).');
  if (['recibida', 'cancelada'].includes(String(d.status))) fail(409, 'Esta entrega ya está cerrada.');
  const lines = new Map((await loadLines(db, String(d.id))).map((l) => [String(l.id), l]));
  const now = laterThan(d.updated_at);
  const id = String(d.id);
  const label = actorLabel(x.actor, x.isNeedSide ? 'need' : undefined);
  const stmts: Statement[] = [transition(`delivery:${id}:${String(d.updated_at)}`, now)];
  let total = 0;
  for (const l of b.lines) {
    const line = lines.get(l.line_id);
    if (!line) fail(400, 'Una de las líneas no pertenece a esta entrega.');
    if (l.qty === 0) continue;
    if (line!.commitment_status !== 'aceptado') fail(409, `El compromiso de ${String(line!.label)} ya no está activo.`);
    if (n(line!.qty_received) + l.qty > n(line!.qty_planned)) {
      fail(409, `De ${String(line!.label)} faltan por recibir ${n(line!.qty_planned) - n(line!.qty_received)} en esta entrega.`);
    }
    total += l.qty;
    const cid = String(line!.commitment_id);
    stmts.push(
      { sql: 'UPDATE delivery_lines SET qty_received = qty_received + ? WHERE id = ?', params: [l.qty, l.line_id] },
      { sql: 'UPDATE commitments SET qty_delivered = qty_delivered + ?, updated_at = ? WHERE id = ?', params: [l.qty, now, cid] },
      { sql: "UPDATE commitments SET status = 'cumplido' WHERE id = ? AND qty_delivered >= qty", params: [cid] },
      {
        sql: 'UPDATE need_items SET qty_committed = qty_committed - ?, qty_received = qty_received + ? WHERE id = ?',
        params: [l.qty, l.qty, line!.need_item_id as string],
      },
      {
        sql: 'UPDATE donation_items SET qty_committed = qty_committed - ?, qty_delivered = qty_delivered + ? WHERE id = ?',
        params: [l.qty, l.qty, line!.donation_item_id as string],
      },
      movementStmt(
        {
          kind: 'recepcion',
          qty: l.qty,
          need_id: String(d.need_id),
          need_item_id: String(line!.need_item_id),
          donation_id: String(d.donation_id),
          donation_item_id: String(line!.donation_item_id),
          commitment_id: cid,
          delivery_id: id,
          actor: label,
          actor_user_id: x.actor.user?.id,
          note: b.note,
        },
        now,
      ),
    );
  }
  if (total === 0) fail(400, 'Indica cuánto recibiste.');
  stmts.push({
    sql: `UPDATE deliveries SET status = CASE
        WHEN NOT EXISTS (SELECT 1 FROM delivery_lines l WHERE l.delivery_id = deliveries.id AND l.qty_received < l.qty_planned) THEN 'recibida'
        ELSE 'recibida_parcial' END,
      received_at = ?, updated_at = ? WHERE id = ?`,
    params: [now, now, id],
  });
  stmts.push(needStatusStmt(String(d.need_id), now), donationStatusStmt(String(d.donation_id), now));
  stmts.push(eventStmt(id, 'recepcion', b.note ?? `Se recibieron ${total} en total`, label, now));
  stmts.push(...notifyParties(x, `Entrega ${String(d.code)} recibida`, b.note ? `Nota: ${b.note}` : 'Quien recibe confirmó la llegada. ¡Gracias!', now));
  await runAtomic(db, stmts);
  const after = await db.get<{ status: string }>('SELECT status FROM deliveries WHERE id = ?', [id]);
  return c.json({ ok: true, status: after?.status });
});

// Un voluntario toma el traslado.
deliveryRoutes.post('/:id/take', requireUser, async (c) => {
  const db = c.get('db');
  const user = c.get('user')!;
  const d = await db.get<Row>('SELECT * FROM deliveries WHERE id = ?', [c.req.param('id')]);
  if (!d) fail(404, 'No encontramos esa entrega.');
  const profile = await db.get<Row>('SELECT * FROM volunteer_profiles WHERE user_id = ? AND active = 1', [user.id]);
  if (!profile) fail(403, 'Primero completa tu perfil de voluntariado.');
  if (!flag(d!.needs_volunteer) || d!.transporter_user_id) fail(409, 'Este traslado ya no está disponible.');
  if (!['pendiente_coordinacion', 'coordinada', 'en_preparacion'].includes(String(d!.status))) fail(409, 'Este traslado ya no está disponible.');
  const phone = (await db.get<{ phone: string }>('SELECT phone FROM users WHERE id = ?', [user.id]))?.phone ?? '';
  const now = laterThan(d!.updated_at);
  const id = String(d!.id);
  const need = (await db.get<Row>('SELECT id, owner_user_id FROM needs WHERE id = ?', [d!.need_id as string]))!;
  const donation = (await db.get<Row>('SELECT id, owner_user_id FROM donations WHERE id = ?', [d!.donation_id as string]))!;
  const body = `${user.name} se ofreció como voluntario para el traslado.`;
  await runAtomic(db, [
    transition(`delivery:${id}:take`, now),
    {
      sql: `UPDATE deliveries SET transporter_user_id = ?, transporter_name = ?, transporter_phone = ?, transport_mode = 'voluntario',
        status = CASE WHEN status = 'pendiente_coordinacion' THEN 'coordinada' ELSE status END, updated_at = ? WHERE id = ?`,
      params: [user.id, user.name, phone, now, id],
    },
    eventStmt(id, 'coordinada', 'Un voluntario tomó el traslado', user.name, now),
    notifyStmt(pubRecipient('need', need), 'entrega', `Entrega ${String(d!.code)}: hay transporte`, body, `#/entrega/${id}`, now),
    notifyStmt(pubRecipient('donation', donation), 'entrega', `Entrega ${String(d!.code)}: hay transporte`, body, `#/entrega/${id}`, now),
  ]);
  return c.json({ ok: true });
});

// El voluntario deja el traslado.
deliveryRoutes.post('/:id/release', requireUser, async (c) => {
  const x = await loadCtx(c, c.req.param('id'));
  if (!x.isTransporter) fail(403, 'Solo quien tomó el traslado puede dejarlo.');
  if (!['pendiente_coordinacion', 'coordinada', 'en_preparacion'].includes(String(x.d.status))) fail(409, 'El traslado ya está en curso.');
  const now = laterThan(x.d.updated_at);
  const id = String(x.d.id);
  await runAtomic(x.db, [
    transition(`delivery:${id}:${String(x.d.updated_at)}`, now),
    { sql: "UPDATE deliveries SET transporter_user_id = NULL, transporter_name = '', transporter_phone = '', updated_at = ? WHERE id = ?", params: [now, id] },
    { sql: 'DELETE FROM state_transitions WHERE key = ?', params: [`delivery:${id}:take`] },
    eventStmt(id, String(x.d.status), 'El voluntario dejó el traslado', x.actor.user!.name, now),
    ...notifyParties(x, `Entrega ${String(x.d.code)}: sin transporte`, 'El voluntario ya no puede hacer el traslado.', now),
  ]);
  return c.json({ ok: true });
});

/** Seguimiento público por código: estados y fechas, sin nombres, teléfonos ni notas. */
export const trackRoutes = new Hono<AppEnv>();

trackRoutes.get('/:code', async (c) => {
  const code = c.req.param('code').trim().toUpperCase();
  const db = c.get('db');
  const d = await db.get<Row>(
    `SELECT d.id, d.code, d.status, d.planned_at, d.dispatched_at, d.received_at, d.created_at, d.updated_at, d.transport_mode,
       n.province_code AS to_province, n.canton_code AS to_canton, dn.province_code AS from_province, dn.canton_code AS from_canton
     FROM deliveries d JOIN needs n ON n.id = d.need_id JOIN donations dn ON dn.id = d.donation_id WHERE d.code = ?`,
    [code],
  );
  if (!d) fail(404, 'No encontramos una entrega con ese código.');
  const events = await db.all<Row>('SELECT status, created_at FROM delivery_events WHERE delivery_id = ? ORDER BY created_at, id', [d!.id as string]);
  const lines = (await linesSummary(db, [String(d!.id)])).get(String(d!.id)) ?? [];
  const received = await db.all<Row>(
    `SELECT ni.label, ni.unit, l.qty_planned, l.qty_received FROM delivery_lines l
     JOIN commitments c ON c.id = l.commitment_id JOIN need_items ni ON ni.id = c.need_item_id WHERE l.delivery_id = ?`,
    [d!.id as string],
  );
  const { id: _id, ...pub } = d!;
  return c.json({
    ...pub,
    from: placeLabel(d!.from_province as string, d!.from_canton as string),
    to: placeLabel(d!.to_province as string, d!.to_canton as string),
    lines: received.map((r) => ({ label: r.label, unit: r.unit, qty_planned: n(r.qty_planned), qty_received: n(r.qty_received) })),
    events,
    items_count: lines.length,
  });
});
