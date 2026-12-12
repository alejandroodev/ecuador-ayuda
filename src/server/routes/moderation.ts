// Verificación y denuncias. Nadie verifica lo suyo; cada revisión queda registrada.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import type { Row, Statement } from '../db/types.js';
import {
  REPORTABLE,
  REPORT_REASONS,
  VERIFIABLE,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  type VerifiableType,
} from '../../shared/constants.js';
import { getActor, ownsPub, requireStaff } from '../access.js';
import { auditStmt, notifyStmt, pubRecipient } from '../domain.js';
import { fail, idSchema, newId, nowIso, optionalText, parseLimit, rateLimit, readJson, readPublicForm, verifyTurnstile } from '../http.js';

const TABLE: Record<VerifiableType, string> = { need: 'needs', donation: 'donations', organization: 'organizations', user: 'users' };
const LINK: Record<VerifiableType, (id: string) => string> = {
  need: (id) => `#/gestionar/necesidad/${id}`,
  donation: (id) => `#/gestionar/donacion/${id}`,
  organization: (id) => `#/organizacion/${id}`,
  user: () => '#/mi',
};

export const verificationRoutes = new Hono<AppEnv>();
verificationRoutes.use('*', requireStaff);

// Pendientes de revisar.
verificationRoutes.get('/queue', async (c) => {
  const db = c.get('db');
  const pending = "verification_status IN ('sin_verificar', 'en_revision')";
  const needs = await db.all<Row>(
    `SELECT id, title, province_code, canton_code, urgency, verification_status, status, created_at, owner_user_id, org_id FROM needs
     WHERE ${pending} AND hidden = 0 AND status <> 'borrador' ORDER BY CASE urgency WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END, created_at LIMIT 100`,
  );
  const donations = await db.all<Row>(
    `SELECT id, title, province_code, canton_code, verification_status, status, created_at, owner_user_id, org_id FROM donations
     WHERE ${pending} AND hidden = 0 AND status <> 'borrador' ORDER BY created_at LIMIT 100`,
  );
  const organizations = await db.all<Row>(
    `SELECT id, name AS title, kind, ruc, province_code, canton_code, verification_status, created_at FROM organizations WHERE ${pending} AND hidden = 0 ORDER BY created_at LIMIT 100`,
  );
  return c.json({ needs, donations, organizations });
});

verificationRoutes.get('/history', async (c) => {
  const rows = await c
    .get('db')
    .all<Row>(
      `SELECT v.status, v.reason, v.created_at, u.name AS reviewer FROM verifications v LEFT JOIN users u ON u.id = v.reviewer_user_id
       WHERE v.entity_type = ? AND v.entity_id = ? ORDER BY v.created_at DESC`,
      [c.req.query('entity_type') ?? '', c.req.query('entity_id') ?? ''],
    );
  return c.json({ items: rows });
});

verificationRoutes.post('/', async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const b = await readJson(
    c,
    z.object({
      entity_type: z.enum(VERIFIABLE),
      entity_id: idSchema,
      status: z.enum(VERIFICATION_STATUSES),
      reason: optionalText(500),
    }),
  );
  const table = TABLE[b.entity_type];
  const row = await db.get<Row>(`SELECT * FROM ${table} WHERE id = ?`, [b.entity_id]);
  if (!row) fail(404, 'No encontramos lo que quieres verificar.');
  // Regla: nadie verifica lo suyo.
  const own =
    b.entity_type === 'user'
      ? row!.id === actor.user!.id
      : b.entity_type === 'organization'
        ? actor.orgs.has(String(row!.id))
        : ownsPub(actor, row) || row!.owner_user_id === actor.user!.id;
  if (own) fail(403, 'No puedes verificar lo que publicaste tú o tu organización. Pide a otra persona del equipo.');
  if ((b.status === 'rechazada' || b.status === 'en_revision') && !b.reason) {
    fail(400, b.status === 'rechazada' ? 'Explica el motivo del rechazo.' : 'Indica qué información falta.');
  }
  const now = nowIso();
  const id = String(row!.id);
  const stmts: Statement[] = [
    { sql: `UPDATE ${table} SET verification_status = ?, updated_at = ? WHERE id = ?`, params: [b.status, now, id] },
    {
      sql: 'INSERT INTO verifications (id, entity_type, entity_id, status, reason, reviewer_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [newId(), b.entity_type, id, b.status, b.reason ?? '', actor.user!.id, now],
    },
    auditStmt(actor.user, `Verificación: ${VERIFICATION_LABELS[b.status]}`, b.entity_type, id, b.reason ?? '', now),
  ];
  if (b.entity_type === 'need' && b.status === 'rechazada') {
    stmts.push({ sql: "UPDATE needs SET status = 'rechazada' WHERE id = ?", params: [id] });
    stmts.push({ sql: "UPDATE commitments SET status = 'cancelado', reason = 'Necesidad rechazada', updated_at = ? WHERE need_id = ? AND status = 'propuesto'", params: [now, id] });
  }
  if (b.entity_type === 'donation' && b.status === 'rechazada') {
    stmts.push({ sql: "UPDATE commitments SET status = 'cancelado', reason = 'Donación rechazada', updated_at = ? WHERE donation_id = ? AND status = 'propuesto'", params: [now, id] });
  }
  const title =
    b.status === 'verificada'
      ? 'Tu publicación fue verificada'
      : b.status === 'en_revision'
        ? 'Necesitamos más información'
        : b.status === 'rechazada'
          ? 'Tu publicación fue rechazada'
          : 'Cambió la verificación';
  const recipient =
    b.entity_type === 'need' || b.entity_type === 'donation'
      ? pubRecipient(b.entity_type, row!)
      : b.entity_type === 'user'
        ? `user:${id}`
        : `org:${id}`;
  stmts.push(notifyStmt(recipient, 'verificacion', title, b.reason ?? VERIFICATION_LABELS[b.status], LINK[b.entity_type](id), now));
  await db.batch(stmts);
  return c.json({ ok: true });
});

