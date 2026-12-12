import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MigrationFile } from './migrate.js';

/** Lee los archivos .sql de migrations/<dialecto> (solo en Node). */
export function loadMigrationFiles(dialect: 'sqlite' | 'postgres', baseDir = process.cwd()): MigrationFile[] {
  const dir = resolve(baseDir, 'migrations', dialect);
  if (!existsSync(dir)) throw new Error(`No se encontró la carpeta de migraciones: ${dir}`);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}
