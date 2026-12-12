import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeParams, type Db, type Row, type SqlParam } from './types.js';

/** SQLite incluido en Node.js (node:sqlite). Para la máquina propia y las pruebas. */
export function createSqliteDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');

  const plain = <T>(row: unknown): T => ({ ...(row as Row) }) as T;

  return {
    dialect: 'sqlite',
    async all<T>(sql: string, params?: SqlParam[]) {
      return db.prepare(sql).all(...normalizeParams(params)).map((r) => plain<T>(r));
    },
    async get<T>(sql: string, params?: SqlParam[]) {
      const r = db.prepare(sql).get(...normalizeParams(params));
      return r ? plain<T>(r) : null;
    },
    async run(sql: string, params?: SqlParam[]) {
      const r = db.prepare(sql).run(...normalizeParams(params));
      return { changes: Number(r.changes) };
    },
    async batch(statements) {
      if (!statements.length) return;
      db.exec('BEGIN');
      try {
        for (const s of statements) db.prepare(s.sql).run(...normalizeParams(s.params));
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(script) {
      db.exec(script);
    },
  };
}
