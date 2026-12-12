import type { Db } from './types.js';

export interface MigrationFile {
  name: string;
  sql: string;
}

/**
 * Aplica, en orden, las migraciones que aún no se aplicaron (tabla `_migrations`).
 * Se usa en la máquina propia, en `npm run migrate:pg` y en las pruebas.
 * En Cloudflare D1 las migraciones las aplica `wrangler d1 migrations apply`.
 */
export async function runMigrations(db: Db, files: MigrationFile[]): Promise<string[]> {
  await db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  // En Supabase, toda tabla de "public" sin RLS se puede leer y modificar con la clave pública.
  if (db.dialect === 'postgres') await db.exec('ALTER TABLE _migrations ENABLE ROW LEVEL SECURITY');
  const done = new Set((await db.all<{ name: string }>('SELECT name FROM _migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(file.name)) continue;
    await db.exec(file.sql);
    await db.run('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)', [file.name, new Date().toISOString()]);
    applied.push(file.name);
  }
  return applied;
}
