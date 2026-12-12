// Mensajes internos (PRD 6.7) y avisos. Las conversaciones son entre una necesidad y una donación
// con algún compromiso, o una consulta de una persona con cuenta sobre una publicación.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Actor, AppContext, AppEnv } from '../env.js';
import type { Db, Row, Statement } from '../db/types.js';
import { getActor, ownsPub } from '../access.js';
import { notifyStmt, pubRecipient } from '../domain.js';
import { fail, idSchema, marks, newId, nowIso, parseLimit, rateLimit, readJson } from '../http.js';

type Side = 'need' | 'donation' | 'user' | 'staff';

interface ConvCtx {
  conv: Row;
  need: Row | null;
  donation: Row | null;
  sides: Side[];
}

function sidesFor(a: Actor, conv: Row, need: Row | null, donation: Row | null): Side[] {
  const out: Side[] = [];
  if (need && ownsPub(a, need)) out.push('need');
  if (donation && ownsPub(a, donation)) out.push('donation');
  if (a.user && conv.user_id === a.user.id) out.push('user');
  if (a.isStaff) out.push('staff');
  return out;
}

const readerKey = (side: Side, conv: Row) =>
  side === 'need' ? `need:${conv.need_id}` : side === 'donation' ? `donation:${conv.donation_id}` : side === 'user' ? `user:${conv.user_id}` : 'staff';

async function loadConv(c: AppContext, id: string): Promise<ConvCtx> {
  const db = c.get('db');
  const conv = await db.get<Row>('SELECT * FROM conversations WHERE id = ?', [id]);
  if (!conv) fail(404, 'No encontramos esa conversación.');
  const need = conv!.need_id ? await db.get<Row>('SELECT * FROM needs WHERE id = ?', [conv!.need_id as string]) : null;
  const donation = conv!.donation_id ? await db.get<Row>('SELECT * FROM donations WHERE id = ?', [conv!.donation_id as string]) : null;
  const sides = sidesFor(await getActor(c), conv!, need, donation);
  if (!sides.length) fail(403, 'No participas en esta conversación.');
  return { conv: conv!, need, donation, sides };
}

/** Conversaciones visibles para quien pregunta: por cuenta, organizaciones y enlaces de gestión. */
async function myPubIds(db: Db, a: Actor) {
  const needs = new Set<string>();
  const donations = new Set<string>();
  const conds: string[] = [];
  const params: string[] = [];
  if (a.user) {
    conds.push('owner_user_id = ?');
    params.push(a.user.id);
  }
  const orgs = [...a.orgs.keys()];
  if (orgs.length) {
    conds.push(`org_id IN (${marks(orgs.length)})`);
    params.push(...orgs);
  }
  const hashes = [...a.tokenHashes];
  if (hashes.length) {
    conds.push(`manage_token_hash IN (${marks(hashes.length)})`);
    params.push(...hashes);
  }
  if (conds.length) {
    for (const r of await db.all<{ id: string }>(`SELECT id FROM needs WHERE ${conds.join(' OR ')} LIMIT 500`, params)) needs.add(r.id);
    for (const r of await db.all<{ id: string }>(`SELECT id FROM donations WHERE ${conds.join(' OR ')} LIMIT 500`, params)) donations.add(r.id);
  }
  return { needs: [...needs], donations: [...donations] };
}

export const conversationRoutes = new Hono<AppEnv>();

conversationRoutes.get('/', async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const mine = await myPubIds(db, a);
  const conds: string[] = [];
  const params: string[] = [];
  if (mine.needs.length) {
    conds.push(`cv.need_id IN (${marks(mine.needs.length)})`);
    params.push(...mine.needs);
  }
  if (mine.donations.length) {
    conds.push(`cv.donation_id IN (${marks(mine.donations.length)})`);
    params.push(...mine.donations);
  }
  if (a.user) {
    conds.push('cv.user_id = ?');
    params.push(a.user.id);
  }
  if (!conds.length) return c.json({ items: [] });
  const rows = await db.all<Row>(
    `SELECT cv.*, n.title AS need_title, d.title AS donation_title,
       (SELECT body FROM messages m WHERE m.conversation_id = cv.id AND m.hidden = 0 ORDER BY m.created_at DESC LIMIT 1) AS last_body
     FROM conversations cv LEFT JOIN needs n ON n.id = cv.need_id LEFT JOIN donations d ON d.id = cv.donation_id
     WHERE ${conds.join(' OR ')} ORDER BY cv.last_message_at DESC LIMIT 100`,
    params,
  );
  const items = [];
  for (const r of rows) {
    const need = r.need_id ? await pubOwner(db, 'needs', r.need_id) : null;
    const donation = r.donation_id ? await pubOwner(db, 'donations', r.donation_id) : null;
    const sides = sidesFor(a, r, need, donation);
    items.push({ ...r, unread: await unreadCount(db, r, sides) });
  }
  return c.json({ items });
});

