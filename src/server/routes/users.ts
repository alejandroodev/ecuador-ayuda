import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env.js';
import { ROLES } from '../../shared/constants.js';
import { hashPassword, requireRole } from '../auth.js';
import { fail, newId, nowIso, readJson } from '../http.js';

const passwordSchema = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(160),
  password: passwordSchema,
  role: z.enum(ROLES),
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  role: z.enum(ROLES).optional(),
  active: z.boolean().optional(),
  password: passwordSchema.optional(),
});

const PUBLIC_COLS = 'id, name, email, role, active, created_at, updated_at';

export const userRoutes = new Hono<AppEnv>();
userRoutes.use('*', requireRole('admin'));

userRoutes.get('/', async (c) => {
  const rows = await c.get('db').all<{ active: number }>(`SELECT ${PUBLIC_COLS} FROM users ORDER BY name`);
  return c.json({ items: rows.map((u) => ({ ...u, active: Number(u.active) === 1 })) });
});

userRoutes.post('/', async (c) => {
  const b = await readJson(c, createSchema);
  const db = c.get('db');
  if (await db.get('SELECT id FROM users WHERE email = ?', [b.email])) fail(409, 'Ya existe un usuario con ese correo.');
  const now = nowIso();
  const id = newId();
  await db.run(
    'INSERT INTO users (id, name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    [id, b.name, b.email, await hashPassword(b.password, c.get('config').pbkdf2Iterations), b.role, now, now],
  );
  return c.json({ id, name: b.name, email: b.email, role: b.role, active: true, created_at: now, updated_at: now }, 201);
});

userRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const b = await readJson(c, updateSchema);
  const me = c.get('user')!;
  if (id === me.id && (b.active === false || (b.role && b.role !== 'admin'))) {
    fail(400, 'No puedes desactivarte ni quitarte el rol de administrador a ti mismo.');
  }
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (b.name !== undefined) (sets.push('name = ?'), params.push(b.name));
  if (b.role !== undefined) (sets.push('role = ?'), params.push(b.role));
  if (b.active !== undefined) (sets.push('active = ?'), params.push(b.active ? 1 : 0));
  if (b.password !== undefined) {
    sets.push('password_hash = ?');
    params.push(await hashPassword(b.password, c.get('config').pbkdf2Iterations));
  }
  if (!sets.length) fail(400, 'No hay cambios.');
  const r = await c
    .get('db')
    .run(`UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...params, nowIso(), id]);
  if (!r.changes) fail(404, 'Usuario no encontrado.');
  const u = await c.get('db').get<{ active: number }>(`SELECT ${PUBLIC_COLS} FROM users WHERE id = ?`, [id]);
  return c.json({ ...u, active: Number(u!.active) === 1 });
});
