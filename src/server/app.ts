import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { csrf } from 'hono/csrf';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { AppConfig } from './config.js';
import type { Db } from './db/types.js';
import type { AppEnv } from './env.js';
import type { FileStore } from './files/store.js';
import { loadSessionUser } from './auth.js';
import { readTokens } from './access.js';
import { nowIso } from './http.js';
import { idempotency } from './idempotency.js';
import { authRoutes } from './routes/auth.js';
import { needRoutes, donationRoutes } from './routes/publications.js';
import { commitmentRoutes } from './routes/commitments.js';
import { deliveryRoutes, trackRoutes } from './routes/deliveries.js';
import { fileRoutes, MAX_UPLOAD_BYTES } from './routes/files.js';
import { reportRoutes, verificationRoutes } from './routes/moderation.js';
import { orgRoutes } from './routes/organizations.js';
import { pointRoutes, volunteerRoutes } from './routes/community.js';
import { inventoryRoutes } from './routes/inventory.js';
import { markRoutes } from './routes/marks.js';
import { callRoutes } from './routes/calls.js';
import { conversationRoutes, notificationRoutes } from './routes/messages.js';
import { adminRoutes, catalogRoutes, mapRoutes, myRoutes, statsRoutes, zoneRoutes } from './routes/platform.js';

export interface AppDeps {
  db: Db;
  config: AppConfig;
  /** Almacén de fotos (R2, Supabase Storage o disco). Sin él, las fotos quedan desactivadas. */
  files?: FileStore | null;
}

/** Cada plataforma indica cómo obtener la base de datos, la configuración y el almacén para una petición. */
export type DepsResolver = (c: Context) => AppDeps | Promise<AppDeps>;

const tooLarge = (c: Context) => c.json({ error: 'La petición es demasiado grande.' }, 413);

export function createApp(resolve: DepsResolver) {
  const app = new Hono<AppEnv>();

  app.use('/api/*', secureHeaders({ crossOriginResourcePolicy: 'same-origin' }));
  app.use('/api/*', csrf());
  // Las fotos llegan como cuerpo binario; todo lo demás es JSON pequeño.
  app.use('/api/*', async (c, next) => {
    const isUpload = c.req.method === 'POST' && new URL(c.req.url).pathname === '/api/files';
    return bodyLimit({ maxSize: isUpload ? MAX_UPLOAD_BYTES : 64 * 1024, onError: tooLarge })(c, next);
  });
  app.use('/api/*', async (c, next) => {
    const { db, config, files } = await resolve(c);
    c.set('db', db);
    c.set('config', config);
    c.set('files', files ?? null);
    c.set('user', await loadSessionUser(c));
    await next();
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
    // Con sesión o enlaces de gestión, la respuesta puede traer datos privados: el service worker no la guarda.
    if (c.get('user') || readTokens(c).length) c.header('X-Private', '1');
  });
  // Reintentos con la misma clave (mala señal) devuelven la respuesta guardada en vez de repetir la acción.
  app.use('/api/*', idempotency());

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

  api.get('/config', (c) => c.json({ ...c.get('config').public, photos: Boolean(c.get('files')) }));

  api.route('/auth', authRoutes);
  api.route('/catalog', catalogRoutes);
  api.route('/needs', needRoutes);
  api.route('/donations', donationRoutes);
  api.route('/commitments', commitmentRoutes);
  api.route('/deliveries', deliveryRoutes);
  api.route('/marks', markRoutes);
  api.route('/calls', callRoutes);
  api.route('/track', trackRoutes);
  api.route('/files', fileRoutes);
  api.route('/verifications', verificationRoutes);
  api.route('/reports', reportRoutes);
  api.route('/organizations', orgRoutes);
  api.route('/volunteers', volunteerRoutes);
  api.route('/points', inventoryRoutes);
  api.route('/points', pointRoutes);
  api.route('/conversations', conversationRoutes);
  api.route('/notifications', notificationRoutes);
  api.route('/stats', statsRoutes);
  api.route('/zones', zoneRoutes);
  api.route('/map', mapRoutes);
  api.route('/my', myRoutes);
  api.route('/admin', adminRoutes);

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