async function pubOwner(db: Db, table: 'needs' | 'donations', id: unknown) {
  return db.get<Row>(`SELECT id, owner_user_id, org_id, manage_token_hash FROM ${table} WHERE id = ?`, [id as string]);
}

async function unreadCount(db: Db, conv: Row, sides: Side[]): Promise<number> {
  if (!sides.length) return 0;
  const side = sides[0];
  const read = await db.get<{ last_read_at: string }>('SELECT last_read_at FROM conversation_reads WHERE conversation_id = ? AND reader_key = ?', [
    conv.id as string,
    readerKey(side, conv),
  ]);
  const r = await db.get<{ n: number }>(
    `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM messages WHERE conversation_id = ? AND hidden = 0 AND sender_side NOT IN (${marks(sides.length)}) AND created_at > ?`,
    [conv.id as string, ...sides, read?.last_read_at ?? '1970'],
  );
  return Number(r?.n ?? 0);
}

// Abrir (o reutilizar) una conversación.
conversationRoutes.post('/', async (c) => {
  const db = c.get('db');
  const a = await getActor(c);
  const b = await readJson(c, z.object({ need_id: idSchema.optional(), donation_id: idSchema.optional() }));
  if (!b.need_id && !b.donation_id) fail(400, 'Indica la necesidad o la donación.');
  const need = b.need_id ? await db.get<Row>('SELECT * FROM needs WHERE id = ?', [b.need_id]) : null;
  const donation = b.donation_id ? await db.get<Row>('SELECT * FROM donations WHERE id = ?', [b.donation_id]) : null;
  if ((b.need_id && !need) || (b.donation_id && !donation)) fail(404, 'No encontramos la publicación.');
  const now = nowIso();
  if (need && donation) {
    if (!ownsPub(a, need) && !ownsPub(a, donation) && !a.isStaff) fail(403, 'Solo las partes pueden escribirse.');
    const link = await db.get('SELECT 1 AS ok FROM commitments WHERE need_id = ? AND donation_id = ?', [b.need_id!, b.donation_id!]);
    if (!link) fail(409, 'Primero propongan un compromiso entre la necesidad y la donación.');
    const existing = await db.get<{ id: string }>('SELECT id FROM conversations WHERE need_id = ? AND donation_id = ?', [b.need_id!, b.donation_id!]);
    if (existing) return c.json({ id: existing.id });
    const id = newId();
    await db.run('INSERT INTO conversations (id, need_id, donation_id, user_id, created_at, last_message_at) VALUES (?, ?, ?, NULL, ?, ?)', [
      id, b.need_id!, b.donation_id!, now, now,
    ]);
    return c.json({ id }, 201);
  }
  // Consulta: una persona con cuenta pregunta por una publicación ajena.
  if (!a.user) fail(401, 'Inicia sesión para hacer una consulta.');
  const pub = (need ?? donation)!;
  if (ownsPub(a, pub)) fail(400, 'Esta publicación es tuya.');
  const col = need ? 'need_id' : 'donation_id';
  const existing = await db.get<{ id: string }>(`SELECT id FROM conversations WHERE ${col} = ? AND user_id = ? AND ${need ? 'donation_id' : 'need_id'} IS NULL`, [
    String(pub.id),
    a.user!.id,
  ]);
  if (existing) return c.json({ id: existing.id });
  const id = newId();
  await db.run(`INSERT INTO conversations (id, ${col}, user_id, created_at, last_message_at) VALUES (?, ?, ?, ?, ?)`, [id, String(pub.id), a.user!.id, now, now]);
  return c.json({ id }, 201);
});

conversationRoutes.get('/:id', async (c) => {
  const db = c.get('db');
  const x = await loadConv(c, c.req.param('id'));
  const a = await getActor(c);
  const messages = await db.all<Row>(
    'SELECT id, sender_side, sender_label, body, created_at FROM messages WHERE conversation_id = ? AND hidden = 0 ORDER BY created_at, id LIMIT ?',
    [x.conv.id as string, parseLimit(c.req.query('limit'), 200, 500)],
  );
  const now = nowIso();
  for (const side of x.sides) {
    await db.run(
      'INSERT INTO conversation_reads (conversation_id, reader_key, last_read_at) VALUES (?, ?, ?) ON CONFLICT (conversation_id, reader_key) DO UPDATE SET last_read_at = excluded.last_read_at',
      [x.conv.id as string, readerKey(side, x.conv), now],
    );
  }
  return c.json({
    id: x.conv.id,
    need: x.need ? { id: x.need.id, title: x.need.title } : null,
    donation: x.donation ? { id: x.donation.id, title: x.donation.title } : null,
    inquiry: Boolean(x.conv.user_id),
    my_sides: x.sides,
    messages: messages.map((m) => ({ ...m, mine: x.sides.includes(m.sender_side as Side) })),
    viewer_name: a.user?.name ?? null,
  });
});

