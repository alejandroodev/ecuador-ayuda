// Necesidades y donaciones: comparten casi todo, así que se definen juntas.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import {
  BENEFICIARY_TYPES,
  CATEGORIES,
  DELIVERY_MODES,
  DONATION_OPEN,
  MAX_ITEMS,
  NEED_OPEN,
  UNITS,
  URGENCIES,
  DONATION_STATUSES,
  NEED_STATUSES,
} from '../../shared/constants.js';
import { isValidCanton } from '../../shared/territory.js';
import { roundCoord, haversineKm } from '../../shared/geo.js';
import { actorLabel, canCoordinate, getActor, newManageToken, ownsPub, seesStock, sha256Hex } from '../access.js';
import {
  KINDS,
  loadItems,
  maybeMaintain,
  movementStmt,
  statusStmt,
  type PubKind,
} from '../domain.js';
import {
  fail,
  flag,
  insertStmt,
  isoDateSchema,
  latSchema,
  lngSchema,
  marks,
  newId,
  nowIso,
  optionalText,
  parseLimit,
  parseOffset,
  phoneSchema,
  qtySchema,
  rateLimit,
  readJson,
  readPublicForm,
  runAtomic,
  updateStmt,
  verifyTurnstile,
} from '../http.js';
import { privatePub, publicPub, pubSelect, PUBLIC_WHERE } from '../privacy.js';
import { findMatches } from '../matching.js';

// ---------- Esquemas ----------
export const itemInput = z.object({
  product_id: z.string().max(60).nullable().optional(),
  category: z.enum(CATEGORIES).optional(),
  label: z.string().trim().min(2).max(80).optional(),
  unit: z.enum(UNITS),
  qty: qtySchema,
  expires_at: isoDateSchema.nullable().optional(),
});
export type ItemInput = z.output<typeof itemInput>;

const placeFields = {
  province_code: z.string().regex(/^\d{2}$/),
  canton_code: z.string().regex(/^\d{4}$/),
  locality: optionalText(120),
  address: optionalText(200),
  lat: latSchema.nullable().optional(),
  lng: lngSchema.nullable().optional(),
};

export const contactFields = {
  contact_name: z.string().trim().min(2, 'Escribe un nombre de contacto').max(80),
  contact_phone: phoneSchema,
  share_contact: z.boolean().optional(),
};

const baseCreate = {
  title: z.string().trim().min(3).max(120),
  description: optionalText(1500),
  ...placeFields,
  ...contactFields,
  org_id: z.string().max(64).nullable().optional(),
  items: z.array(itemInput).min(1, 'Agrega al menos un producto').max(MAX_ITEMS),
  publish: z.boolean().optional(),
  consent: z.literal(true, { error: 'Debes aceptar el aviso de privacidad para publicar.' }),
  turnstile_token: z.string().max(4096).optional(),
};

const needExtra = {
  beneficiary_type: z.enum(BENEFICIARY_TYPES),
  people_count: z.number().int().min(1).max(1_000_000).nullable().optional(),
  urgency: z.enum(URGENCIES),
  needed_by: isoDateSchema.nullable().optional(),
};
const donationExtra = {
  delivery_mode: z.enum(DELIVERY_MODES),
  point_id: z.string().max(64).nullable().optional(),
  available_from: isoDateSchema.nullable().optional(),
  available_until: isoDateSchema.nullable().optional(),
};

const createSchemas = {
  need: z.object({ ...baseCreate, ...needExtra }),
  donation: z.object({ ...baseCreate, ...donationExtra }),
};

const updateSchemas = {
  need: z.object({
    title: z.string().trim().min(3).max(120).optional(),
    description: optionalText(1500),
    ...partial(placeFields),
    contact_name: contactFields.contact_name.optional(),
    contact_phone: phoneSchema.optional(),
    share_contact: z.boolean().optional(),
    beneficiary_type: z.enum(BENEFICIARY_TYPES).optional(),
    people_count: z.number().int().min(1).max(1_000_000).nullable().optional(),
    urgency: z.enum(URGENCIES).optional(),
    needed_by: isoDateSchema.nullable().optional(),
    status: z.enum(['abierta', 'cerrada']).optional(),
  }),
  donation: z.object({
    title: z.string().trim().min(3).max(120).optional(),
    description: optionalText(1500),
    ...partial(placeFields),
    contact_name: contactFields.contact_name.optional(),
    contact_phone: phoneSchema.optional(),
    share_contact: z.boolean().optional(),
    delivery_mode: z.enum(DELIVERY_MODES).optional(),
    point_id: z.string().max(64).nullable().optional(),
    available_from: isoDateSchema.nullable().optional(),
    available_until: isoDateSchema.nullable().optional(),
    status: z.enum(['disponible', 'cancelada']).optional(),
  }),
};

