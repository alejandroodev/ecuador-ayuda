// Máquina propia: Node.js sirve la página (dist/) y la API.
// Base de datos: SQLite en data/alertas.db, o Postgres si defines DATABASE_URL.
import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from '../server/app.js';
import { configFromEnv } from '../server/config.js';
import { createSqliteDb } from '../server/db/sqlite.js';
import { createPostgresDb } from '../server/db/postgres.js';
import { runMigrations } from '../server/db/migrate.js';
import { loadMigrationFiles } from '../server/db/migrate-node.js';
import { diskStore } from '../server/files/disk.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const isProd = process.env.NODE_ENV === 'production';
const config = configFromEnv(process.env);

if (!config.jwtSecret) {
  if (isProd) {
    console.error('Falta JWT_SECRET. Define una cadena larga y aleatoria en las variables de entorno.');
    process.exit(1);
  }
  config.jwtSecret = crypto.randomUUID() + crypto.randomUUID();
  console.warn('[aviso] JWT_SECRET no está definido: uso uno temporal (las sesiones se cierran al reiniciar).');
}
if (!config.adminEmail || !config.adminPassword) {
  console.warn('[aviso] Define ADMIN_EMAIL y ADMIN_PASSWORD para crear el primer administrador.');
}

const db = process.env.DATABASE_URL
  ? createPostgresDb(process.env.DATABASE_URL)
  : createSqliteDb(process.env.SQLITE_PATH ?? 'data/alertas.db');

const applied = await runMigrations(db, loadMigrationFiles(db.dialect));
if (applied.length) console.log(`Migraciones aplicadas: ${applied.join(', ')}`);

// Fotos y evidencias en una carpeta del servidor (inclúyela en tus respaldos).
const files = diskStore(process.env.UPLOADS_DIR ?? 'data/uploads');

const app = createApp(() => ({ db, config, files }));

const distDir = process.env.STATIC_DIR ?? './dist';
if (existsSync(distDir)) {
  app.use(
    '*',
    serveStatic({
      root: distDir,
      onFound: (path, c) => {
        if (path.includes('/assets/')) c.header('Cache-Control', 'public, max-age=31536000, immutable');
        else c.header('Cache-Control', 'no-cache');
      },
    }),
  );
} else if (isProd) {
  console.warn(`[aviso] No existe ${distDir}: ejecuta "npm run build" para generar la página.`);
}

const port = Number(process.env.PORT ?? 8787);
const hostname = process.env.HOST ?? '0.0.0.0';
serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`Ecuador Ayuda escuchando en http://localhost:${port} (base de datos: ${db.dialect})`);
});