conversationRoutes.post('/:id/messages', async (c) => {
  await rateLimit(c, 'mensaje', 120, 3600);
  const db = c.get('db');
  const x = await loadConv(c, c.req.param('id'));
  const a = await getActor(c);
  const b = await readJson(c, z.object({ body: z.string().trim().min(1, 'Escribe un mensaje').max(2000) }));
  const side = x.sides[0];
  const label =
    side === 'staff'
      ? `${a.user!.name} (coordinación)`
      : a.user
        ? a.user.name
        : side === 'need'
          ? 'Quien necesita la ayuda'
          : 'Quien dona';
  const now = nowIso();
  const id = newId();
  const stmts: Statement[] = [
    {
      sql: 'INSERT INTO messages (id, conversation_id, sender_side, sender_user_id, sender_label, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [id, x.conv.id as string, side, a.user?.id ?? null, label, b.body, now],
    },
    { sql: 'UPDATE conversations SET last_message_at = ? WHERE id = ?', params: [now, x.conv.id as string] },
    {
      sql: 'INSERT INTO conversation_reads (conversation_id, reader_key, last_read_at) VALUES (?, ?, ?) ON CONFLICT (conversation_id, reader_key) DO UPDATE SET last_read_at = excluded.last_read_at',
      params: [x.conv.id as string, readerKey(side, x.conv), now],
    },
  ];
  const link = `#/mensajes/${x.conv.id}`;
  const preview = b.body.slice(0, 140);
  if (x.need && !x.sides.includes('need')) stmts.push(notifyStmt(pubRecipient('need', x.need), 'mensaje', `Mensaje de ${label}`, preview, link, now));
  if (x.donation && !x.sides.includes('donation')) stmts.push(notifyStmt(pubRecipient('donation', x.donation), 'mensaje', `Mensaje de ${label}`, preview, link, now));
  if (x.conv.user_id && !x.sides.includes('user')) stmts.push(notifyStmt(`user:${x.conv.user_id}`, 'mensaje', `Mensaje de ${label}`, preview, link, now));
  await db.batch(stmts);
  return c.json({ id }, 201);
});

// ---------- Avisos ----------
export const notificationRoutes = new Hono<AppEnv>();

async function recipientKeys(db: Db, a: Actor): Promise<string[]> {
  const keys: string[] = [];
  if (a.user) keys.push(`user:${a.user.id}`);
  for (const id of a.orgs.keys()) keys.push(`org:${id}`);
  const mine = await myPubIds(db, a);
  keys.push(...mine.needs.map((id) => `need:${id}`), ...mine.donations.map((id) => `donation:${id}`));
  return keys.slice(0, 900);
}

notificationRoutes.get('/', async (c) => {
  const db = c.get('db');
  const keys = await recipientKeys(db, await getActor(c));
  if (!keys.length) return c.json({ items: [], unread: 0 });
  const items = await db.all<Row>(
    `SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE recipient_key IN (${marks(keys.length)}) ORDER BY created_at DESC LIMIT ?`,
    [...keys, parseLimit(c.req.query('limit'), 50, 200)],
  );
  const unread = await db.get<{ n: number }>(
    `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM notifications WHERE recipient_key IN (${marks(keys.length)}) AND read_at IS NULL`,
    keys,
  );
  return c.json({ items, unread: Number(unread?.n ?? 0) });
});

notificationRoutes.get('/count', async (c) => {
  const db = c.get('db');
  const keys = await recipientKeys(db, await getActor(c));
  if (!keys.length) return c.json({ unread: 0 });
  const unread = await db.get<{ n: number }>(
    `SELECT CAST(COUNT(*) AS INTEGER) AS n FROM notifications WHERE recipient_key IN (${marks(keys.length)}) AND read_at IS NULL`,
    keys,
  );
  return c.json({ unread: Number(unread?.n ?? 0) });
});

notificationRoutes.post('/read', async (c) => {
  const db = c.get('db');
  const b = await readJson(c, z.object({ ids: z.array(idSchema).max(200).optional() }));
  const keys = await recipientKeys(db, await getActor(c));
  if (!keys.length) return c.json({ ok: true });
  const now = nowIso();
  if (b.ids?.length) {
    await db.run(
      `UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND id IN (${marks(b.ids.length)}) AND recipient_key IN (${marks(keys.length)})`,
      [now, ...b.ids, ...keys],
    );
  } else {
    await db.run(`UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND recipient_key IN (${marks(keys.length)})`, [now, ...keys]);
  }
  return c.json({ ok: true });
});
