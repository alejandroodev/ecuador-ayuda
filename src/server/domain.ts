// Reglas compartidas: estados calculados a partir de las cantidades, historial, avisos y mantenimiento.
import type { Db, Row, Statement } from './db/types.js';
import { newId, nowIso } from './http.js';

export type PubKind = 'need' | 'donation';

export interface KindInfo {
  kind: PubKind;
  table: 'needs' | 'donations';
  items: 'need_items' | 'donation_items';
  fk: 'need_id' | 'donation_id';
  total: 'qty_requested' | 'qty_available';
  done: 'qty_received' | 'qty_delivered';
  path: 'necesidad' | 'donacion';
  label: string;
}

export const KINDS: Record<PubKind, KindInfo> = {
  need: {
    kind: 'need',
    table: 'needs',
    items: 'need_items',
    fk: 'need_id',
    total: 'qty_requested',
    done: 'qty_received',
    path: 'necesidad',
    label: 'necesidad',
  },
  donation: {
    kind: 'donation',
    table: 'donations',
    items: 'donation_items',
    fk: 'donation_id',
    total: 'qty_available',
    done: 'qty_delivered',
    path: 'donacion',
    label: 'donación',
  },
};

/** Recalcula el estado de una necesidad desde sus ítems (solo si está en un estado automático). */
export function needStatusStmt(needId: string, now = nowIso()): Statement {
  return {
    sql: `UPDATE needs SET status = CASE
        WHEN status NOT IN ('abierta', 'parcialmente_cubierta', 'cubierta') THEN status
        WHEN NOT EXISTS (SELECT 1 FROM need_items i WHERE i.need_id = needs.id AND i.qty_committed + i.qty_received < i.qty_requested) THEN 'cubierta'
        WHEN EXISTS (SELECT 1 FROM need_items i WHERE i.need_id = needs.id AND (i.qty_committed > 0 OR i.qty_received > 0)) THEN 'parcialmente_cubierta'
        ELSE 'abierta' END,
      updated_at = ?
      WHERE id = ?`,
    params: [now, needId],
  };
}

/** Recalcula el estado de una donación desde sus ítems. El inventario de un centro sigue disponible siempre. */
export function donationStatusStmt(donationId: string, now = nowIso()): Statement {
  return {
    sql: `UPDATE donations SET status = CASE
        WHEN status NOT IN ('disponible', 'parcialmente_comprometida', 'totalmente_comprometida', 'parcialmente_entregada', 'entregada') THEN status
        WHEN inventory = 1 THEN 'disponible'
        WHEN NOT EXISTS (SELECT 1 FROM donation_items i WHERE i.donation_id = donations.id AND i.qty_delivered < i.qty_available) THEN 'entregada'
        WHEN EXISTS (SELECT 1 FROM donation_items i WHERE i.donation_id = donations.id AND i.qty_delivered > 0) THEN 'parcialmente_entregada'
        WHEN NOT EXISTS (SELECT 1 FROM donation_items i WHERE i.donation_id = donations.id AND i.qty_committed + i.qty_delivered < i.qty_available) THEN 'totalmente_comprometida'
        WHEN EXISTS (SELECT 1 FROM donation_items i WHERE i.donation_id = donations.id AND i.qty_committed > 0) THEN 'parcialmente_comprometida'
        ELSE 'disponible' END,
      updated_at = ?
      WHERE id = ?`,
    params: [now, donationId],
  };
}

export const statusStmt = (kind: PubKind, id: string, now = nowIso()) =>
  kind === 'need' ? needStatusStmt(id, now) : donationStatusStmt(id, now);

export interface Movement {
  /** ingreso, reparto, merma y traspaso son del inventario de un centro. */
  kind: 'publicacion' | 'ajuste' | 'compromiso' | 'liberacion' | 'despacho' | 'recepcion' | 'ingreso' | 'reparto' | 'merma' | 'traspaso';
  qty: number;
  need_id?: string | null;
  need_item_id?: string | null;
  donation_id?: string | null;
  donation_item_id?: string | null;
  commitment_id?: string | null;
  delivery_id?: string | null;
  actor: string;
  actor_user_id?: string | null;
  note?: string;
  /** Entradas al inventario: vecino, donacion, compra u otro. */
  origin?: string;
  ref_donation_id?: string | null;
}

