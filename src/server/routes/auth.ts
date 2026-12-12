import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv, SessionUser } from '../env.js';
import {
  SESSION_COOKIE,
  SESSION_DAYS,
  createSessionToken,
  hashPassword,
  isSecureRequest,
  verifyPassword,
} from '../auth.js';
import { fail, newId, nowIso, rateLimit, readJson } from '../http.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(1).max(200),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/login', async (c) => {
  await rateLimit(c, 'login', 10, 15 * 60);
  const { email, password } = await readJson(c, loginSchema);
  const db = c.get('db');
  const config = c.get('config');
  if (!config.jwtSecret) fail(503, 'Falta configurar JWT_SECRET en el servidor.');

  let row = await db.get<SessionUser & { password_hash: string; active: number }>(
    'SELECT id, name, email, role, active, password_hash FROM users WHERE email = ?',
    [email],
  );

  // Primer arranque: si no hay usuarios, se crea el administrador definido en ADMIN_EMAIL / ADMIN_PASSWORD.
  if (!row && config.adminEmail && config.adminPassword && email === config.adminEmail) {
    const total = await db.get<{ n: number }>('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users');
    if (Number(total?.n ?? 0) === 0 && password === config.adminPassword) {
      const now = nowIso();
      const user = {
        id: newId(),
        name: 'Administrador',
        email,
        role: 'admin' as const,
        password_hash: await hashPassword(password, config.pbkdf2Iterations),
      };
      await db.run(
        'INSERT INTO users (id, name, email, password_hash, role, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
        [user.id, user.name, user.email, user.password_hash, user.role, now, now],
      );
      row = { ...user, active: 1 };
    }
  }

  if (!row || !Number(row.active) || !(await verifyPassword(password, row.password_hash))) {
    fail(401, 'Correo o contraseña incorrectos.');
  }
  const user: SessionUser = { id: row!.id, name: row!.name, email: row!.email, role: row!.role };
  const token = await createSessionToken(user, config.jwtSecret);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
  return c.json({ user });
});

authRoutes.post('/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isSecureRequest(c) });
  return c.json({ ok: true });
});

authRoutes.get('/me', (c) => c.json({ user: c.get('user') }));