function partial<T extends Record<string, z.ZodType>>(shape: T) {
  return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> };
}

const EDITABLE: Record<PubKind, string[]> = {
  need: [
    'title', 'description', 'province_code', 'canton_code', 'locality', 'address', 'lat', 'lng',
    'contact_name', 'contact_phone', 'share_contact', 'beneficiary_type', 'people_count', 'urgency', 'needed_by',
  ],
  donation: [
    'title', 'description', 'province_code', 'canton_code', 'locality', 'address', 'lat', 'lng',
    'contact_name', 'contact_phone', 'share_contact', 'delivery_mode', 'point_id', 'available_from', 'available_until',
  ],
};

// ---------- Ayudas compartidas ----------
export interface ResolvedItem {
  product_id: string | null;
  category: string;
  label: string;
  unit: string;
  qty: number;
  expires_at: string | null;
}

/** Valida los productos contra el catálogo; los que no están en él necesitan categoría y nombre. */
export async function resolveItems(db: Db, items: ItemInput[]): Promise<ResolvedItem[]> {
  const ids = [...new Set(items.map((i) => i.product_id).filter((v): v is string => Boolean(v)))];
  const products = new Map<string, Row>();
  if (ids.length) {
    for (const p of await db.all<Row>(`SELECT * FROM catalog_products WHERE active = 1 AND id IN (${marks(ids.length)})`, ids)) {
      products.set(String(p.id), p);
    }
  }
  return items.map((i, n) => {
    if (i.product_id) {
      const p = products.get(i.product_id);
      if (!p) fail(400, `El producto ${n + 1} no está en el catálogo.`);
      return {
        product_id: i.product_id,
        category: String(p!.category),
        label: i.label && i.label.length >= 2 ? i.label : String(p!.name),
        unit: i.unit,
        qty: i.qty,
        expires_at: i.expires_at ?? null,
      };
    }
    if (!i.category || !i.label) fail(400, `Indica la categoría y el nombre del producto ${n + 1}.`);
    return { product_id: null, category: i.category!, label: i.label!, unit: i.unit, qty: i.qty, expires_at: i.expires_at ?? null };
  });
}

export function itemInsert(kind: PubKind, pubId: string, it: ResolvedItem, sort: number): { id: string; stmt: Statement } {
  const k = KINDS[kind];
  const id = newId();
  const row: Record<string, string | number | null> = {
    id,
    [k.fk]: pubId,
    product_id: it.product_id,
    category: it.category,
    label: it.label,
    unit: it.unit,
    [k.total]: it.qty,
    sort,
  };
  if (kind === 'donation') row.expires_at = it.expires_at;
  return { id, stmt: insertStmt(k.items, row) };
}

export function checkPlace(b: { province_code?: string; canton_code?: string; lat?: number | null; lng?: number | null }) {
  if (b.province_code !== undefined || b.canton_code !== undefined) {
    if (!b.province_code || !b.canton_code || !isValidCanton(b.province_code, b.canton_code)) {
      fail(400, 'Elige una provincia y un cantón válidos.');
    }
  }
  if ((b.lat === null || b.lat === undefined) !== (b.lng === null || b.lng === undefined)) fail(400, 'La ubicación está incompleta.');
}

export async function loadPub(db: Db, kind: PubKind, id: string): Promise<Row | null> {
  return db.get<Row>(`${pubSelect(KINDS[kind].table)} WHERE p.id = ?`, [id]);
}

export const isPublic = (r: Row) => !flag(r.hidden) && r.status !== 'borrador' && r.verification_status !== 'rechazada';

