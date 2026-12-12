// Organizaciones (ONG, municipios, fundaciones…), sus miembros y sus estadísticas institucionales.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext, AppEnv } from '../env.js';
import type { Db, Row } from '../db/types.js';
import { ORG_KINDS, ORG_ROLES } from '../../shared/constants.js';
import { isValidCanton } from '../../shared/territory.js';
import { getActor, requireUser } from '../access.js';
import { auditStmt, notifyStmt } from '../domain.js';
import { fail, nowIso, newId, optionalText, parseLimit, phoneSchema, rateLimit, readJson, updateStmt } from '../http.js';
import { publicOrg, publicPoint } from '../privacy.js';

const orgFields = {
  name: z.string().trim().min(3).max(120),
  kind: z.enum(ORG_KINDS),
  ruc: z.string().trim().regex(/^(\d{10}|\d{13})?$/, 'El RUC tiene 13 dígitos (o cédula de 10)').optional(),
  province_code: z.string().regex(/^\d{2}$/).optional(),
  canton_code: z.string().regex(/^\d{4}$/).optional(),
  description: optionalText(1500),
  phone: phoneSchema.or(z.literal('')).optional(),
  email: z.string().trim().toLowerCase().email().max(160).or(z.literal('')).optional(),
  website: z.string().trim().url('Escribe una dirección web completa (https://…)').max(200).or(z.literal('')).optional(),
};

function checkOrgPlace(b: { province_code?: string; canton_code?: string }) {
  if (b.canton_code && (!b.province_code || !isValidCanton(b.province_code, b.canton_code))) fail(400, 'El cantón no corresponde a la provincia.');
}

async function orgStats(db: Db, id: string) {
  const one = async (sql: string) => Number((await db.get<{ n: number }>(sql, [id]))?.n ?? 0);
  const [needs, needsCovered, donations, received, delivered] = await Promise.all([
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs WHERE org_id = ? AND hidden = 0 AND status <> 'borrador'"),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM needs WHERE org_id = ? AND hidden = 0 AND status = 'cubierta'"),
    one("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM donations WHERE org_id = ? AND hidden = 0 AND status <> 'borrador'"),
    one('SELECT CAST(COALESCE(SUM(i.qty_received), 0) AS INTEGER) AS n FROM need_items i JOIN needs p ON p.id = i.need_id WHERE p.org_id = ?'),
    one('SELECT CAST(COALESCE(SUM(i.qty_delivered), 0) AS INTEGER) AS n FROM donation_items i JOIN donations p ON p.id = i.donation_id WHERE p.org_id = ?'),
  ]);
  const deliveriesDone = Number(
    (
      await db.get<{ n: number }>(
        "SELECT CAST(COUNT(*) AS INTEGER) AS n FROM deliveries d WHERE d.status IN ('recibida', 'recibida_parcial') AND (d.need_id IN (SELECT id FROM needs WHERE org_id = ?) OR d.donation_id IN (SELECT id FROM donations WHERE org_id = ?))",
        [id, id],
      )
    )?.n ?? 0,
  );
  const byCategory = await db.all<Row>(
    `SELECT category, CAST(SUM(qty) AS INTEGER) AS qty, unit FROM (
       SELECT i.category, i.unit, i.qty_received AS qty FROM need_items i JOIN needs p ON p.id = i.need_id WHERE p.org_id = ?
       UNION ALL
       SELECT i.category, i.unit, i.qty_delivered AS qty FROM donation_items i JOIN donations p ON p.id = i.donation_id WHERE p.org_id = ?
     ) t WHERE qty > 0 GROUP BY category, unit ORDER BY qty DESC LIMIT 30`,
    [id, id],
  );
  return { needs, needs_covered: needsCovered, donations, deliveries_completed: deliveriesDone, units_received: received, units_delivered: delivered, by_category: byCategory };
}

async function mustAdmin(c: AppContext, id: string) {
  const actor = await getActor(c);
  if (actor.orgs.get(id) !== 'admin' && !actor.isAdmin) fail(403, 'Solo quien administra la organización puede hacer esto.');
  return actor;
}

