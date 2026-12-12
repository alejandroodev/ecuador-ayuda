// Qué se publica y qué no. La API pública NUNCA devuelve teléfonos, nombres de contacto
// ni coordenadas exactas de pedidos u ofertas.
import { roundCoord } from '../shared/geo.js';
import type { Row } from './db/types.js';

const flag = (v: unknown) => Number(v) === 1;

export function publicRequest(r: Row) {
  return {
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    quantity: r.quantity,
    people_count: r.people_count ?? null,
    urgency: r.urgency,
    zone: r.zone,
    lat: roundCoord(r.lat as number | null),
    lng: roundCoord(r.lng as number | null),
    status: r.status,
    verified: flag(r.verified),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function staffRequest(r: Row) {
  return {
    ...publicRequest(r),
    lat: (r.lat as number | null) ?? null,
    lng: (r.lng as number | null) ?? null,
    contact_name: r.contact_name,
    contact_phone: r.contact_phone,
    hidden: flag(r.hidden),
  };
}

export function publicOffer(r: Row) {
  return {
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    quantity: r.quantity,
    zone: r.zone,
    lat: roundCoord(r.lat as number | null),
    lng: roundCoord(r.lng as number | null),
    available_until: r.available_until ?? null,
    request_id: r.request_id ?? null,
    status: r.status,
    verified: flag(r.verified),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function staffOffer(r: Row) {
  return {
    ...publicOffer(r),
    lat: (r.lat as number | null) ?? null,
    lng: (r.lng as number | null) ?? null,
    donor_name: r.donor_name,
    donor_phone: r.donor_phone,
    hidden: flag(r.hidden),
  };
}

export function toPoint(r: Row) {
  return { ...r, active: flag(r.active) };
}

export function toAlert(r: Row) {
  const { created_by: _createdBy, ...rest } = r;
  return { ...rest, active: flag(r.active) };
}
