// Fotos de publicaciones (públicas) y evidencias de entregas (privadas para las partes).
// El teléfono recomprime la foto antes de subirla (y así se borran los datos GPS/EXIF).
import { Hono } from 'hono';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Row } from '../db/types.js';
import { MAX_PHOTOS } from '../../shared/constants.js';
import { getActor, ownsPub } from '../access.js';
import { fail, newId, nowIso, rateLimit } from '../http.js';
import { isPublic } from './publications.js';

export const MAX_FILE_BYTES = 1_600_000;

/** Tipo real según los primeros bytes (no se confía en lo que dice el navegador). */
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') {
    return { type: 'image/webp', ext: 'webp' };
  }
  return null;
}

type EntityType = 'need' | 'donation' | 'delivery';

interface Access {
  canUpload: boolean;
  canView: boolean;
  isPublic: boolean;
}

async function accessFor(c: AppContext, a: Actor, type: EntityType, id: string): Promise<Access> {
  const db = c.get('db');
  if (type === 'need' || type === 'donation') {
    const row = await db.get<Row>(`SELECT * FROM ${type === 'need' ? 'needs' : 'donations'} WHERE id = ?`, [id]);
    if (!row) fail(404, 'No encontramos la publicación.');
    const own = ownsPub(a, row);
    const pub = isPublic(row!);
    return { canUpload: own, canView: pub || own || a.isStaff, isPublic: pub };
  }
  const d = await db.get<Row>('SELECT * FROM deliveries WHERE id = ?', [id]);
  if (!d) fail(404, 'No encontramos la entrega.');
  const need = await db.get<Row>('SELECT * FROM needs WHERE id = ?', [d!.need_id as string]);
  const donation = await db.get<Row>('SELECT * FROM donations WHERE id = ?', [d!.donation_id as string]);
  const party = ownsPub(a, need) || ownsPub(a, donation) || Boolean(a.user && d!.transporter_user_id === a.user.id);
  return { canUpload: party || a.isStaff, canView: party || a.isStaff, isPublic: false };
}

export const fileRoutes = new Hono<AppEnv>();

// Subir: el cuerpo es la imagen tal cual (image/jpeg, image/png o image/webp).
fileRoutes.post('/', async (c) => {
  const files = c.get('files');
  if (!files) fail(503, 'Las fotos no están configuradas en este servidor.');
  await rateLimit(c, 'fotos', 40, 3600);
  const type = c.req.query('entity_type') as EntityType;
  const entityId = c.req.query('entity_id') ?? '';
  if (!['need', 'donation', 'delivery'].includes(type) || !entityId) fail(400, 'Indica a qué publicación o entrega pertenece la foto.');
  const actor = await getActor(c);
  const access = await accessFor(c, actor, type, entityId);
  if (!access.canUpload) fail(403, 'No puedes agregar fotos aquí.');
  const db = c.get('db');
  const count = await db.get<{ n: number }>('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM files WHERE entity_type = ? AND entity_id = ?', [type, entityId]);
  if (Number(count?.n ?? 0) >= MAX_PHOTOS) fail(409, `Máximo ${MAX_PHOTOS} fotos.`);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.length) fail(400, 'La foto está vacía.');
  if (bytes.length > MAX_FILE_BYTES) fail(413, 'La foto es demasiado grande (máximo 1,5 MB).');
  const kind = sniffImage(bytes);
  if (!kind) fail(415, 'Solo se aceptan fotos JPG, PNG o WebP.');
  const id = newId();
  const key = `${type}/${entityId}/${id}.${kind!.ext}`;
  await files!.put(key, bytes, kind!.type);
  await db.run(
    'INSERT INTO files (id, entity_type, entity_id, storage_key, content_type, size, visibility, uploaded_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, type, entityId, key, kind!.type, bytes.length, type === 'delivery' ? 'privada' : 'publica', actor.user?.id ?? null, nowIso()],
  );
  return c.json({ id }, 201);
});

fileRoutes.get('/:id', async (c) => {
  const files = c.get('files');
  if (!files) fail(404, 'Foto no encontrada.');
  const db = c.get('db');
  const f = await db.get<Row>('SELECT * FROM files WHERE id = ?', [c.req.param('id')]);
  if (!f) fail(404, 'Foto no encontrada.');
  const actor = await getActor(c);
  const access = await accessFor(c, actor, f!.entity_type as EntityType, String(f!.entity_id));
  const publicFile = f!.visibility === 'publica' && access.isPublic;
  if (!publicFile && !access.canView) fail(403, 'No puedes ver esta foto.');
  const obj = await files!.get(String(f!.storage_key));
  if (!obj) fail(404, 'Foto no encontrada.');
  c.header('Content-Type', String(f!.content_type));
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', 'inline');
  c.header('Cache-Control', publicFile ? 'public, max-age=86400' : 'private, no-store');
  if (!publicFile) c.header('X-Private', '1');
  return c.body(obj!.body as ArrayBuffer);
});

fileRoutes.delete('/:id', async (c) => {
  const files = c.get('files');
  const db = c.get('db');
  const f = await db.get<Row>('SELECT * FROM files WHERE id = ?', [c.req.param('id')]);
  if (!f) fail(404, 'Foto no encontrada.');
  const actor = await getActor(c);
  const access = await accessFor(c, actor, f!.entity_type as EntityType, String(f!.entity_id));
  if (!access.canUpload && !actor.isStaff) fail(403, 'No puedes quitar esta foto.');
  await db.run('DELETE FROM files WHERE id = ?', [f!.id as string]);
  await files?.delete(String(f!.storage_key)).catch(() => undefined);
  return c.json({ ok: true });
});