export const orgRoutes = new Hono<AppEnv>();

orgRoutes.get('/', async (c) => {
  const q = c.req.query();
  const where = ["o.hidden = 0", "o.verification_status <> 'rechazada'"];
  const params: (string | number)[] = [];
  if (q.province) {
    where.push('o.province_code = ?');
    params.push(q.province);
  }
  if (q.kind) {
    where.push('o.kind = ?');
    params.push(q.kind);
  }
  if (q.verified === '1') where.push("o.verification_status = 'verificada'");
  if (q.q) {
    where.push('LOWER(o.name) LIKE ?');
    params.push(`%${q.q.toLowerCase().slice(0, 60)}%`);
  }
  const rows = await c.get('db').all<Row>(
    `SELECT o.*,
       (SELECT CAST(COUNT(*) AS INTEGER) FROM needs n WHERE n.org_id = o.id AND n.hidden = 0 AND n.status IN ('abierta', 'parcialmente_cubierta')) AS open_needs,
       (SELECT CAST(COUNT(*) AS INTEGER) FROM donations d WHERE d.org_id = o.id AND d.hidden = 0 AND d.status IN ('disponible', 'parcialmente_comprometida')) AS open_donations
     FROM organizations o WHERE ${where.join(' AND ')}
     ORDER BY CASE o.verification_status WHEN 'verificada' THEN 0 ELSE 1 END, o.name LIMIT ?`,
    [...params, parseLimit(q.limit, 100, 300)],
  );
  return c.json({ items: rows.map((r) => ({ ...publicOrg(r), open_needs: Number(r.open_needs ?? 0), open_donations: Number(r.open_donations ?? 0) })) });
});

