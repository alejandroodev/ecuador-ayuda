// Coincidencias entre necesidades y donaciones : producto o categoría compatible,
// cantidad, distancia, urgencia, fechas, modalidad de entrega y verificación.
import type { Db, Row } from './db/types.js';
import { DONATION_OPEN, NEED_OPEN, URGENCY_RANK, type Urgency } from '../shared/constants.js';
import { haversineKm, roundCoord } from '../shared/geo.js';
import { KINDS, type PubKind } from './domain.js';
import { marks } from './http.js';

const n = (v: unknown) => Number(v ?? 0);

/** Lo que falta (necesidad) o lo que queda libre (donación) en un ítem. */
export function openQty(kind: PubKind, i: Row): number {
  return kind === 'need'
    ? n(i.qty_requested) - n(i.qty_committed) - n(i.qty_received)
    : n(i.qty_available) - n(i.qty_committed) - n(i.qty_delivered);
}

function distanceKm(a: Row, b: Row): number | null {
  const la = roundCoord(a.lat as number | null);
  const ga = roundCoord(a.lng as number | null);
  const lb = roundCoord(b.lat as number | null);
  const gb = roundCoord(b.lng as number | null);
  if (la === null || ga === null || lb === null || gb === null) return null;
  return haversineKm(la, ga, lb, gb);
}

export interface MatchLine {
  my_item_id: string;
  my_label: string;
  other_item_id: string;
  other_label: string;
  unit: string;
  other_unit: string;
  same_product: boolean;
  same_unit: boolean;
  qty_suggested: number;
}

export async function findMatches(db: Db, kind: PubKind, pub: Row, items: Row[], limit = 10) {
  const other: PubKind = kind === 'need' ? 'donation' : 'need';
  const ko = KINDS[other];
  const mine = items.filter((i) => openQty(kind, i) > 0);
  if (!mine.length) return [];
  const categories = [...new Set(mine.map((i) => String(i.category)))];
  const open = (other === 'need' ? NEED_OPEN : DONATION_OPEN).map((s) => `'${s}'`).join(', ');
  const extra = other === 'need' ? 'p.urgency, p.needed_by' : 'p.delivery_mode, p.available_until';
  const rows = await db.all<Row>(
    `SELECT i.*, p.id AS pub_id, p.title, p.province_code, p.canton_code, p.locality, p.lat, p.lng,
       p.verification_status, p.org_id, ${other === 'donation' ? 'p.inventory, ' : ''}${extra}
     FROM ${ko.items} i JOIN ${ko.table} p ON p.id = i.${ko.fk}
     WHERE p.hidden = 0 AND p.verification_status <> 'rechazada' AND p.status IN (${open})
       AND i.category IN (${marks(categories.length)})
     ORDER BY p.created_at DESC LIMIT 1500`,
    categories,
  );

  const byPub = new Map<string, Row[]>();
  for (const r of rows) {
    if (openQty(other, r) <= 0) continue;
    const key = String(r.pub_id);
    if (!byPub.has(key)) byPub.set(key, []);
    byPub.get(key)!.push(r);
  }

  const now = new Date().toISOString();
  const results = [];
  for (const [pubId, cand] of byPub) {
    const head = cand[0];
    // No sugerir publicaciones de la misma organización o persona.
    if (pub.org_id && head.org_id === pub.org_id) continue;
    const lines: MatchLine[] = [];
    let score = 0;
    let coverage = 0;
    for (const m of mine) {
      const strong = cand.filter((c) => m.product_id && c.product_id === m.product_id);
      const weak = cand.filter((c) => c.category === m.category && !strong.includes(c));
      const best = [...strong, ...weak].sort((a, b) => Number(b.unit === m.unit) - Number(a.unit === m.unit))[0];
      if (!best) continue;
      const sameProduct = strong.includes(best);
      const sameUnit = best.unit === m.unit;
      const myQty = openQty(kind, m);
      const theirQty = openQty(other, best);
      const qty = sameUnit ? Math.min(myQty, theirQty) : 0;
      lines.push({
        my_item_id: String(m.id),
        my_label: String(m.label),
        other_item_id: String(best.id),
        other_label: String(best.label),
        unit: String(m.unit),
        other_unit: String(best.unit),
        same_product: sameProduct,
        same_unit: sameUnit,
        qty_suggested: qty,
      });
      score += sameProduct ? 30 : 10;
      if (sameUnit) coverage += Math.min(1, theirQty / myQty);
    }
    if (!lines.length) continue;
    score = Math.min(score, 70) + Math.round((coverage / mine.length) * 20);

    const km = distanceKm(pub, head);
    if (km !== null) score += km <= 10 ? 20 : km <= 50 ? 14 : km <= 150 ? 8 : 2;
    else if (head.canton_code === pub.canton_code) score += 16;
    else if (head.province_code === pub.province_code) score += 10;

    const need = kind === 'need' ? pub : head;
    const donation = kind === 'need' ? head : pub;
    score += [0, 4, 10, 15][URGENCY_RANK[need.urgency as Urgency] ?? 0];
    if (!donation.available_until || !need.needed_by || String(donation.available_until) >= String(need.needed_by)) score += 5;
    if (donation.available_until && String(donation.available_until) < now) continue;
    if (donation.delivery_mode === 'entrega') score += 5;
    else if (donation.delivery_mode === 'centro') score += 3;
    if (head.verification_status === 'verificada') score += 10;

    results.push({
      pub: {
        id: pubId,
        kind: other,
        title: head.title,
        province_code: head.province_code,
        canton_code: head.canton_code,
        locality: head.locality,
        verification_status: head.verification_status,
        urgency: head.urgency ?? null,
        delivery_mode: head.delivery_mode ?? null,
        inventory: Number(head.inventory ?? 0) === 1,
        distance_km: km === null ? null : Math.max(1, Math.round(km)),
      },
      score,
      lines,
    });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
