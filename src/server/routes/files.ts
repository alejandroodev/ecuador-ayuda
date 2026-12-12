// Fotos de publicaciones (públicas) y evidencias de entregas (privadas para las partes).
// El teléfono recomprime la foto antes de subirla (y así se borran los datos GPS/EXIF) y genera una
// miniatura: las vistas pequeñas piden `?min=1` y no descargan la foto completa con mala señal.
import { Hono } from 'hono';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Row } from '../db/types.js';
import { MAX_PHOTOS } from '../../shared/constants.js';
import { getActor, ownsPub } from '../access.js';
import { fail, newId, nowIso, rateLimit } from '../http.js';
import { isPublic } from './publications.js';

export const MAX_FILE_BYTES = 1_600_000;
export const MAX_THUMB_BYTES = 120_000;
/** Límite del cuerpo de una subida: foto, miniatura y el sobre del formulario. */
export const MAX_UPLOAD_BYTES = MAX_FILE_BYTES + MAX_THUMB_BYTES + 8 * 1024;

type BlobLike = { arrayBuffer(): Promise<ArrayBuffer> };
const isBlob = (v: unknown): v is BlobLike => typeof v === 'object' && v !== null && typeof (v as BlobLike).arrayBuffer === 'function';

/** La foto llega como cuerpo binario, o como formulario con `foto` y `miniatura` (opcional). */
async function readUpload(c: AppContext): Promise<{ photo: Uint8Array; thumb: Uint8Array | null }> {
  if ((c.req.header('content-type') ?? '').startsWith('multipart/form-data')) {
    const form = await c.req.parseBody();
    if (!isBlob(form.foto)) fail(400, 'Falta la foto.');
    const photo = new Uint8Array(await (form.foto as BlobLike).arrayBuffer());
    const thumb = isBlob(form.miniatura) ? new Uint8Array(await form.miniatura.arrayBuffer()) : null;
    return { photo, thumb };
  }
  return { photo: new Uint8Array(await c.req.arrayBuffer()), thumb: null };
}

/** Tipo real según los primeros bytes (no se confía en lo que dice el navegador). */
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') {
    return { type: 'image/webp', ext: 'webp' };
  }
  return null;
}

type EntityType = 'need' | 'donation' | 'delivery' | 'mark';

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
  if (type === 'mark') {
    // Las fotos de una marca de entrega son públicas mientras la marca siga en el mapa.
    const m = await db.get<Row>('SELECT * FROM aid_marks WHERE id = ?', [id]);
    if (!m) fail(404, 'No encontramos la marca.');
    const own = ownsPub(a, m);
    const pub = Number(m!.hidden) === 0;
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
  if (!['need', 'donation', 'delivery', 'mark'].includes(type) || !entityId) fail(400, 'Indica a qué publicación o entrega pertenece la foto.');
  const actor = await getActor(c);
  const access = await accessFor(c, actor, type, entityId);
  if (!access.canUpload) fail(403, 'No puedes agregar fotos aquí.');
  const db = c.get('db');
  const count = await db.get<{ n: number }>('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM files WHERE entity_type = ? AND entity_id = ?', [type, entityId]);
  if (Number(count?.n ?? 0) >= MAX_PHOTOS) fail(409, `Máximo ${MAX_PHOTOS} fotos.`);
  const { photo: bytes, thumb } = await readUpload(c);
  if (!bytes.length) fail(400, 'La foto está vacía.');
  if (bytes.length > MAX_FILE_BYTES) fail(413, 'La foto es demasiado grande (máximo 1,5 MB).');
  const kind = sniffImage(bytes);
  if (!kind) fail(415, 'Solo se aceptan fotos JPG, PNG o WebP.');
  // La miniatura es opcional: si no es una imagen válida o pesa demasiado, se usa la foto completa.
  const thumbKind = thumb && thumb.length <= MAX_THUMB_BYTES ? sniffImage(thumb) : null;
  const id = newId();
  const key = `${type}/${entityId}/${id}.${kind!.ext}`;
  await files!.put(key, bytes, kind!.type);
  let thumbKey: string | null = null;
  if (thumb && thumbKind) {
    thumbKey = `${type}/${entityId}/${id}.min.${thumbKind.ext}`;
    await files!.put(thumbKey, thumb, thumbKind.type).catch(() => {
      thumbKey = null;
    });
  }
  await db.run(
    'INSERT INTO files (id, entity_type, entity_id, storage_key, content_type, size, visibility, uploaded_by_user_id, created_at, thumb_key, thumb_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      id,
      type,
      entityId,
      key,
      kind!.type,
      bytes.length,
      type === 'delivery' ? 'privada' : 'publica',
      actor.user?.id ?? null,
      nowIso(),
      thumbKey,
      thumbKey ? thumbKind!.type : null,
    ],
  );
  return c.json({ id, thumb: Boolean(thumbKey) }, 201);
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
  // `?min=1`: la miniatura si existe; si no, la foto completa.
  const useThumb = c.req.query('min') === '1' && Boolean(f!.thumb_key);
  const obj = await files!.get(String(useThumb ? f!.thumb_key : f!.storage_key));
  if (!obj) fail(404, 'Foto no encontrada.');
  c.header('Content-Type', String(useThumb ? f!.thumb_type : f!.content_type));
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
  if (f!.thumb_key) await files?.delete(String(f!.thumb_key)).catch(() => undefined);
  return c.json({ ok: true });
});
