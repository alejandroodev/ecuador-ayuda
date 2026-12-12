// Qué se publica y qué no (LOPDP). La vista pública NUNCA incluye nombres de personas,
// teléfonos, direcciones exactas ni coordenadas exactas: solo la zona aproximada (~1 km).
import { roundCoord } from '../shared/geo.js';
import { getProvince } from '../shared/territory.js';
import { STALE_DAYS } from '../shared/constants.js';
import type { Row } from './db/types.js';
import { daysSince, type PubKind } from './domain.js';
import { flag } from './http.js';

const num = (v: unknown) => Number(v ?? 0);

export function publicItem(kind: PubKind, r: Row) {
  const base = {
    id: r.id,
    product_id: r.product_id ?? null,
    category: r.category,
    label: r.label,
    unit: r.unit,
    qty_committed: num(r.qty_committed),
  };
  if (kind === 'need') {
    const req = num(r.qty_requested);
    const rec = num(r.qty_received);
    return { ...base, qty_requested: req, qty_received: rec, qty_pending: Math.max(0, req - num(r.qty_committed) - rec) };
  }
  const av = num(r.qty_available);
  const del = num(r.qty_delivered);
  return { ...base, qty_available: av, qty_delivered: del, qty_free: Math.max(0, av - num(r.qty_committed) - del), expires_at: r.expires_at ?? null };
}

/** Estado efectivo: una publicación vencida se muestra vencida aunque el mantenimiento aún no haya corrido. */
function effectiveStatus(kind: PubKind, r: Row): string {
  const s = String(r.status);
  const now = new Date().toISOString();
  if (kind === 'need' && r.needed_by && String(r.needed_by) < now && (s === 'abierta' || s === 'parcialmente_cubierta')) return 'expirada';
  if (kind === 'donation' && r.available_until && String(r.available_until) < now && (s === 'disponible' || s === 'parcialmente_comprometida'))
    return 'caducada';
  return s;
}

/** Quién publica, sin datos personales: la organización, la comunidad o "una persona". */
function publisher(r: Row) {
  if (r.org_id && r.org_name) return { kind: 'organization', name: r.org_name, id: r.org_id, verified: r.org_verification === 'verificada' };
  if (r.owner_community) return { kind: 'community', name: r.owner_community, id: null, verified: r.owner_verification === 'verificada' };
  return { kind: 'person', name: null, id: null, verified: r.owner_verification === 'verificada' };
}

/**
 * Inventario de un centro, visto por el público: qué tiene (lo que está libre), sin cantidades. Publicar
 * cuánto guarda un centro en una emergencia puede atraer robos. Las cantidades las ven quienes
 * gestionan una necesidad abierta (para pedirle), la organización del centro y coordinación.
 */
function hideStock(items: ReturnType<typeof publicItem>[]) {
  return items
    .filter((i) => num((i as { qty_free?: number }).qty_free) > 0)
    .map((i) => ({ ...i, qty_committed: null, qty_available: null, qty_delivered: null, qty_free: null, qty_hidden: true }));
}

export function publicPub(kind: PubKind, r: Row, items: Row[] = [], photos: string[] = [], opts: { showStock?: boolean } = {}) {
  const inventory = kind === 'donation' && flag(r.inventory);
  const pubItems = items.map((i) => publicItem(kind, i));
  const common = {
    id: r.id,
    kind,
    title: r.title,
    description: r.description,
    province_code: r.province_code,
    canton_code: r.canton_code,
    locality: r.locality,
    lat: roundCoord(r.lat as number | null),
    lng: roundCoord(r.lng as number | null),
    status: effectiveStatus(kind, r),
    verification_status: r.verification_status,
    publisher: publisher(r),
    stale: !inventory && daysSince(r.confirmed_at) > STALE_DAYS,
    confirmed_at: r.confirmed_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
    items: inventory && !opts.showStock ? hideStock(pubItems) : pubItems,
    photos,
  };
  if (kind === 'need') {
    return {
      ...common,
      beneficiary_type: r.beneficiary_type,
      people_count: r.people_count ?? null,
      urgency: r.urgency,
      needed_by: r.needed_by ?? null,
    };
  }
  return {
    ...common,
    delivery_mode: r.delivery_mode,
    inventory,
    point_id: r.point_id ?? null,
    point_name: r.point_name ?? null,
    available_from: r.available_from ?? null,
    available_until: r.available_until ?? null,
  };
}

/** Vista para quien gestiona la publicación: incluye contacto, dirección y ubicación exacta. */
export function privatePub(kind: PubKind, r: Row, items: Row[] = [], photos: string[] = []) {
  return {
    ...publicPub(kind, r, items, photos, { showStock: true }),
    lat: (r.lat as number | null) ?? null,
    lng: (r.lng as number | null) ?? null,
    address: r.address,
    contact_name: r.contact_name,
    contact_phone: r.contact_phone,
    share_contact: flag(r.share_contact),
    hidden: flag(r.hidden),
    org_id: r.org_id ?? null,
    owned_by_account: Boolean(r.owner_user_id),
  };
}

/** Consulta base con los datos públicos de quien publica (organización o comunidad). */
export const pubSelect = (table: 'needs' | 'donations') =>
  `SELECT p.*, o.name AS org_name, o.verification_status AS org_verification,
     u.community_name AS owner_community, u.verification_status AS owner_verification
     ${table === 'donations' ? ', cp.name AS point_name' : ''}
   FROM ${table} p
   LEFT JOIN organizations o ON o.id = p.org_id
   LEFT JOIN users u ON u.id = p.owner_user_id
   ${table === 'donations' ? 'LEFT JOIN collection_points cp ON cp.id = p.point_id' : ''}`;

/** Condición SQL de "visible al público". */
export const PUBLIC_WHERE = "p.hidden = 0 AND p.status <> 'borrador' AND p.verification_status <> 'rechazada'";

export function publicPoint(r: Row) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    address: r.address,
    province_code: r.province_code,
    canton_code: r.canton_code,
    lat: r.lat,
    lng: r.lng,
    schedule: r.schedule,
    responsible: r.responsible,
    contact: r.contact,
    accepts: String(r.accepts ?? '')
      .split(',')
      .filter(Boolean),
    needs: r.needs,
    status: r.status,
    org_id: r.org_id ?? null,
    org_name: r.org_name ?? null,
    inventory_donation_id: r.inventory_donation_id ?? null,
    updated_at: r.updated_at,
  };
}

export function publicOrg(r: Row) {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    province_code: r.province_code,
    canton_code: r.canton_code,
    description: r.description,
    phone: r.phone,
    email: r.email,
    website: r.website,
    verification_status: r.verification_status,
    created_at: r.created_at,
  };
}

// Ubicación aproximada (~1 km). Si una publicación no tiene coordenadas se dibuja cerca de la
// capital de su provincia, con un desplazamiento fijo, y se marca como aproximada.
function jitter(id: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  return [(a - 0.5) * 0.12, (b - 0.5) * 0.12];
}

export function placeOf(r: Row): { lat: number; lng: number; approx: boolean } | null {
  const lat = roundCoord(r.lat as number | null);
  const lng = roundCoord(r.lng as number | null);
  if (lat !== null && lng !== null) return { lat, lng, approx: false };
  const p = getProvince(String(r.province_code ?? ''));
  if (!p) return null;
  const [dy, dx] = jitter(String(r.id));
  return { lat: Math.round((p.lat + dy) * 1000) / 1000, lng: Math.round((p.lng + dx) * 1000) / 1000, approx: true };
}
