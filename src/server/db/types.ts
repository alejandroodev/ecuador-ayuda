export type SqlParam = string | number | null;

export interface Statement {
  sql: string;
  params?: SqlParam[];
}

export type Row = Record<string, unknown>;

/**
 * Acceso mínimo a la base de datos, igual en D1, Postgres (Supabase) y SQLite.
 * Las consultas usan `?` como marcador; el adaptador de Postgres lo convierte a `$1, $2...`.
 */
export interface Db {
  readonly dialect: 'sqlite' | 'postgres';
  all<T = Row>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: SqlParam[]): Promise<T | null>;
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  /** Ejecuta varias sentencias de forma atómica. */
  batch(statements: Statement[]): Promise<void>;
  /** Ejecuta un script con varias sentencias y sin parámetros (migraciones). */
  exec(script: string): Promise<void>;
}

export const normalizeParams = (params: SqlParam[] = []): SqlParam[] =>
  params.map((p) => (p === undefined ? null : p));
