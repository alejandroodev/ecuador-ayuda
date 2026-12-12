// Aplica las migraciones de Postgres (Supabase) usando DATABASE_URL.
//   DATABASE_URL=... npm run migrate:pg      (o definida en .env)
import { existsSync } from 'node:fs';
import { createPostgresDb } from '../src/server/db/postgres.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { loadMigrationFiles } from '../src/server/db/migrate-node.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Define DATABASE_URL con la cadena de conexión de Supabase/Postgres.');
  process.exit(1);
}
const db = createPostgresDb(url);
const applied = await runMigrations(db, loadMigrationFiles('postgres'));
console.log(applied.length ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base de datos ya estaba al día.');
process.exit(0);