orgRoutes.post('/', requireUser, async (c) => {
  await rateLimit(c, 'organizacion', 5, 3600);
  const b = await readJson(c, z.object(orgFields));
  checkOrgPlace(b);
  const db = c.get('db');
  const user = c.get('user')!;
  const now = nowIso();
  const id = newId();
  await db.batch([
    {
      sql: `INSERT INTO organizations (id, name, kind, ruc, province_code, canton_code, description, phone, email, website, created_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [id, b.name, b.kind, b.ruc ?? '', b.province_code ?? '', b.canton_code ?? '', b.description ?? '', b.phone ?? '', b.email ?? '', b.website ?? '', user.id, now, now],
    },
    { sql: 'INSERT INTO org_members (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)', params: [id, user.id, 'admin', now] },
  ]);
  return c.json({ id }, 201);
});

orgRoutes.get('/:id', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const actor = await getActor(c);
  const row = await db.get<Row>('SELECT * FROM organizations WHERE id = ?', [id]);
  const role = actor.orgs.get(id) ?? null;
  if (!row || ((Number(row.hidden) === 1 || row.verification_status === 'rechazada') && !role && !actor.isStaff)) fail(404, 'No encontramos esa organización.');
  const points = await db.all<Row>('SELECT * FROM collection_points WHERE org_id = ? AND active = 1 ORDER BY name', [id]);
  return c.json({
    ...publicOrg(row!),
    ruc: role || actor.isStaff ? row!.ruc : undefined,
    stats: await orgStats(db, id),
    points: points.map(publicPoint),
    viewer: { role, staff: actor.isStaff },
  });
});

orgRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const actor = await mustAdmin(c, id);
  const b = await readJson(c, z.object(Object.fromEntries(Object.entries(orgFields).map(([k, v]) => [k, v.optional()]))));
  checkOrgPlace(b as { province_code?: string; canton_code?: string });
  const upd = updateStmt('organizations', id, b as Record<string, unknown>, Object.keys(orgFields));
  if (!upd) fail(400, 'No hay cambios.');
  // Cambiar el nombre o el RUC de una organización verificada vuelve a pedir revisión.
  const db = c.get('db');
  const stmts = [upd!];
  if ((b as { name?: string; ruc?: string }).name !== undefined || (b as { ruc?: string }).ruc !== undefined) {
    stmts.push({ sql: "UPDATE organizations SET verification_status = 'en_revision' WHERE id = ? AND verification_status = 'verificada'", params: [id] });
  }
  stmts.push(auditStmt(actor.user, 'Organización editada', 'organization', id));
  await db.batch(stmts);
  return c.json({ ok: true });
});

orgRoutes.get('/:id/members', async (c) => {
  const id = c.req.param('id');
  const actor = await getActor(c);
  if (!actor.orgs.has(id) && !actor.isStaff) fail(403, 'Solo los miembros pueden ver el equipo.');
  const rows = await c
    .get('db')
    .all<Row>('SELECT u.id, u.name, u.email, m.role, m.created_at FROM org_members m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY m.role, u.name', [id]);
  return c.json({ items: rows });
});

orgRoutes.post('/:id/members', async (c) => {
  const id = c.req.param('id');
  const actor = await mustAdmin(c, id);
  const b = await readJson(c, z.object({ email: z.string().trim().toLowerCase().email().max(160), role: z.enum(ORG_ROLES).optional() }));
  const db = c.get('db');
  const user = await db.get<Row>('SELECT id, name FROM users WHERE email = ? AND active = 1', [b.email]);
  if (!user) fail(404, 'No hay una cuenta con ese correo. Pide a la persona que se registre primero.');
  if (await db.get('SELECT 1 AS ok FROM org_members WHERE org_id = ? AND user_id = ?', [id, user!.id as string])) fail(409, 'Esa persona ya es parte del equipo.');
  const org = await db.get<Row>('SELECT name FROM organizations WHERE id = ?', [id]);
  const now = nowIso();
  await db.batch([
    { sql: 'INSERT INTO org_members (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)', params: [id, user!.id as string, b.role ?? 'miembro', now] },
    notifyStmt(`user:${user!.id}`, 'organizacion', 'Te agregaron a una organización', `Ahora eres parte de ${String(org?.name ?? '')}.`, `#/organizacion/${id}`, now),
    auditStmt(actor.user, 'Miembro agregado', 'organization', id, String(user!.name)),
  ]);
  return c.json({ ok: true }, 201);
});

orgRoutes.patch('/:id/members/:userId', async (c) => {
  const id = c.req.param('id');
  const actor = await mustAdmin(c, id);
  const b = await readJson(c, z.object({ role: z.enum(ORG_ROLES) }));
  const db = c.get('db');
  if (b.role === 'miembro') await assertNotLastAdmin(db, id, c.req.param('userId'));
  await db.batch([
    { sql: 'UPDATE org_members SET role = ? WHERE org_id = ? AND user_id = ?', params: [b.role, id, c.req.param('userId')] },
    auditStmt(actor.user, `Rol en organización: ${b.role}`, 'organization', id, c.req.param('userId')),
  ]);
  return c.json({ ok: true });
});

orgRoutes.delete('/:id/members/:userId', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const actor = await getActor(c);
  // Cada persona puede salir; el administrador puede quitar a otros.
  if (actor.user?.id !== userId) await mustAdmin(c, id);
  else if (!actor.orgs.has(id)) fail(404, 'No eres parte de esa organización.');
  const db = c.get('db');
  await assertNotLastAdmin(db, id, userId);
  await db.batch([
    { sql: 'DELETE FROM org_members WHERE org_id = ? AND user_id = ?', params: [id, userId] },
    auditStmt(actor.user, 'Miembro quitado', 'organization', id, userId),
  ]);
  return c.json({ ok: true });
});

async function assertNotLastAdmin(db: Db, orgId: string, userId: string) {
  const admins = await db.all<{ user_id: string }>("SELECT user_id FROM org_members WHERE org_id = ? AND role = 'admin'", [orgId]);
  if (admins.length === 1 && admins[0].user_id === userId) fail(409, 'La organización necesita al menos un administrador.');
}
