import postgres from 'postgres';
import { normalizeParams, type Db, type Row, type SqlParam } from './types.js';

/** Convierte los marcadores `?` a `$1, $2...` ignorando los que están dentro de comillas. */
export function toPgPlaceholders(sql: string): string {
  let out = '';
  let n = 0;
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === '?') {
      out += `$${++n}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export interface PgResult {
  rows: Row[];
  count: number;
}

/** Lo que necesita el adaptador de un cliente Postgres (postgres.js, PGlite...). */
export interface PgExecutor {
  query(sql: string, params: SqlParam[]): Promise<PgResult>;
  script(sql: string): Promise<void>;
  transaction(fn: (query: PgExecutor['query']) => Promise<void>): Promise<void>;
}

export function createPgDb(exec: PgExecutor): Db {
  const q = (sql: string, params?: SqlParam[]) => exec.query(toPgPlaceholders(sql), normalizeParams(params));
  return {
    dialect: 'postgres',
    async all<T>(sql: string, params?: SqlParam[]) {
      return (await q(sql, params)).rows as T[];
    },
    async get<T>(sql: string, params?: SqlParam[]) {
      return ((await q(sql, params)).rows[0] as T | undefined) ?? null;
    },
    async run(sql: string, params?: SqlParam[]) {
      return { changes: (await q(sql, params)).count };
    },
    async batch(statements) {
      if (!statements.length) return;
      await exec.transaction(async (query) => {
        for (const s of statements) await query(toPgPlaceholders(s.sql), normalizeParams(s.params));
      });
    },
    async exec(script) {
      await exec.script(script);
    },
  };
}

/**
 * Conexión a Postgres/Supabase con postgres.js.
 * En Vercel usa la cadena del "Transaction pooler" de Supabase (puerto 6543).
 */
export function createPostgresDb(url: string): Db {
  const sql = postgres(url, {
    prepare: false, // necesario con el pooler en modo transacción
    max: Number(process.env.PG_POOL_MAX ?? 5),
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => {},
  });
  const toResult = (r: Row[] & { count?: number | null }): PgResult => ({ rows: [...r], count: r.count ?? 0 });
  return createPgDb({
    async query(text, params) {
      return toResult(await sql.unsafe(text, params as never[]));
    },
    async script(text) {
      await sql.unsafe(text);
    },
    async transaction(fn) {
      await sql.begin(async (tx) => {
        await fn(async (text, params) => toResult(await tx.unsafe(text, params as never[])));
      });
    },
  });
}