export async function publicPhotos(db: Db, kind: PubKind, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const rows = await db.all<{ id: string; entity_id: string }>(
    `SELECT id, entity_id FROM files WHERE entity_type = ? AND visibility = 'publica' AND entity_id IN (${marks(ids.length)}) ORDER BY created_at`,
    [kind, ...ids],
  );
  for (const r of rows) {
    if (!out.has(r.entity_id)) out.set(r.entity_id, []);
    out.get(r.entity_id)!.push(r.id);
  }
  return out;
}

/** ¿La persona tiene un compromiso aceptado con la otra parte de esta publicación? */
async function isCounterpart(db: Db, a: Actor, kind: PubKind, pubId: string): Promise<boolean> {
  const other: PubKind = kind === 'need' ? 'donation' : 'need';
  const ko = KINDS[other];
  const rows = await db.all<Row>(
    `SELECT DISTINCT o.id, o.owner_user_id, o.org_id, o.manage_token_hash FROM commitments c
     JOIN ${ko.table} o ON o.id = c.${ko.fk}
     WHERE c.${KINDS[kind].fk} = ? AND c.status IN ('aceptado', 'cumplido')`,
    [pubId],
  );
  if (rows.some((r) => ownsPub(a, r))) return true;
  if (a.user) {
    const t = await db.get(
      `SELECT 1 AS ok FROM deliveries WHERE ${KINDS[kind].fk} = ? AND transporter_user_id = ? AND status <> 'cancelada'`,
      [pubId, a.user.id],
    );
    if (t) return true;
  }
  return false;
}

function viewerOf(a: Actor, r: Row) {
  return { owner: ownsPub(a, r), staff: a.isStaff, can_coordinate: canCoordinate(a, r) };
}

