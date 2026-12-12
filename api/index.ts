// Vercel: función que atiende /api/* (ver vercel.json). La base de datos es Supabase (Postgres)
// y las fotos van a Supabase Storage si defines SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.
// La página se sirve como archivos estáticos desde dist/.
import { createApp } from '../src/server/app.js';
import { configFromEnv, envStr } from '../src/server/config.js';
import { createPostgresDb } from '../src/server/db/postgres.js';
import type { Db } from '../src/server/db/types.js';
import { supabaseStore } from '../src/server/files/store.js';

let db: Db | null = null;
const config = configFromEnv(process.env);
const supabaseUrl = envStr(process.env, 'SUPABASE_URL');
const supabaseKey = envStr(process.env, 'SUPABASE_SERVICE_ROLE_KEY');
const files = supabaseUrl && supabaseKey ? supabaseStore(supabaseUrl, supabaseKey, envStr(process.env, 'SUPABASE_BUCKET', 'evidencias')) : null;

const app = createApp(() => {
  if (!process.env.DATABASE_URL) throw new Error('Falta la variable DATABASE_URL (cadena de conexión de Supabase).');
  db ??= createPostgresDb(process.env.DATABASE_URL);
  return { db, config, files };
});

const handler = (request: Request) => app.fetch(request);

export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const PUT = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
