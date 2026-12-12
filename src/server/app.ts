import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { csrf } from 'hono/csrf';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { AppConfig } from './config.js';
import type { Db } from './db/types.js';
import type { AppEnv } from './env.js';
import { loadSessionUser } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { requestRoutes } from './routes/requests.js';
import { offerRoutes } from './routes/offers.js';
import { pointRoutes } from './routes/points.js';
import { alertRoutes } from './routes/alerts.js';
import { deliveryRoutes, trackRoutes } from './routes/deliveries.js';
import { userRoutes } from './routes/users.js';
import { nowIso } from './http.js';

export interface AppDeps {
  db: Db;
  config: AppConfig;
}

/** Cada plataforma indica cómo obtener la base de datos y la configuración para una petición. */
export type DepsResolver = (c: Context) => AppDeps | Promise<AppDeps>;

export function createApp(resolve: DepsResolver) {
  const app = new Hono<AppEnv>();

  app.use('/api/*', secureHeaders());
  app.use('/api/*', csrf());
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: 'La petición es demasiado grande.' }, 413) }));
  app.use('/api/*', async (c, next) => {
    const { db, config } = await resolve(c);
    c.set('db', db);
    c.set('config', config);
    c.set('user', await loadSessionUser(c));
    await next();
    c.header('Cache-Control', 'no-store');
    // Con sesión, las respuestas pueden traer contactos: el service worker nunca las guarda.
    if (c.get('user')) c.header('X-Private', '1');
  });

  const api = new Hono<AppEnv>();

  api.get('/health', async (c) => {
    try {
      await c.get('db').get('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users');
      return c.json({ ok: true, dialect: c.get('db').dialect, time: nowIso() });
    } catch (err) {
      console.error(err);
      return c.json({ ok: false, error: 'La base de datos no responde o faltan las tablas (ejecuta las migraciones).' }, 503);
    }
  });

  api.get('/config', (c) => c.json(c.get('config').public));

  api.get('/stats', async (c) => {
    const db = c.get('db');
    const count = async (sql: string, params: string[] = []) =>
      Number((await db.get<{ n: number }>(`SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ${sql}`, params))?.n ?? 0);
    const now = nowIso();
    const [openRequests, inProgress, attended, offers, delivered, points, alerts] = await Promise.all([
      count("help_requests WHERE hidden = 0 AND status = 'abierto'"),
      count("help_requests WHERE hidden = 0 AND status = 'en_proceso'"),
      count("help_requests WHERE hidden = 0 AND status = 'atendido'"),
      count("donation_offers WHERE hidden = 0 AND status = 'disponible'"),
      count("deliveries WHERE status = 'entregado'"),
      count('collection_points WHERE active = 1'),
      count('alerts WHERE active = 1 AND (starts_at IS NULL OR starts_at <= ?) AND (expires_at IS NULL OR expires_at > ?)', [now, now]),
    ]);
    return c.json({ openRequests, inProgress, attended, offers, delivered, points, alerts });
  });

  api.route('/auth', authRoutes);
  api.route('/requests', requestRoutes);
  api.route('/offers', offerRoutes);
  api.route('/points', pointRoutes);
  api.route('/alerts', alertRoutes);
  api.route('/deliveries', deliveryRoutes);
  api.route('/track', trackRoutes);
  api.route('/users', userRoutes);

  api.notFound((c) => c.json({ error: 'Ruta no encontrada.' }, 404));

  app.route('/api', api);

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      return c.json({ error: err.message || 'Error' }, err.status);
    }
    console.error(err);
    return c.json({ error: 'Ocurrió un error inesperado. Inténtalo de nuevo.' }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
