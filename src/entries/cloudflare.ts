// Cloudflare Workers + D1. La página (dist/) la sirve el binding de assets de wrangler.toml.
// Las fotos van a R2 si existe el binding FILES (opcional).
import { createApp } from '../server/app.js';
import { configFromEnv } from '../server/config.js';
import { createD1Db, type D1DatabaseLike } from '../server/db/d1.js';
import { r2Store, type R2BucketLike } from '../server/files/store.js';

interface Env extends Record<string, unknown> {
  DB: D1DatabaseLike;
  FILES?: R2BucketLike;
  ASSETS: { fetch: (request: Request) => Promise<Response> };
}

const app = createApp((c) => {
  const env = c.env as Env;
  return { db: createD1Db(env.DB), config: configFromEnv(env), files: env.FILES ? r2Store(env.FILES) : null };
});

// Todo lo que no es /api lo resuelven los archivos estáticos.
app.all('*', (c) => (c.env as Env).ASSETS.fetch(c.req.raw));

export default app;
