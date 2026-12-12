// Postgres real (compilado a WebAssembly) para comprobar el SQL que usará Supabase.
import { PGlite } from '@electric-sql/pglite';
import { createPgDb } from '../src/server/db/postgres.js';
import { apiSuite } from './api.suite.js';

apiSuite('Postgres/PGlite', async () => {
  const pg = new PGlite();
  return createPgDb({
    async query(sql, params) {
      const r = await pg.query<Record<string, unknown>>(sql, params);
      return { rows: r.rows, count: r.affectedRows ?? 0 };
    },
    async script(sql) {
      await pg.exec(sql);
    },
    async transaction(fn) {
      await pg.transaction(async (tx) => {
        await fn(async (sql, params) => {
          const r = await tx.query<Record<string, unknown>>(sql, params);
          return { rows: r.rows, count: r.affectedRows ?? 0 };
        });
      });
    },
  });
});
