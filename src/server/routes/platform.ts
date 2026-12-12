// Catálogo, estadísticas públicas, mapa nacional, panel personal y administración.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  DONATION_OPEN,
  NEED_OPEN,
  ROLES,
  UNITS,
  UNIT_LABELS,
  URGENCIES,
} from '../../shared/constants.js';
import { getProvince } from '../../shared/territory.js';
import { roundCoord } from '../../shared/geo.js';
import { getActor, ownsPub, requireAdmin, requireStaff } from '../access.js';
import { hashPassword } from '../auth.js';
import { auditStmt, loadItems, maybeMaintain, type PubKind } from '../domain.js';
import { fail, idSchema, marks, nowIso, optionalText, parseLimit, readJson } from '../http.js';
import { privatePub, publicPoint, publicPub, pubSelect, PUBLIC_WHERE } from '../privacy.js';
import { publicPhotos } from './publications.js';

const inList = (values: readonly string[]) => values.map((s) => `'${s}'`).join(', ');
const OPEN_NEEDS = `p.status IN (${inList(NEED_OPEN)})`;
const OPEN_DONATIONS = `p.status IN (${inList(DONATION_OPEN)})`;
const int = (v: unknown) => Number(v ?? 0);

// ---------- Catálogo ----------
export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.get('/', async (c) => {
  const products = await c
    .get('db')
    .all<Row>('SELECT id, category, name, default_unit FROM catalog_products WHERE active = 1 ORDER BY category, sort, name');
  c.header('Cache-Control', 'public, max-age=600');
  return c.json({
    categories: CATEGORIES.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
    units: UNITS.map((id) => ({ id, label: UNIT_LABELS[id] })),
    products,
  });
});

// ---------- Zonas (cantones) ----------
// Dónde falta y qué falta, por cantón: para elegir un sector y ayudar a varias necesidades de una vez.
// Solo datos públicos: conteos y cantidades, sin nombres ni ubicaciones exactas.
export const zoneRoutes = new Hono<AppEnv>();

zoneRoutes.get('/', async (c) => {
  const db = c.get('db');
  await maybeMaintain(db);
  const province = c.req.query('province');
  const pf = province && /^\d{2}$/.test(province) ? ' AND p.province_code = ?' : '';
  const pp = pf ? [province!] : [];
  const zones = await db.all<Row>(
    `SELECT p.province_code, p.canton_code, CAST(COUNT(*) AS INTEGER) AS needs,
       CAST(SUM(CASE WHEN p.urgency = 'critica' THEN 1 ELSE 0 END) AS INTEGER) AS critical,
       CAST(SUM(CASE WHEN p.urgency = 'alta' THEN 1 ELSE 0 END) AS INTEGER) AS high,
       CAST(SUM(COALESCE(p.people_count, 0)) AS INTEGER) AS people,
       MAX(p.created_at) AS last_at
     FROM needs p WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS}${pf}
     GROUP BY p.province_code, p.canton_code`,
    pp,
  );
  // Lo que falta en cada cantón, sumado por producto y unidad (no se suman litros con kits).
  const items = await db.all<Row>(
    `SELECT p.province_code, p.canton_code, i.product_id, MIN(i.label) AS label, MIN(i.category) AS category, i.unit,
       CAST(SUM(i.qty_requested - i.qty_committed - i.qty_received) AS INTEGER) AS pending,
       CAST(COUNT(DISTINCT p.id) AS INTEGER) AS needs
     FROM need_items i JOIN needs p ON p.id = i.need_id
     WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS}${pf} AND i.qty_requested - i.qty_committed - i.qty_received > 0
     GROUP BY p.province_code, p.canton_code, COALESCE(i.product_id, LOWER(i.label)), i.product_id, i.unit`,
    pp,
  );
  const byZone = new Map<string, Row[]>();
  for (const it of items) {
    const k = `${it.canton_code}`;
    if (!byZone.has(k)) byZone.set(k, []);
    byZone.get(k)!.push(it);
  }
  const out = zones
    .map((z) => ({
      province_code: String(z.province_code),
      canton_code: String(z.canton_code),
      needs: int(z.needs),
      critical: int(z.critical),
      high: int(z.high),
      people: int(z.people),
      last_at: z.last_at,
      // Lo que más necesidades piden primero.
      items: (byZone.get(String(z.canton_code)) ?? [])
        .sort((a, b) => int(b.needs) - int(a.needs) || int(b.pending) - int(a.pending))
        .slice(0, 6)
        .map((it) => ({ product_id: it.product_id ?? null, label: it.label, category: it.category, unit: it.unit, pending: int(it.pending), needs: int(it.needs) })),
    }))
    .sort((a, b) => b.critical - a.critical || b.high - a.high || b.needs - a.needs);
  c.header('Cache-Control', 'public, max-age=60');
  return c.json({ items: out });
});