export function movementStmt(m: Movement, now = nowIso()): Statement {
  return {
    sql: `INSERT INTO quantity_movements (id, kind, need_id, need_item_id, donation_id, donation_item_id, commitment_id, delivery_id, qty, actor, actor_user_id, note, origin, ref_donation_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      newId(),
      m.kind,
      m.need_id ?? null,
      m.need_item_id ?? null,
      m.donation_id ?? null,
      m.donation_item_id ?? null,
      m.commitment_id ?? null,
      m.delivery_id ?? null,
      m.qty,
      m.actor.slice(0, 160),
      m.actor_user_id ?? null,
      (m.note ?? '').slice(0, 500),
      m.origin ?? '',
      m.ref_donation_id ?? null,
      now,
    ],
  };
}

// ---------- Avisos dentro de la plataforma ----------
/** Destinatario de los avisos de una publicación: su cuenta, o quien tenga el enlace de gestión. */
export const pubRecipient = (kind: PubKind, p: { id?: unknown; owner_user_id?: unknown }) =>
  p.owner_user_id ? `user:${String(p.owner_user_id)}` : `${kind}:${String(p.id)}`;

export function notifyStmt(recipient: string, kind: string, title: string, body: string, link: string, now = nowIso()): Statement {
  return {
    sql: 'INSERT INTO notifications (id, recipient_key, kind, title, body, link, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
    params: [newId(), recipient, kind, title.slice(0, 160), body.slice(0, 400), link, now],
  };
}

// ---------- Registro de actividad administrativa ----------
export function auditStmt(
  actor: { id: string; name: string } | null,
  action: string,
  entityType = '',
  entityId = '',
  details = '',
  now = nowIso(),
): Statement {
  return {
    sql: 'INSERT INTO audit_log (id, actor_user_id, actor_label, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    params: [newId(), actor?.id ?? null, actor?.name ?? 'Sistema', action, entityType, entityId, details.slice(0, 1000), now],
  };
}

// ---------- Mantenimiento perezoso (sin cron: funciona igual en las tres plataformas) ----------
const MAINTENANCE_MINUTES = 10;

/** Como mucho cada 10 minutos: vence necesidades y donaciones pasadas de fecha y limpia tablas temporales. */
export async function maybeMaintain(db: Db): Promise<void> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - MAINTENANCE_MINUTES * 60_000).toISOString();
  const iso = now.toISOString();
  const claimed = await db.run("UPDATE meta SET value = ? WHERE key = 'maintenance' AND value < ?", [iso, cutoff]);
  if (claimed.changes !== 1) return;
  const old = new Date(now.getTime() - 30 * 86400_000).toISOString();
  await db.batch([
    {
      sql: "UPDATE needs SET status = 'expirada', updated_at = ? WHERE needed_by IS NOT NULL AND needed_by < ? AND status IN ('abierta', 'parcialmente_cubierta')",
      params: [iso, iso],
    },
    {
      sql: "UPDATE donations SET status = 'caducada', updated_at = ? WHERE available_until IS NOT NULL AND available_until < ? AND status IN ('disponible', 'parcialmente_comprometida')",
      params: [iso, iso],
    },
    { sql: 'DELETE FROM rate_limits WHERE reset_at < ?', params: [iso] },
    { sql: 'DELETE FROM state_transitions WHERE created_at < ?', params: [old] },
  ]);
}

export const daysSince = (iso: unknown) => (typeof iso === 'string' ? (Date.now() - Date.parse(iso)) / 86400_000 : 0);

export async function loadItems(db: Db, kind: PubKind, ids: string[]): Promise<Map<string, Row[]>> {
  const k = KINDS[kind];
  const out = new Map<string, Row[]>();
  if (!ids.length) return out;
  const rows = await db.all<Row>(
    `SELECT * FROM ${k.items} WHERE ${k.fk} IN (${ids.map(() => '?').join(', ')}) ORDER BY sort, id`,
    ids,
  );
  for (const r of rows) {
    const key = String(r[k.fk]);
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push(r);
  }
  return out;
}
