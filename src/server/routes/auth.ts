// Cuentas: registro, sesión, perfil, vincular publicaciones hechas sin cuenta y eliminar la cuenta (LOPDP).
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppContext, AppEnv, SessionUser } from '../env.js';
import { SESSION_COOKIE, SESSION_DAYS, createSessionToken, hashPassword, isSecureRequest, verifyPassword } from '../auth.js';
import { getActor, requireUser } from '../access.js';
import { auditStmt } from '../domain.js';
import { fail, marks, newId, nowIso, optionalText, phoneSchema, rateLimit, readJson, readPublicForm, verifyTurnstile } from '../http.js';
import type { Row } from '../db/types.js';

const emailSchema = z.string().trim().toLowerCase().email('Escribe un correo válido').max(160);
const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

async function startSession(c: AppContext, user: SessionUser) {
  const config = c.get('config');
  if (!config.jwtSecret) fail(503, 'Falta configurar JWT_SECRET en el servidor.');
  const token = await createSessionToken(user, config.jwtSecret);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/register', async (c) => {
  await rateLimit(c, 'registro', 6, 3600);
  const b = await readPublicForm(
    c,
    z.object({
      name: z.string().trim().min(2, 'Escribe tu nombre').max(80),
      email: emailSchema,
      password: passwordSchema,
      phone: phoneSchema.or(z.literal('')).optional(),
      consent: z.literal(true, { error: 'Debes aceptar el aviso de privacidad.' }),
      turnstile_token: z.string().max(4096).optional(),
    }),
  );
  if (!b) return c.json({ user: null }, 201);
  await verifyTurnstile(c, b.turnstile_token);
  const db = c.get('db');
  const config = c.get('config');
  if (config.adminEmail && b.email === config.adminEmail) fail(409, 'Ese correo está reservado. Inicia sesión.');
  if (await db.get('SELECT id FROM users WHERE email = ?', [b.email])) fail(409, 'Ya existe una cuenta con ese correo. Inicia sesión.');
  const now = nowIso();
  const user: SessionUser = { id: newId(), name: b.name, email: b.email, role: 'ciudadano' };
  await db.run(
    'INSERT INTO users (id, name, email, password_hash, role, phone, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
    [user.id, user.name, user.email, await hashPassword(b.password, config.pbkdf2Iterations), user.role, b.phone ?? '', now, now],
  );
  await startSession(c, user);
  return c.json({ user }, 201);
});

authRoutes.post('/login', async (c) => {
  await rateLimit(c, 'login', 10, 15 * 60);
  const { email, password } = await readJson(c, z.object({ email: emailSchema, password: z.string().min(1).max(200) }));
  const db = c.get('db');
  const config = c.get('config');
  if (!config.jwtSecret) fail(503, 'Falta configurar JWT_SECRET en el servidor.');

  let row = await db.get<SessionUser & { password_hash: string; active: number }>(
    'SELECT id, name, email, role, active, password_hash FROM users WHERE email = ?',
    [email],
  );

  // Primer arranque: si aún no hay administrador, se crea con ADMIN_EMAIL / ADMIN_PASSWORD.
  if (!row && config.adminEmail && config.adminPassword && email === config.adminEmail && password === config.adminPassword) {
    const admins = await db.get<{ n: number }>("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE role = 'admin'");
    if (Number(admins?.n ?? 0) === 0) {
      const now = nowIso();
      const user = { id: newId(), name: 'Administrador', email, role: 'admin' as const, password_hash: await hashPassword(password, config.pbkdf2Iterations) };
      await db.batch([
        {
          sql: 'INSERT INTO users (id, name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
          params: [user.id, user.name, user.email, user.password_hash, user.role, now, now],
        },
        auditStmt({ id: user.id, name: user.name }, 'Primer administrador creado', 'user', user.id, '', now),
      ]);
      row = { ...user, active: 1 };
    }
  }

  if (!row || !Number(row.active) || !(await verifyPassword(password, row.password_hash))) {
    fail(401, 'Correo o contraseña incorrectos.');
  }
  const user: SessionUser = { id: row!.id, name: row!.name, email: row!.email, role: row!.role };
  await startSession(c, user);
  return c.json({ user });
});

authRoutes.post('/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isSecureRequest(c) });
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const u = c.get('user');
  if (!u) return c.json({ user: null });
  const db = c.get('db');
  const profile = await db.get<Row>('SELECT phone, community_name, verification_status, created_at FROM users WHERE id = ?', [u.id]);
  const orgs = await db.all<Row>(
    'SELECT o.id, o.name, o.verification_status, m.role FROM org_members m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.name',
    [u.id],
  );
  const volunteer = await db.get<Row>('SELECT active FROM volunteer_profiles WHERE user_id = ?', [u.id]);
  return c.json({
    user: { ...u, ...profile },
    orgs,
    volunteer: volunteer ? Number(volunteer.active) === 1 : false,
  });
});