// ---------- Denuncias ----------
const REPORT_TABLE: Record<string, { table: string; hide: string }> = {
  need: { table: 'needs', hide: 'hidden = 1' },
  donation: { table: 'donations', hide: 'hidden = 1' },
  organization: { table: 'organizations', hide: 'hidden = 1' },
  point: { table: 'collection_points', hide: 'active = 0' },
  message: { table: 'messages', hide: 'hidden = 1' },
  user: { table: 'users', hide: 'active = 0' },
  mark: { table: 'aid_marks', hide: 'hidden = 1' },
  call: { table: 'calls', hide: 'hidden = 1' },
};

export const reportRoutes = new Hono<AppEnv>();

reportRoutes.post('/', async (c) => {
  await rateLimit(c, 'denuncia', 10, 3600);
  const b = await readPublicForm(
    c,
    z.object({
      entity_type: z.enum(REPORTABLE),
      entity_id: idSchema,
      reason: z.enum(REPORT_REASONS),
      details: optionalText(1000),
      turnstile_token: z.string().max(4096).optional(),
    }),
  );
  if (!b) return c.json({ ok: true }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  const db = c.get('db');
  if (!(await db.get(`SELECT id FROM ${REPORT_TABLE[b.entity_type].table} WHERE id = ?`, [b.entity_id]))) fail(404, 'No encontramos lo que quieres denunciar.');
  await db.run(
    'INSERT INTO reports (id, entity_type, entity_id, reason, details, reporter_user_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [newId(), b.entity_type, b.entity_id, b.reason, b.details ?? '', c.get('user')?.id ?? null, 'abierta', nowIso()],
  );
  return c.json({ ok: true }, 201);
});

reportRoutes.get('/', requireStaff, async (c) => {
  const status = c.req.query('status') ?? 'abierta';
  const rows = await c.get('db').all<Row>(
    `SELECT r.*, COALESCE(n.title, d.title, o.name, p.name, m.body, u.name, am.locality, cl.title) AS entity_title
     FROM reports r
     LEFT JOIN needs n ON r.entity_type = 'need' AND n.id = r.entity_id
     LEFT JOIN donations d ON r.entity_type = 'donation' AND d.id = r.entity_id
     LEFT JOIN organizations o ON r.entity_type = 'organization' AND o.id = r.entity_id
     LEFT JOIN collection_points p ON r.entity_type = 'point' AND p.id = r.entity_id
     LEFT JOIN messages m ON r.entity_type = 'message' AND m.id = r.entity_id
     LEFT JOIN users u ON r.entity_type = 'user' AND u.id = r.entity_id
     LEFT JOIN aid_marks am ON r.entity_type = 'mark' AND am.id = r.entity_id
     LEFT JOIN calls cl ON r.entity_type = 'call' AND cl.id = r.entity_id
     WHERE r.status = ? ORDER BY r.created_at DESC LIMIT ?`,
    [status, parseLimit(c.req.query('limit'), 100, 300)],
  );
  return c.json({ items: rows });
});

reportRoutes.patch('/:id', requireStaff, async (c) => {
  const db = c.get('db');
  const actor = await getActor(c);
  const b = await readJson(c, z.object({ status: z.enum(['resuelta', 'descartada']), resolution: optionalText(500), hide: z.boolean().optional() }));
  const r = await db.get<Row>('SELECT * FROM reports WHERE id = ?', [c.req.param('id')]);
  if (!r) fail(404, 'Denuncia no encontrada.');
  if (r!.status !== 'abierta') fail(409, 'Esta denuncia ya fue atendida.');
  if (b.hide && r!.entity_type === 'user' && !actor.isAdmin) fail(403, 'Solo un administrador puede desactivar cuentas.');
  const now = nowIso();
  const stmts: Statement[] = [
    {
      sql: 'UPDATE reports SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?',
      params: [b.status, b.resolution ?? '', actor.user!.id, now, r!.id as string],
    },
    auditStmt(actor.user, `Denuncia ${b.status}${b.hide ? ' (contenido ocultado)' : ''}`, String(r!.entity_type), String(r!.entity_id), b.resolution ?? '', now),
  ];
  if (b.hide) {
    const t = REPORT_TABLE[String(r!.entity_type)];
    stmts.push({ sql: `UPDATE ${t.table} SET ${t.hide} WHERE id = ?`, params: [r!.entity_id as string] });
    // Las demás denuncias sobre lo mismo quedan resueltas también.
    stmts.push({
      sql: "UPDATE reports SET status = 'resuelta', resolution = ?, resolved_by = ?, resolved_at = ? WHERE entity_type = ? AND entity_id = ? AND status = 'abierta'",
      params: ['Contenido ocultado', actor.user!.id, now, r!.entity_type as string, r!.entity_id as string],
    });
  }
  await db.batch(stmts);
  return c.json({ ok: true });
});
