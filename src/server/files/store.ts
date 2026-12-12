// Almacén de fotos y evidencias. Cada plataforma usa el suyo:
// Cloudflare R2, Supabase Storage o una carpeta del servidor. Las pruebas usan memoria.

export interface StoredFile {
  body: ReadableStream | Uint8Array | ArrayBuffer;
  contentType?: string;
}

export interface FileStore {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<StoredFile | null>;
  delete(key: string): Promise<void>;
}

export function memoryStore(): FileStore {
  const files = new Map<string, { data: Uint8Array; contentType: string }>();
  return {
    async put(key, data, contentType) {
      files.set(key, { data: data.slice(), contentType });
    },
    async get(key) {
      const f = files.get(key);
      return f ? { body: f.data, contentType: f.contentType } : null;
    },
    async delete(key) {
      files.delete(key);
    },
  };
}

// ---------- Cloudflare R2 (binding FILES en wrangler.toml) ----------
export interface R2BucketLike {
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
  delete(key: string): Promise<void>;
}

export function r2Store(bucket: R2BucketLike): FileStore {
  return {
    async put(key, data, contentType) {
      await bucket.put(key, data, { httpMetadata: { contentType } });
    },
    async get(key) {
      const obj = await bucket.get(key);
      return obj ? { body: obj.body, contentType: obj.httpMetadata?.contentType } : null;
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

// ---------- Supabase Storage (bucket privado, con la clave de servicio) ----------
export function supabaseStore(url: string, serviceKey: string, bucket = 'evidencias'): FileStore {
  const base = `${url.replace(/\/+$/, '')}/storage/v1`;
  const headers = { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey };
  let bucketReady = false;

  async function ensureBucket() {
    if (bucketReady) return;
    const res = await fetch(`${base}/bucket`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ id: bucket, name: bucket, public: false }),
    });
    // 200: creado; 400/409: ya existía.
    if (!res.ok && res.status !== 400 && res.status !== 409) throw new Error(`Supabase Storage: no se pudo crear el bucket (${res.status})`);
    bucketReady = true;
  }

  return {
    async put(key, data, contentType) {
      const upload = () =>
        fetch(`${base}/object/${bucket}/${key}`, {
          method: 'POST',
          headers: { ...headers, 'content-type': contentType, 'x-upsert': 'true' },
          body: data as BodyInit,
        });
      let res = await upload();
      if (!res.ok && (res.status === 404 || res.status === 400)) {
        await ensureBucket();
        res = await upload();
      }
      if (!res.ok) throw new Error(`Supabase Storage: no se pudo guardar el archivo (${res.status})`);
    },
    async get(key) {
      const res = await fetch(`${base}/object/authenticated/${bucket}/${key}`, { headers });
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok || !res.body) throw new Error(`Supabase Storage: no se pudo leer el archivo (${res.status})`);
      return { body: res.body, contentType: res.headers.get('content-type') ?? undefined };
    },
    async delete(key) {
      await fetch(`${base}/object/${bucket}/${key}`, { method: 'DELETE', headers });
    },
  };
}