authRoutes.patch('/me', requireUser, async (c) => {
  const u = c.get('user')!;
  const b = await readJson(
    c,
    z.object({
      name: z.string().trim().min(2).max(80).optional(),
      phone: phoneSchema.or(z.literal('')).optional(),
      community_name: optionalText(120),
      current_password: z.string().max(200).optional(),
      new_password: passwordSchema.optional(),
    }),
  );
  const db = c.get('db');
  const sets: string[] = [];
  const params: (string | number)[] = [];
  for (const k of ['name', 'phone', 'community_name'] as const) {
    if (b[k] !== undefined) {
      sets.push(`${k} = ?`);
      params.push(b[k]!);
    }
  }
  if (b.new_password) {
    const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [u.id]);
    if (!b.current_password || !row || !(await verifyPassword(b.current_password, row.password_hash))) fail(400, 'La contraseña actual no es correcta.');
    sets.push('password_hash = ?');
    params.push(await hashPassword(b.new_password, c.get('config').pbkdf2Iterations));
  }
  if (!sets.length) fail(400, 'No hay cambios.');
  sets.push('updated_at = ?');
  params.push(nowIso());
  await db.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...params, u.id]);
  return c.json({ ok: true });
});

// Vincular a la cuenta las publicaciones hechas sin cuenta en este teléfono (enlaces en X-Manage-Token).
authRoutes.post('/claim', requireUser, async (c) => {
  const actor = await getActor(c);
  const hashes = [...actor.tokenHashes];
  if (!hashes.length) return c.json({ needs: 0, donations: 0 });
  const db = c.get('db');
  const now = nowIso();
  const needs = await db.run(
    `UPDATE needs SET owner_user_id = ?, updated_at = ? WHERE owner_user_id IS NULL AND manage_token_hash IN (${marks(hashes.length)})`,
    [actor.user!.id, now, ...hashes],
  );
  const donations = await db.run(
    `UPDATE donations SET owner_user_id = ?, updated_at = ? WHERE owner_user_id IS NULL AND manage_token_hash IN (${marks(hashes.length)})`,
    [actor.user!.id, now, ...hashes],
  );
  return c.json({ needs: needs.changes, donations: donations.changes });
});

// Eliminar la cuenta: se anonimiza, se cierran sus publicaciones abiertas y se borran sus datos de contacto.
authRoutes.post('/delete', requireUser, async (c) => {
  const u = c.get('user')!;
  const { password } = await readJson(c, z.object({ password: z.string().min(1).max(200) }));
  const db = c.get('db');
  const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [u.id]);
  if (!row || !(await verifyPassword(password, row.password_hash))) fail(400, 'La contraseña no es correcta.');
  if (u.role === 'admin') {
    const admins = await db.get<{ n: number }>("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE role = 'admin' AND active = 1");
    if (Number(admins?.n ?? 0) <= 1) fail(409, 'Eres el único administrador: nombra a otra persona antes de eliminar tu cuenta.');
  }
  const now = nowIso();
  const random = await hashPassword(crypto.randomUUID(), 10_000);
  await db.batch([
    {
      sql: `UPDATE users SET name = 'Cuenta eliminada', email = ?, phone = '', community_name = '', password_hash = ?, active = 0, role = 'ciudadano', updated_at = ? WHERE id = ?`,
      params: [`eliminada-${u.id}@cuenta.invalid`, random, now, u.id],
    },
    {
      sql: "UPDATE needs SET status = CASE WHEN status IN ('borrador', 'abierta', 'parcialmente_cubierta', 'cubierta') THEN 'cerrada' ELSE status END, contact_name = 'Cuenta eliminada', contact_phone = '', address = '', share_contact = 0, updated_at = ? WHERE owner_user_id = ?",
      params: [now, u.id],
    },
    {
      sql: "UPDATE donations SET status = CASE WHEN status IN ('borrador', 'disponible', 'parcialmente_comprometida') THEN 'cancelada' ELSE status END, contact_name = 'Cuenta eliminada', contact_phone = '', address = '', share_contact = 0, updated_at = ? WHERE owner_user_id = ?",
      params: [now, u.id],
    },
    { sql: "UPDATE commitments SET status = 'cancelado', reason = 'Cuenta eliminada', updated_at = ? WHERE status = 'propuesto' AND (need_id IN (SELECT id FROM needs WHERE owner_user_id = ?) OR donation_id IN (SELECT id FROM donations WHERE owner_user_id = ?))", params: [now, u.id, u.id] },
    { sql: 'DELETE FROM volunteer_profiles WHERE user_id = ?', params: [u.id] },
    { sql: 'DELETE FROM org_members WHERE user_id = ?', params: [u.id] },
    auditStmt({ id: u.id, name: 'Cuenta eliminada' }, 'La persona eliminó su cuenta', 'user', u.id, '', now),
  ]);
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isSecureRequest(c) });
  return c.json({ ok: true });
});