// ---------- Estadísticas públicas ----------
// Solo cuenta como "recibido" lo que confirmó quien recibe (movimientos de recepción).
export const statsRoutes = new Hono<AppEnv>();

statsRoutes.get('/', async (c) => {
  const db = c.get('db');
  await maybeMaintain(db);
  const province = c.req.query('province');
  const pf = province ? ' AND p.province_code = ?' : '';
  const pp = province ? [province] : [];
  const one = async (sql: string, params: (string | number)[] = []) => int((await db.get<{ n: number }>(sql, params))?.n);

  const [needsOpen, needsCritical, needsCovered, needsTotal, donationsOpen, donationsTotal] = await Promise.all([
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs p WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS}${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs p WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS} AND p.urgency = 'critica'${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs p WHERE ${PUBLIC_WHERE} AND p.status = 'cubierta'${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs p WHERE ${PUBLIC_WHERE}${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM donations p WHERE ${PUBLIC_WHERE} AND ${OPEN_DONATIONS}${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM donations p WHERE ${PUBLIC_WHERE}${pf}`, pp),
  ]);
  const [deliveriesDone, deliveriesActive, orgsVerified, points, volunteers] = await Promise.all([
    one(
      `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM deliveries d JOIN needs p ON p.id = d.need_id WHERE d.status IN ('recibida', 'recibida_parcial')${pf}`,
      pp,
    ),
    one(
      `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM deliveries d JOIN needs p ON p.id = d.need_id
       WHERE d.status IN ('pendiente_coordinacion', 'coordinada', 'en_preparacion', 'despachada', 'en_transito', 'con_incidencia')${pf}`,
      pp,
    ),
    one(
      `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM organizations p WHERE p.hidden = 0 AND p.verification_status = 'verificada'${pf}`,
      pp,
    ),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM collection_points p WHERE p.active = 1${pf}`, pp),
    one(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM volunteer_profiles p WHERE p.active = 1${pf}`, pp),
  ]);
  // Reparto directo en los centros de acopio (sin una necesidad publicada): se cuenta aparte.
  const distributed = await one(
    `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM quantity_movements m JOIN donations p ON p.id = m.donation_id WHERE m.kind = 'reparto'${pf}`,
    pp,
  );

  // Cantidades por unidad: lo pedido que falta, lo ofrecido, lo comprometido y lo recibido.
  const byUnitRows = await db.all<Row>(
    `SELECT unit, CAST(SUM(pending) AS INTEGER) AS pending, CAST(SUM(offered) AS INTEGER) AS offered,
        CAST(SUM(committed) AS INTEGER) AS committed, CAST(SUM(received) AS INTEGER) AS received,
        CAST(SUM(distributed) AS INTEGER) AS distributed
     FROM (
       SELECT i.unit, i.qty_requested - i.qty_committed - i.qty_received AS pending, 0 AS offered, i.qty_committed AS committed, 0 AS received, 0 AS distributed
         FROM need_items i JOIN needs p ON p.id = i.need_id WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS}${pf}
       UNION ALL
       SELECT i.unit, 0, i.qty_available - i.qty_committed - i.qty_delivered, 0, 0, 0
         FROM donation_items i JOIN donations p ON p.id = i.donation_id WHERE ${PUBLIC_WHERE} AND ${OPEN_DONATIONS}${pf}
       UNION ALL
       SELECT i.unit, 0, 0, 0, m.qty, 0
         FROM quantity_movements m JOIN need_items i ON i.id = m.need_item_id JOIN needs p ON p.id = m.need_id
         WHERE m.kind = 'recepcion'${pf}
       UNION ALL
       SELECT i.unit, 0, 0, 0, 0, -m.qty
         FROM quantity_movements m JOIN donation_items i ON i.id = m.donation_item_id JOIN donations p ON p.id = m.donation_id
         WHERE m.kind = 'reparto'${pf}
     ) t GROUP BY unit ORDER BY SUM(received) + SUM(distributed) + SUM(committed) + SUM(pending) DESC LIMIT 12`,
    [...pp, ...pp, ...pp, ...pp],
  );

  const byProvince = province
    ? []
    : await db.all<Row>(
        `SELECT p.province_code,
           CAST(SUM(CASE WHEN ${OPEN_NEEDS} THEN 1 ELSE 0 END) AS INTEGER) AS open,
           CAST(SUM(CASE WHEN ${OPEN_NEEDS} AND p.urgency = 'critica' THEN 1 ELSE 0 END) AS INTEGER) AS critical,
           CAST(SUM(CASE WHEN p.status = 'cubierta' THEN 1 ELSE 0 END) AS INTEGER) AS covered,
           CAST(COUNT(*) AS INTEGER) AS total
         FROM needs p WHERE ${PUBLIC_WHERE} GROUP BY p.province_code`,
      );
  const deliveriesByProvince = province
    ? []
    : await db.all<Row>(
        `SELECT p.province_code, CAST(COUNT(*) AS INTEGER) AS n FROM deliveries d JOIN needs p ON p.id = d.need_id
         WHERE d.status IN ('recibida', 'recibida_parcial') GROUP BY p.province_code`,
      );
  const donationsByProvince = province
    ? []
    : await db.all<Row>(
        `SELECT p.province_code, CAST(COUNT(*) AS INTEGER) AS n FROM donations p WHERE ${PUBLIC_WHERE} AND ${OPEN_DONATIONS} GROUP BY p.province_code`,
      );
  const provinces = new Map<string, Record<string, number | string>>();
  const prov = (code: unknown) => {
    const k = String(code);
    if (!provinces.has(k)) provinces.set(k, { province_code: k, open: 0, critical: 0, covered: 0, total: 0, donations: 0, deliveries: 0 });
    return provinces.get(k)!;
  };
  for (const r of byProvince) Object.assign(prov(r.province_code), { open: int(r.open), critical: int(r.critical), covered: int(r.covered), total: int(r.total) });
  for (const r of deliveriesByProvince) prov(r.province_code).deliveries = int(r.n);
  for (const r of donationsByProvince) prov(r.province_code).donations = int(r.n);

  const needsByCategory = await db.all<Row>(
    `SELECT i.category, CAST(COUNT(DISTINCT p.id) AS INTEGER) AS n FROM need_items i JOIN needs p ON p.id = i.need_id
     WHERE ${PUBLIC_WHERE} AND ${OPEN_NEEDS} AND i.qty_committed + i.qty_received < i.qty_requested${pf} GROUP BY i.category`,
    pp,
  );
  const donationsByCategory = await db.all<Row>(
    `SELECT i.category, CAST(COUNT(DISTINCT p.id) AS INTEGER) AS n FROM donation_items i JOIN donations p ON p.id = i.donation_id
     WHERE ${PUBLIC_WHERE} AND ${OPEN_DONATIONS} AND i.qty_committed + i.qty_delivered < i.qty_available${pf} GROUP BY i.category`,
    pp,
  );
  const receivedByCategory = await db.all<Row>(
    `SELECT i.category, CAST(COUNT(DISTINCT m.delivery_id) AS INTEGER) AS n FROM quantity_movements m
     JOIN need_items i ON i.id = m.need_item_id JOIN needs p ON p.id = m.need_id
     WHERE m.kind = 'recepcion'${pf} GROUP BY i.category`,
    pp,
  );
  const cat = (rows: Row[], id: string) => int(rows.find((r) => r.category === id)?.n);

  return c.json({
    province: province ?? null,
    needs: { open: needsOpen, critical: needsCritical, covered: needsCovered, total: needsTotal },
    donations: { available: donationsOpen, total: donationsTotal },
    deliveries: { completed: deliveriesDone, active: deliveriesActive, distributed_at_points: distributed },
    organizations: { verified: orgsVerified },
    points,
    volunteers,
    by_unit: byUnitRows.map((r) => ({
      unit: r.unit,
      pending: int(r.pending),
      offered: int(r.offered),
      committed: int(r.committed),
      received: int(r.received),
      distributed: int(r.distributed),
    })),
    by_province: [...provinces.values()].sort((a, b) => int(b.open) - int(a.open)),
    by_category: CATEGORIES.map((id) => ({
      category: id,
      needs_open: cat(needsByCategory, id),
      donations_available: cat(donationsByCategory, id),
      deliveries_received: cat(receivedByCategory, id),
    })),
    updated_at: nowIso(),
  });
});

// ---------- Mapa nacional ----------
// Ubicación aproximada (~1 km). Si una publicación no tiene coordenadas se dibuja cerca de la
// capital de su provincia, con un desplazamiento fijo, y se marca como aproximada.
function jitter(id: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  return [(a - 0.5) * 0.12, (b - 0.5) * 0.12];
}

function placeOf(r: Row): { lat: number; lng: number; approx: boolean } | null {
  const lat = roundCoord(r.lat as number | null);
  const lng = roundCoord(r.lng as number | null);
  if (lat !== null && lng !== null) return { lat, lng, approx: false };
  const p = getProvince(String(r.province_code ?? ''));
  if (!p) return null;
  const [dy, dx] = jitter(String(r.id));
  return { lat: Math.round((p.lat + dy) * 1000) / 1000, lng: Math.round((p.lng + dx) * 1000) / 1000, approx: true };
}

function parseBbox(v: string | undefined): [number, number, number, number] | null {
  if (!v) return null;
  const n = v.split(',').map(Number);
  return n.length === 4 && n.every(Number.isFinite) ? [n[0], n[1], n[2], n[3]] : null;
}

export const mapRoutes = new Hono<AppEnv>();

mapRoutes.get('/', async (c) => {
  const db = c.get('db');
  await maybeMaintain(db);
  const q = c.req.query();
  const layers = new Set((q.layers ?? 'needs,donations,points,deliveries,covered').split(','));
  const bbox = parseBbox(q.bbox);
  const inBox = (p: { lat: number; lng: number }) => !bbox || (p.lat >= bbox[0] && p.lng >= bbox[1] && p.lat <= bbox[2] && p.lng <= bbox[3]);
  const filters = (kind: PubKind) => {
    const where: string[] = [PUBLIC_WHERE];
    const params: string[] = [];
    if (q.province) {
      where.push('p.province_code = ?');
      params.push(q.province);
    }
    if (q.canton) {
      where.push('p.canton_code = ?');
      params.push(q.canton);
    }
    if (q.category && (CATEGORIES as readonly string[]).includes(q.category)) {
      where.push(`EXISTS (SELECT 1 FROM ${kind === 'need' ? 'need_items' : 'donation_items'} i WHERE i.${kind}_id = p.id AND i.category = ?)`);
      params.push(q.category);
    }
    if (kind === 'need' && q.urgency && (URGENCIES as readonly string[]).includes(q.urgency)) {
      where.push('p.urgency = ?');
      params.push(q.urgency);
    }
    if (q.verified === '1') where.push("p.verification_status = 'verificada'");
    return { where, params };
  };

  const out: Record<string, unknown[]> = { needs: [], donations: [], points: [], deliveries: [] };

  if (layers.has('needs') || layers.has('covered')) {
    const { where, params } = filters('need');
    const states = [...(layers.has('needs') ? NEED_OPEN : []), ...(layers.has('covered') ? ['cubierta'] : [])];
    where.push(`p.status IN (${inList(states)})`);
    const rows = await db.all<Row>(
      `SELECT p.id, p.title, p.lat, p.lng, p.province_code, p.canton_code, p.locality, p.urgency, p.status, p.verification_status, p.updated_at,
         (SELECT i.category FROM need_items i WHERE i.need_id = p.id ORDER BY i.sort LIMIT 1) AS category,
         (SELECT CAST(COUNT(*) AS INTEGER) FROM need_items i WHERE i.need_id = p.id) AS items
       FROM needs p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 1500`,
      params,
    );
    for (const r of rows) {
      const pl = placeOf(r);
      if (pl && inBox(pl)) {
        out.needs.push({
          id: r.id, title: r.title, ...pl, province_code: r.province_code, canton_code: r.canton_code, locality: r.locality,
          urgency: r.urgency, status: r.status, verified: r.verification_status === 'verificada', category: r.category, items: int(r.items),
        });
      }
    }
  }
  if (layers.has('donations')) {
    const { where, params } = filters('donation');
    where.push(OPEN_DONATIONS);
    const rows = await db.all<Row>(
      `SELECT p.id, p.title, p.lat, p.lng, p.province_code, p.canton_code, p.locality, p.status, p.verification_status, p.delivery_mode,
         (SELECT i.category FROM donation_items i WHERE i.donation_id = p.id ORDER BY i.sort LIMIT 1) AS category,
         (SELECT CAST(COUNT(*) AS INTEGER) FROM donation_items i WHERE i.donation_id = p.id) AS items
       FROM donations p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 1500`,
      params,
    );
    for (const r of rows) {
      const pl = placeOf(r);
      if (pl && inBox(pl)) {
        out.donations.push({
          id: r.id, title: r.title, ...pl, province_code: r.province_code, canton_code: r.canton_code, locality: r.locality,
          status: r.status, verified: r.verification_status === 'verificada', delivery_mode: r.delivery_mode, category: r.category, items: int(r.items),
        });
      }
    }
  }
  if (layers.has('deliveries')) {
    // Entregas en camino: solo estado y zona aproximada del destino, sin código ni personas.
    const rows = await db.all<Row>(
      `SELECT d.id, d.status, n.id AS need_id, n.lat, n.lng, n.province_code FROM deliveries d JOIN needs n ON n.id = d.need_id
       WHERE d.status IN ('despachada', 'en_transito') AND n.hidden = 0 ${q.province ? 'AND n.province_code = ?' : ''}
       ORDER BY d.updated_at DESC LIMIT 500`,
      q.province ? [q.province] : [],
    );
    for (const r of rows) {
      const pl = placeOf({ ...r, id: r.need_id });
      if (pl && inBox(pl)) out.deliveries.push({ need_id: r.need_id, status: r.status, ...pl });
    }
  }
  if (layers.has('points')) {
    const rows = await db.all<Row>(
      `SELECT p.*, o.name AS org_name FROM collection_points p LEFT JOIN organizations o ON o.id = p.org_id
       WHERE p.active = 1 ${q.province ? 'AND p.province_code = ?' : ''} LIMIT 1000`,
      q.province ? [q.province] : [],
    );
    for (const r of rows) {
      const p = publicPoint(r);
      if (inBox({ lat: Number(p.lat), lng: Number(p.lng) })) out.points.push(p);
    }
  }
  return c.json(out);
});

// ---------- Panel personal: lo que gestiono (por cuenta, organización o enlace) ----------
async function ownedRows(db: Db, a: Actor, table: 'needs' | 'donations'): Promise<Row[]> {
  const conds: string[] = [];
  const params: string[] = [];
  if (a.user) {
    conds.push('p.owner_user_id = ?');
    params.push(a.user.id);
  }
  const orgs = [...a.orgs.keys()];
  if (orgs.length) {
    conds.push(`p.org_id IN (${marks(orgs.length)})`);
    params.push(...orgs);
  }
  const hashes = [...a.tokenHashes];
  if (hashes.length) {
    conds.push(`p.manage_token_hash IN (${marks(hashes.length)})`);
    params.push(...hashes);
  }
  if (!conds.length) return [];
  return db.all<Row>(`${pubSelect(table)} WHERE (${conds.join(' OR ')}) ORDER BY p.updated_at DESC LIMIT 200`, params);
}

export const myRoutes = new Hono<AppEnv>();

myRoutes.get('/', async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const out: Record<string, unknown> = { user: a.user ?? null };
  for (const kind of ['need', 'donation'] as const) {
    const table = kind === 'need' ? 'needs' : 'donations';
    const rows = await ownedRows(db, a, table);
    const ids = rows.map((r) => String(r.id));
    const items = await loadItems(db, kind, ids);
    const photos = await publicPhotos(db, kind, ids);
    const pending = ids.length
      ? await db.all<{ pid: string; n: number }>(
          `SELECT ${kind}_id AS pid, CAST(COUNT(*) AS INTEGER) AS n FROM commitments WHERE status = 'propuesto' AND ${kind}_id IN (${marks(ids.length)})
           AND proposed_by <> ? GROUP BY ${kind}_id`,
          [...ids, kind === 'need' ? 'beneficiario' : 'donante'],
        )
      : [];
    out[`${kind}s`] = rows.map((r) => {
      const p = privatePub(kind, r, items.get(String(r.id)) ?? [], (photos.get(String(r.id)) ?? []).slice(0, 1));
      return {
        ...p,
        via: a.user && r.owner_user_id === a.user.id ? 'cuenta' : typeof r.org_id === 'string' && a.orgs.has(r.org_id) ? 'organizacion' : 'enlace',
        proposals_waiting: int(pending.find((x) => x.pid === r.id)?.n),
      };
    });
  }
  return c.json(out);
});

// ---------- Administración ----------
export const adminRoutes = new Hono<AppEnv>();

adminRoutes.get('/summary', requireStaff, async (c) => {
  const db = c.get('db');
  const one = async (sql: string) => int((await db.get<{ n: number }>(sql))?.n);
  const [pendingNeeds, pendingDonations, pendingOrgs, openReports, users, staff, hidden, incidents] = await Promise.all([
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs WHERE verification_status IN ('sin_verificar', 'en_revision') AND hidden = 0 AND status <> 'borrador'"),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM donations WHERE verification_status IN ('sin_verificar', 'en_revision') AND hidden = 0 AND status <> 'borrador'"),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM organizations WHERE verification_status IN ('sin_verificar', 'en_revision') AND hidden = 0"),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM reports WHERE status = 'abierta'"),
    one('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE active = 1'),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE active = 1 AND role IN ('verificador', 'admin')"),
    one('SELECT CAST((SELECT COUNT(*) FROM needs WHERE hidden = 1) + (SELECT COUNT(*) FROM donations WHERE hidden = 1) AS INTEGER) AS n'),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM deliveries WHERE status = 'con_incidencia'"),
  ]);
  return c.json({
    verification: { needs: pendingNeeds, donations: pendingDonations, organizations: pendingOrgs },
    reports: openReports,
    users,
    staff,
    hidden,
    incidents,
  });
});

// Publicaciones para moderar (incluye ocultas y rechazadas).
adminRoutes.get('/publications', requireStaff, async (c) => {
  const db = c.get('db');
  const kind: PubKind = c.req.query('kind') === 'donation' ? 'donation' : 'need';
  const table = kind === 'need' ? 'needs' : 'donations';
  const where: string[] = ['1 = 1'];
  const params: string[] = [];
  if (c.req.query('hidden') === '1') where.push('p.hidden = 1');
  const q = c.req.query('q')?.trim().toLowerCase();
  if (q) {
    where.push('LOWER(p.title) LIKE ?');
    params.push(`%${q.slice(0, 60)}%`);
  }
  const rows = await db.all<Row>(`${pubSelect(table)} WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT ?`, [
    ...params,
    parseLimit(c.req.query('limit'), 50, 200),
  ]);
  return c.json({ items: rows.map((r) => ({ ...publicPub(kind, r), hidden: int(r.hidden) === 1 })) });
});

adminRoutes.post('/hide', requireStaff, async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const b = await readJson(
    c,
    z.object({ entity_type: z.enum(['need', 'donation', 'organization']), id: idSchema, hidden: z.boolean(), reason: optionalText(300) }),
  );
  const table = b.entity_type === 'need' ? 'needs' : b.entity_type === 'donation' ? 'donations' : 'organizations';
  const row = await db.get<Row>(`SELECT * FROM ${table} WHERE id = ?`, [b.id]);
  if (!row) fail(404, 'No encontrado.');
  if (b.entity_type !== 'organization' && ownsPub(a, row)) fail(403, 'No moderes tus propias publicaciones: pide a otra persona del equipo.');
  const now = nowIso();
  const stmts: Statement[] = [
    { sql: `UPDATE ${table} SET hidden = ?, updated_at = ? WHERE id = ?`, params: [b.hidden ? 1 : 0, now, b.id] },
    auditStmt(a.user, b.hidden ? 'Contenido ocultado' : 'Contenido visible de nuevo', b.entity_type, b.id, b.reason ?? '', now),
  ];
  if (b.hidden && b.entity_type !== 'organization') {
    stmts.push({
      sql: `UPDATE commitments SET status = 'cancelado', reason = 'Publicación retirada por moderación', updated_at = ? WHERE ${b.entity_type}_id = ? AND status = 'propuesto'`,
      params: [now, b.id],
    });
  }
  await db.batch(stmts);
  return c.json({ ok: true });
});

adminRoutes.get('/users', requireAdmin, async (c) => {
  const q = c.req.query('q')?.trim().toLowerCase();
  const role = c.req.query('role');
  const where: string[] = ['1 = 1'];
  const params: (string | number)[] = [];
  if (q) {
    where.push('(LOWER(name) LIKE ? OR LOWER(email) LIKE ?)');
    params.push(`%${q.slice(0, 60)}%`, `%${q.slice(0, 60)}%`);
  }
  if (role && (ROLES as readonly string[]).includes(role)) {
    where.push('role = ?');
    params.push(role);
  }
  const rows = await c
    .get('db')
    .all<Row>(
      `SELECT id, name, email, role, active, phone, community_name, verification_status, created_at FROM users WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
      [...params, parseLimit(c.req.query('limit'), 100, 300)],
    );
  return c.json({ items: rows.map((r) => ({ ...r, active: int(r.active) === 1 })) });
});

adminRoutes.patch('/users/:id', requireAdmin, async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const id = c.req.param('id');
  const b = await readJson(c, z.object({ role: z.enum(ROLES).optional(), active: z.boolean().optional(), community_name: optionalText(120) }));
  const user = await db.get<Row>('SELECT id, role, active, name FROM users WHERE id = ?', [id]);
  if (!user) fail(404, 'Usuario no encontrado.');
  const losingAdmin = user!.role === 'admin' && ((b.role && b.role !== 'admin') || b.active === false);
  if (losingAdmin) {
    const admins = await db.get<{ n: number }>("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE role = 'admin' AND active = 1");
    if (int(admins?.n) <= 1) fail(409, 'Debe quedar al menos un administrador activo.');
  }
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (b.role) {
    sets.push('role = ?');
    params.push(b.role);
  }
  if (b.active !== undefined) {
    sets.push('active = ?');
    params.push(b.active ? 1 : 0);
  }
  if (b.community_name !== undefined) {
    sets.push('community_name = ?');
    params.push(b.community_name);
  }
  if (!sets.length) fail(400, 'No hay cambios.');
  const now = nowIso();
  await db.batch([
    { sql: `UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, params: [...params, now, id] },
    auditStmt(a.user, 'Cuenta modificada', 'user', id, JSON.stringify(b), now),
  ]);
  return c.json({ ok: true });
});

// Sin correo saliente, el administrador restablece contraseñas y se la comunica a la persona.
adminRoutes.post('/users/:id/password', requireAdmin, async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const id = c.req.param('id');
  const { password } = await readJson(c, z.object({ password: z.string().min(8, 'Mínimo 8 caracteres').max(200) }));
  if (!(await db.get('SELECT id FROM users WHERE id = ?', [id]))) fail(404, 'Usuario no encontrado.');
  const now = nowIso();
  await db.batch([
    { sql: 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', params: [await hashPassword(password, c.get('config').pbkdf2Iterations), now, id] },
    auditStmt(a.user, 'Contraseña restablecida', 'user', id, '', now),
  ]);
  return c.json({ ok: true });
});

adminRoutes.get('/audit', requireAdmin, async (c) => {
  const rows = await c
    .get('db')
    .all<Row>('SELECT actor_label, action, entity_type, entity_id, details, created_at FROM audit_log ORDER BY created_at DESC LIMIT ?', [
      parseLimit(c.req.query('limit'), 100, 500),
    ]);
  return c.json({ items: rows });
});

adminRoutes.get('/catalog', requireAdmin, async (c) => {
  const rows = await c.get('db').all<Row>('SELECT * FROM catalog_products ORDER BY category, sort, name');
  return c.json({ items: rows.map((r) => ({ ...r, active: int(r.active) === 1 })) });
});

adminRoutes.post('/catalog', requireAdmin, async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const b = await readJson(
    c,
    z.object({ category: z.enum(CATEGORIES), name: z.string().trim().min(2).max(80), default_unit: z.enum(UNITS) }),
  );
  const base = b.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50);
  let id = base || 'producto';
  for (let i = 2; await db.get('SELECT id FROM catalog_products WHERE id = ?', [id]); i++) id = `${base}-${i}`;
  await db.batch([
    { sql: 'INSERT INTO catalog_products (id, category, name, default_unit, active, sort) VALUES (?, ?, ?, ?, 1, 900)', params: [id, b.category, b.name, b.default_unit] },
    auditStmt(a.user, 'Producto agregado al catálogo', 'catalog', id, b.name),
  ]);
  return c.json({ id }, 201);
});

adminRoutes.patch('/catalog/:id', requireAdmin, async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const id = c.req.param('id');
  const b = await readJson(
    c,
    z.object({ name: z.string().trim().min(2).max(80).optional(), default_unit: z.enum(UNITS).optional(), active: z.boolean().optional() }),
  );
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (b.name) {
    sets.push('name = ?');
    params.push(b.name);
  }
  if (b.default_unit) {
    sets.push('default_unit = ?');
    params.push(b.default_unit);
  }
  if (b.active !== undefined) {
    sets.push('active = ?');
    params.push(b.active ? 1 : 0);
  }
  if (!sets.length) fail(400, 'No hay cambios.');
  const r = await db.run(`UPDATE catalog_products SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  if (r.changes !== 1) fail(404, 'Producto no encontrado.');
  await db.batch([auditStmt(a.user, 'Producto del catálogo editado', 'catalog', id, JSON.stringify(b))]);
  return c.json({ ok: true });
});
