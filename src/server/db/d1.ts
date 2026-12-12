import { normalizeParams, type Db, type SqlParam } from './types.js';

// Tipos mínimos de Cloudflare D1 (evita depender de @cloudflare/workers-types).
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = unknown>(): Promise<{ results: T[] }>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
  exec(query: string): Promise<unknown>;
}

export function createD1Db(d1: D1DatabaseLike): Db {
  const stmt = (sql: string, params?: SqlParam[]) => {
    const p = normalizeParams(params);
    const s = d1.prepare(sql);
    return p.length ? s.bind(...p) : s;
  };
  return {
    dialect: 'sqlite',
    async all<T>(sql: string, params?: SqlParam[]) {
      const { results } = await stmt(sql, params).all<T>();
      return results ?? [];
    },
    async get<T>(sql: string, params?: SqlParam[]) {
      return (await stmt(sql, params).first<T>()) ?? null;
    },
    async run(sql: string, params?: SqlParam[]) {
      const r = await stmt(sql, params).run();
      return { changes: r.meta?.changes ?? 0 };
    },
    async batch(statements) {
      if (!statements.length) return;
      await d1.batch(statements.map((s) => stmt(s.sql, s.params)));
    },
    async exec(script) {
      await d1.exec(script);
    },
  };
}