// ---------- Rutas ----------
export function publicationRoutes(kind: PubKind) {
  const k = KINDS[kind];
  const routes = new Hono<AppEnv>();
  const createSchema = createSchemas[kind];
  const updateSchema = updateSchemas[kind];
  const statuses = (kind === 'need' ? NEED_STATUSES : DONATION_STATUSES) as readonly string[];
  const openStatuses = (kind === 'need' ? NEED_OPEN : DONATION_OPEN) as readonly string[];

  async function mustLoad(c: AppContext, id: string): Promise<Row> {
    const r = await loadPub(c.get('db'), kind, id);
    if (!r) fail(404, kind === 'need' ? 'No encontramos esa necesidad.' : 'No encontramos esa donación.');
    return r!;
  }

  async function mustOwn(c: AppContext, id: string): Promise<{ row: Row; actor: Actor }> {
    const row = await mustLoad(c, id);
    const actor = await getActor(c);
    if (!ownsPub(actor, row)) fail(403, 'Solo quien publicó puede hacer esto. Usa tu cuenta o el enlace de gestión.');
    return { row, actor };
  }

  // Lista pública con filtros.
  routes.get('/', async (c) => {
    const db = c.get('db');
    await maybeMaintain(db);
    const q = c.req.query();
    const where = [PUBLIC_WHERE];
    const params: (string | number)[] = [];
    if (q.status === 'todas') {
      /* cualquier estado público */
    } else if (q.status && statuses.includes(q.status) && q.status !== 'borrador') {
      where.push('p.status = ?');
      params.push(q.status);
    } else {
      where.push(`p.status IN (${openStatuses.map((s) => `'${s}'`).join(', ')})`);
    }
    if (q.province) {
      where.push('p.province_code = ?');
      params.push(q.province);
    }
    if (q.canton) {
      where.push('p.canton_code = ?');
      params.push(q.canton);
    }
    if (kind === 'need' && q.urgency && (URGENCIES as readonly string[]).includes(q.urgency)) {
      where.push('p.urgency = ?');
      params.push(q.urgency);
    }
    if (q.verified === '1') where.push("p.verification_status = 'verificada'");
    if (q.org) {
      where.push('p.org_id = ?');
      params.push(q.org);
    }
    if (q.category && (CATEGORIES as readonly string[]).includes(q.category)) {
      where.push(`EXISTS (SELECT 1 FROM ${k.items} i WHERE i.${k.fk} = p.id AND i.category = ?)`);
      params.push(q.category);
    }
    if (q.product) {
      where.push(`EXISTS (SELECT 1 FROM ${k.items} i WHERE i.${k.fk} = p.id AND i.product_id = ?)`);
      params.push(q.product);
    }
    if (q.q && q.q.trim()) {
      const like = `%${q.q.trim().toLowerCase().slice(0, 60)}%`;
      where.push(
        `(LOWER(p.title) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(p.locality) LIKE ? OR EXISTS (SELECT 1 FROM ${k.items} i WHERE i.${k.fk} = p.id AND LOWER(i.label) LIKE ?))`,
      );
      params.push(like, like, like, like);
    }
    const whereSql = where.join(' AND ');
    const limit = parseLimit(q.limit, 30, 100);
    const offset = parseOffset(q.offset);
    const lat = Number(q.lat);
    const lng = Number(q.lng);
    const near = q.sort === 'cerca' && Number.isFinite(lat) && Number.isFinite(lng);

    let order = 'p.created_at DESC';
    if (kind === 'need' && q.sort === 'urgencia') {
      order = "CASE p.urgency WHEN 'critica' THEN 3 WHEN 'alta' THEN 2 WHEN 'media' THEN 1 ELSE 0 END DESC, p.created_at DESC";
    }

    const total = Number(
      (await db.get<{ n: number }>(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ${k.table} p WHERE ${whereSql}`, params))?.n ?? 0,
    );
    let rows: Row[];
    let distances = new Map<string, number>();
    if (near) {
      // La distancia se calcula con la ubicación aproximada pública, la misma que ve todo el mundo.
      const all = await db.all<Row>(`${pubSelect(k.table)} WHERE ${whereSql} ORDER BY p.created_at DESC LIMIT 2000`, params);
      for (const r of all) {
        const rl = roundCoord(r.lat as number | null);
        const rg = roundCoord(r.lng as number | null);
        if (rl !== null && rg !== null) distances.set(String(r.id), haversineKm(lat, lng, rl, rg));
      }
      all.sort((a, b) => (distances.get(String(a.id)) ?? 1e9) - (distances.get(String(b.id)) ?? 1e9));
      rows = all.slice(offset, offset + limit);
    } else {
      rows = await db.all<Row>(`${pubSelect(k.table)} WHERE ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, limit, offset]);
      distances = new Map();
    }
    const ids = rows.map((r) => String(r.id));
    const items = await loadItems(db, kind, ids);
    const photos = await publicPhotos(db, kind, ids);
    // Inventarios de centros: las cantidades solo para quien puede pedirles o los gestiona.
    const stock = kind === 'donation' && rows.some((r) => flag(r.inventory)) ? await seesStock(c) : false;
    const listActor = stock ? null : kind === 'donation' && rows.some((r) => flag(r.inventory)) ? await getActor(c) : null;
    return c.json({
      total,
      items: rows.map((r) => ({
        ...publicPub(kind, r, items.get(String(r.id)) ?? [], (photos.get(String(r.id)) ?? []).slice(0, 1), {
          showStock: stock || Boolean(listActor && ownsPub(listActor, r)),
        }),
        distance_km: distances.has(String(r.id)) ? Math.round(distances.get(String(r.id))! * 10) / 10 : null,
      })),
    });
  });

  // Crear (con o sin cuenta).
  routes.post('/', async (c) => {
    await rateLimit(c, `crear-${kind}`, 15, 3600);
    const b = await readPublicForm(c, createSchema);
    if (!b) return c.json({ id: newId() }, 201);
    await verifyTurnstile(c, b.turnstile_token);
    checkPlace(b);
    const db = c.get('db');
    const actor = await getActor(c);
    if (b.org_id && !actor.orgs.has(b.org_id)) fail(403, 'Solo los miembros de la organización pueden publicar en su nombre.');
    const d = b as Record<string, unknown>;
    if (kind === 'donation' && d.point_id && !(await db.get('SELECT id FROM collection_points WHERE id = ? AND active = 1', [d.point_id as string]))) {
      fail(400, 'El centro de acopio no existe.');
    }
    const resolved = await resolveItems(db, b.items);
    const now = nowIso();
    const id = newId();
    const token = actor.user ? null : newManageToken();
    const row: Record<string, string | number | boolean | null | undefined> = {
      id,
      title: b.title,
      description: b.description ?? '',
      province_code: b.province_code,
      canton_code: b.canton_code,
      locality: b.locality ?? '',
      address: b.address ?? '',
      lat: b.lat ?? null,
      lng: b.lng ?? null,
      status: b.publish === false ? 'borrador' : kind === 'need' ? 'abierta' : 'disponible',
      owner_user_id: actor.user?.id ?? null,
      org_id: b.org_id ?? null,
      manage_token_hash: token ? await sha256Hex(token) : null,
      contact_name: b.contact_name,
      contact_phone: b.contact_phone,
      share_contact: b.share_contact ?? false,
      confirmed_at: now,
      created_at: now,
      updated_at: now,
    };
    if (kind === 'need') {
      Object.assign(row, {
        beneficiary_type: d.beneficiary_type,
        people_count: (d.people_count as number | null | undefined) ?? null,
        urgency: d.urgency,
        needed_by: (d.needed_by as string | null | undefined) ?? null,
      });
    } else {
      Object.assign(row, {
        delivery_mode: d.delivery_mode,
        point_id: (d.point_id as string | null | undefined) ?? null,
        available_from: (d.available_from as string | null | undefined) ?? null,
        available_until: (d.available_until as string | null | undefined) ?? null,
      });
    }
    const stmts: Statement[] = [insertStmt(k.table, row)];
    const label = actorLabel(actor, kind);
    resolved.forEach((it, n) => {
      const ins = itemInsert(kind, id, it, n);
      stmts.push(ins.stmt);
      stmts.push(
        movementStmt({ kind: 'publicacion', qty: it.qty, [`${kind}_id`]: id, [`${kind}_item_id`]: ins.id, actor: label, actor_user_id: actor.user?.id }, now),
      );
    });
    await runAtomic(db, stmts);
    return c.json({ id, manage_token: token }, 201);
  });

  // Detalle público.
  routes.get('/:id', async (c) => {
    const db = c.get('db');
    const row = await mustLoad(c, c.req.param('id'));
    const actor = await getActor(c);
    if (!isPublic(row) && !canCoordinate(actor, row)) fail(404, kind === 'need' ? 'No encontramos esa necesidad.' : 'No encontramos esa donación.');
    const id = String(row.id);
    const items = (await loadItems(db, kind, [id])).get(id) ?? [];
    const photos = (await publicPhotos(db, kind, [id])).get(id) ?? [];
    const activity = await db.get<Row>(
      `SELECT
        (SELECT CAST(COUNT(*) AS INTEGER) FROM commitments WHERE ${k.fk} = ? AND status = 'propuesto') AS proposed,
        (SELECT CAST(COUNT(*) AS INTEGER) FROM commitments WHERE ${k.fk} = ? AND status IN ('aceptado', 'cumplido')) AS accepted,
        (SELECT CAST(COUNT(*) AS INTEGER) FROM deliveries WHERE ${k.fk} = ? AND status <> 'cancelada') AS deliveries,
        (SELECT CAST(COUNT(*) AS INTEGER) FROM deliveries WHERE ${k.fk} = ? AND status IN ('recibida', 'recibida_parcial')) AS received`,
      [id, id, id, id],
    );
    const showStock = kind === 'donation' && flag(row.inventory) ? canCoordinate(actor, row) || (await seesStock(c)) : true;
    return c.json({ ...publicPub(kind, row, items, photos, { showStock }), activity, viewer: viewerOf(actor, row) });
  });

  // Vista de gestión: contacto, compromisos, entregas, verificación e historial.
  routes.get('/:id/manage', async (c) => {
    const db = c.get('db');
    const row = await mustLoad(c, c.req.param('id'));
    const actor = await getActor(c);
    if (!canCoordinate(actor, row)) fail(403, 'Necesitas tu cuenta o el enlace de gestión para ver esto.');
    const id = String(row.id);
    const other: PubKind = kind === 'need' ? 'donation' : 'need';
    const ko = KINDS[other];
    const items = (await loadItems(db, kind, [id])).get(id) ?? [];
    const photos = (await publicPhotos(db, kind, [id])).get(id) ?? [];
    const commitmentRows = await db.all<Row>(
      `SELECT c.*, ni.label AS need_item_label, ni.unit AS unit, di.label AS donation_item_label,
         o.title AS other_title, o.province_code AS other_province, o.canton_code AS other_canton,
         o.verification_status AS other_verification, o.status AS other_status, o.hidden AS other_hidden
       FROM commitments c
       JOIN need_items ni ON ni.id = c.need_item_id
       JOIN donation_items di ON di.id = c.donation_item_id
       JOIN ${ko.table} o ON o.id = c.${ko.fk}
       WHERE c.${k.fk} = ? ORDER BY c.created_at DESC`,
      [id],
    );
    // Fotos públicas de la otra parte (p. ej. lo que ofrece un donante), para decidir sin salir de aquí.
    const visibleOthers = commitmentRows.filter((r) => isPublic({ hidden: r.other_hidden, status: r.other_status, verification_status: r.other_verification }));
    const otherPhotos = await publicPhotos(db, other, [...new Set(visibleOthers.map((r) => String(r[ko.fk])))]);
    const commitments = commitmentRows.map(({ other_hidden: _h, ...r }) => ({ ...r, other_photos: otherPhotos.get(String(r[ko.fk])) ?? [] }));
    const deliveries = await db.all<Row>(
      `SELECT d.id, d.code, d.status, d.planned_at, d.received_at, d.transport_mode, d.needs_volunteer, d.need_id, d.donation_id,
         d.transporter_user_id, d.created_at, d.updated_at, o.title AS other_title
       FROM deliveries d JOIN ${ko.table} o ON o.id = d.${ko.fk}
       WHERE d.${k.fk} = ? ORDER BY d.created_at DESC`,
      [id],
    );
    const verifications = await db.all<Row>(
      'SELECT status, reason, created_at FROM verifications WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC',
      [kind, id],
    );
    const movements = await db.all<Row>(
      `SELECT m.kind, m.qty, m.actor, m.note, m.created_at, m.delivery_id, i.label AS item_label, i.unit AS unit
       FROM quantity_movements m LEFT JOIN ${k.items} i ON i.id = m.${kind}_item_id
       WHERE m.${k.fk} = ? ORDER BY m.created_at DESC LIMIT 100`,
      [id],
    );
    const conversations = await db.all<Row>(
      `SELECT cv.id, cv.need_id, cv.donation_id, cv.user_id, cv.last_message_at,
         (SELECT title FROM ${ko.table} WHERE id = cv.${ko.fk}) AS other_title
       FROM conversations cv WHERE cv.${k.fk} = ? ORDER BY cv.last_message_at DESC`,
      [id],
    );
    return c.json({
      pub: privatePub(kind, row, items, photos),
      commitments,
      deliveries,
      verifications,
      movements,
      conversations,
      viewer: viewerOf(actor, row),
    });
  });

  // Editar datos y estado (solo quien publicó).
  routes.patch('/:id', async (c) => {
    const db = c.get('db');
    const { row } = await mustOwn(c, c.req.param('id'));
    const b = (await readJson(c, updateSchema)) as Record<string, unknown> & { status?: string };
    checkPlace({
      province_code: (b.province_code as string | undefined) ?? (b.canton_code !== undefined ? String(row.province_code) : undefined),
      canton_code: (b.canton_code as string | undefined) ?? (b.province_code !== undefined ? String(row.canton_code) : undefined),
      lat: b.lat === undefined ? (row.lat as number | null) : (b.lat as number | null),
      lng: b.lng === undefined ? (row.lng as number | null) : (b.lng as number | null),
    });
    if (kind === 'donation' && b.point_id && !(await db.get('SELECT id FROM collection_points WHERE id = ? AND active = 1', [b.point_id as string]))) {
      fail(400, 'El centro de acopio no existe.');
    }
    const id = String(row.id);
    const now = nowIso();
    const stmts: Statement[] = [];
    const upd = updateStmt(k.table, id, b, EDITABLE[kind], now);
    if (upd) stmts.push(upd);

    if (b.status) {
      const current = String(row.status);
      const reopen = b.status === 'abierta' || b.status === 'disponible';
      if (reopen) {
        if (current === 'rechazada' || row.verification_status === 'rechazada') fail(409, 'Esta publicación fue rechazada por verificación.');
        if (current === 'cancelada') fail(409, 'Una donación cancelada no se puede reabrir: publica una nueva.');
        const deadline = kind === 'need' ? (b.needed_by === undefined ? row.needed_by : b.needed_by) : b.available_until === undefined ? row.available_until : b.available_until;
        if (deadline && String(deadline) < now) fail(400, kind === 'need' ? 'Actualiza la fecha límite antes de reabrir.' : 'Actualiza la fecha de disponibilidad antes de reabrir.');
        stmts.push({ sql: `UPDATE ${k.table} SET status = ?, closed_at = NULL, confirmed_at = ?, updated_at = ? WHERE id = ?`, params: [b.status, now, now, id] });
        stmts.push(statusStmt(kind, id, now));
      } else {
        // Cerrar o cancelar: no puede quedar nada aceptado pendiente de entrega.
        const pending = await db.get<{ n: number }>(
          `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM commitments WHERE ${k.fk} = ? AND status = 'aceptado' AND qty_delivered < qty`,
          [id],
        );
        if (Number(pending?.n ?? 0) > 0) {
          fail(409, 'Hay compromisos aceptados pendientes de entrega. Recíbelos o cancélalos antes de cerrar.');
        }
        stmts.push({ sql: `UPDATE ${k.table} SET status = ?, closed_at = ?, updated_at = ? WHERE id = ?`, params: [b.status, now, now, id] });
        stmts.push({
          sql: `UPDATE commitments SET status = 'cancelado', reason = ?, updated_at = ? WHERE ${k.fk} = ? AND status = 'propuesto'`,
          params: ['La publicación se cerró', now, id],
        });
      }
    }
    if (!stmts.length) fail(400, 'No hay cambios.');
    // Editar también confirma que sigue vigente.
    stmts.push({ sql: `UPDATE ${k.table} SET confirmed_at = ? WHERE id = ?`, params: [now, id] });
    await runAtomic(db, stmts);
    return c.json({ ok: true });
  });

  // Confirmar que la publicación sigue vigente.
  routes.post('/:id/confirm', async (c) => {
    const { row } = await mustOwn(c, c.req.param('id'));
    const now = nowIso();
    await c.get('db').run(`UPDATE ${k.table} SET confirmed_at = ?, updated_at = ? WHERE id = ?`, [now, now, row.id as string]);
    return c.json({ ok: true, confirmed_at: now });
  });

  // Agregar un producto.
  routes.post('/:id/items', async (c) => {
    const db = c.get('db');
    const { row, actor } = await mustOwn(c, c.req.param('id'));
    const b = await readJson(c, itemInput);
    const count = await db.get<{ n: number }>(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ${k.items} WHERE ${k.fk} = ?`, [row.id as string]);
    if (Number(count?.n ?? 0) >= MAX_ITEMS) fail(400, `Máximo ${MAX_ITEMS} productos por publicación.`);
    const [it] = await resolveItems(db, [b]);
    const now = nowIso();
    const id = String(row.id);
    const ins = itemInsert(kind, id, it, Number(count?.n ?? 0));
    await runAtomic(db, [
      ins.stmt,
      movementStmt({ kind: 'publicacion', qty: it.qty, [`${kind}_id`]: id, [`${kind}_item_id`]: ins.id, actor: actorLabel(actor, kind), actor_user_id: actor.user?.id }, now),
      statusStmt(kind, id, now),
    ]);
    return c.json({ id: ins.id }, 201);
  });

  // Cambiar la cantidad de un producto (nunca por debajo de lo ya comprometido o recibido).
  routes.patch('/:id/items/:itemId', async (c) => {
    const db = c.get('db');
    const { row, actor } = await mustOwn(c, c.req.param('id'));
    const b = await readJson(c, z.object({ qty: qtySchema, note: optionalText(200) }));
    const item = await db.get<Row>(`SELECT * FROM ${k.items} WHERE id = ? AND ${k.fk} = ?`, [c.req.param('itemId'), row.id as string]);
    if (!item) fail(404, 'Producto no encontrado.');
    const floor = Number(item!.qty_committed) + Number(item![k.done]);
    if (b.qty < floor) fail(409, `No puedes bajar de ${floor}: ya está comprometido o recibido.`);
    const delta = b.qty - Number(item![k.total]);
    if (delta === 0) return c.json({ ok: true });
    const now = nowIso();
    const id = String(row.id);
    await runAtomic(db, [
      { sql: `UPDATE ${k.items} SET ${k.total} = ? WHERE id = ?`, params: [b.qty, item!.id as string] },
      movementStmt(
        { kind: 'ajuste', qty: delta, [`${kind}_id`]: id, [`${kind}_item_id`]: String(item!.id), actor: actorLabel(actor, kind), actor_user_id: actor.user?.id, note: b.note },
        now,
      ),
      statusStmt(kind, id, now),
      { sql: `UPDATE ${k.table} SET confirmed_at = ? WHERE id = ?`, params: [now, id] },
    ]);
    return c.json({ ok: true });
  });

  // Quitar un producto sin compromisos.
  routes.delete('/:id/items/:itemId', async (c) => {
    const db = c.get('db');
    const { row } = await mustOwn(c, c.req.param('id'));
    const id = String(row.id);
    const itemId = c.req.param('itemId');
    const item = await db.get<Row>(`SELECT id FROM ${k.items} WHERE id = ? AND ${k.fk} = ?`, [itemId, id]);
    if (!item) fail(404, 'Producto no encontrado.');
    const used = await db.get(`SELECT 1 AS ok FROM commitments WHERE ${kind}_item_id = ?`, [itemId]);
    if (used) fail(409, 'Este producto ya tiene ofrecimientos o compromisos: cambia su cantidad en vez de quitarlo.');
    const count = await db.get<{ n: number }>(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ${k.items} WHERE ${k.fk} = ?`, [id]);
    if (Number(count?.n ?? 0) <= 1) fail(409, 'Debe quedar al menos un producto.');
    const now = nowIso();
    await runAtomic(db, [{ sql: `DELETE FROM ${k.items} WHERE id = ?`, params: [itemId] }, statusStmt(kind, id, now)]);
    return c.json({ ok: true });
  });

  // Contacto: solo para la contraparte con un compromiso aceptado (si se autorizó) o el personal.
  routes.get('/:id/contact', async (c) => {
    const db = c.get('db');
    const row = await mustLoad(c, c.req.param('id'));
    const actor = await getActor(c);
    const id = String(row.id);
    const allowed = actor.isStaff || ownsPub(actor, row) || (flag(row.share_contact) && (await isCounterpart(db, actor, kind, id)));
    if (!allowed) {
      fail(
        403,
        'El contacto se comparte solo cuando hay un compromiso aceptado y la persona lo autorizó. Mientras tanto, escríbele por mensajes.',
      );
    }
    if (!ownsPub(actor, row)) {
      await db.run('INSERT INTO contact_access (id, entity_type, entity_id, viewer, created_at) VALUES (?, ?, ?, ?, ?)', [
        newId(),
        kind,
        id,
        actor.user ? `user:${actor.user.id}` : 'enlace',
        nowIso(),
      ]);
    }
    return c.json({
      contact_name: row.contact_name,
      contact_phone: row.contact_phone,
      address: row.address,
      lat: row.lat ?? null,
      lng: row.lng ?? null,
    });
  });

  // Coincidencias sugeridas.
  routes.get('/:id/matches', async (c) => {
    const db = c.get('db');
    const row = await mustLoad(c, c.req.param('id'));
    const actor = await getActor(c);
    if (!isPublic(row) && !canCoordinate(actor, row)) fail(404, 'No encontrada.');
    const items = (await loadItems(db, kind, [String(row.id)])).get(String(row.id)) ?? [];
    const found = await findMatches(db, kind, row, items);
    // Lo que un centro tiene en su inventario no se muestra en cantidades a cualquiera.
    if (kind === 'need' && found.some((m) => m.pub.inventory) && !(canCoordinate(actor, row) || (await seesStock(c)))) {
      for (const m of found) if (m.pub.inventory) for (const l of m.lines) Object.assign(l, { qty_suggested: null, qty_hidden: true });
    }
    return c.json({ items: found });
  });

  return routes;
}

export const needRoutes = publicationRoutes('need');
export const donationRoutes = publicationRoutes('donation');
