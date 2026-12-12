// Cliente de la API (/api). Los errores llegan como { error: "mensaje en español" }.
import { tokenHeader } from './links';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// Las listas públicas van sin enlaces de gestión: así el service worker puede guardarlas para usarlas sin señal.
const PUBLIC_GET = /^\/(?:(?:needs|donations)(?:\?|$)|map|stats|zones|catalog|points|organizations|config|track)/;

export interface RequestOpts {
  /** Clave de envío: si se reintenta con la misma, el servidor no repite la acción (ver sendKey). */
  key?: string;
  /** Tiempo máximo de espera; con mala señal es mejor avisar que dejar la pantalla cargando. */
  timeoutMs?: number;
}

const TIMEOUT_READ = 25_000;
const TIMEOUT_SEND = 30_000;
const TIMEOUT_UPLOAD = 90_000;

async function request<T>(method: string, path: string, body?: unknown, raw?: Blob | FormData, opts: RequestOpts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  // Un formulario lleva su propio content-type (con el separador); un Blob, el suyo.
  if (raw instanceof Blob) headers['content-type'] = raw.type || 'application/octet-stream';
  else if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' || !PUBLIC_GET.test(path)) {
    const t = tokenHeader();
    if (t) headers['x-manage-token'] = t;
  }
  if (opts.key) headers['idempotency-key'] = opts.key;
  const timeout = opts.timeoutMs ?? (raw ? TIMEOUT_UPLOAD : method === 'GET' ? TIMEOUT_READ : TIMEOUT_SEND);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  // Con clave de envío se puede reintentar sin miedo: se dice para que la persona no dude.
  const retry = opts.key ? ' Vuelve a tocar el botón: no se enviará dos veces.' : ' Inténtalo de nuevo.';
  let res: Response;
  let text: string;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: ctrl.signal,
    });
    text = await res.text();
  } catch {
    const slow = ctrl.signal.aborted;
    throw new ApiError(
      slow
        ? `La señal está muy lenta y no llegó respuesta.${retry}`
        : navigator.onLine === false
          ? `No hay señal.${retry}`
          : `No se pudo conectar.${retry}`,
      0,
    );
  } finally {
    clearTimeout(timer);
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? 'No se pudo completar la acción. Inténtalo de nuevo.';
    throw new ApiError(msg, res.status);
  }
  // Con señal lenta, el service worker responde con la copia guardada (y la hora en que se guardó).
  const savedAt = res.headers.get('x-ea-saved-at');
  if (method === 'GET' && savedAt) window.dispatchEvent(new CustomEvent('ea:stale', { detail: { path, savedAt } }));
  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: RequestOpts) => request<T>('GET', path, undefined, undefined, opts),
  post: <T>(path: string, body: unknown = {}, opts?: RequestOpts) => request<T>('POST', path, body, undefined, opts),
  patch: <T>(path: string, body: unknown, opts?: RequestOpts) => request<T>('PATCH', path, body, undefined, opts),
  put: <T>(path: string, body: unknown, opts?: RequestOpts) => request<T>('PUT', path, body, undefined, opts),
  del: <T>(path: string, opts?: RequestOpts) => request<T>('DELETE', path, undefined, undefined, opts),
  upload: <T>(path: string, body: Blob | FormData, opts?: RequestOpts) => request<T>('POST', path, undefined, body, opts),
};

/** Clave aleatoria para un envío (24 bytes en base64url). */
export function newSendKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Clave de envío de un formulario: la misma en todos los reintentos de ese formulario (así un
 * reintento tras perder la respuesta no repite la acción). `part` distingue varias acciones del
 * mismo formulario, como aceptar cada línea de un ofrecimiento.
 */
export function sendKey(el: HTMLElement, part = ''): string {
  el.dataset.sendKey ||= newSendKey();
  return part ? `${el.dataset.sendKey}-${part}`.slice(0, 128) : el.dataset.sendKey;
}

/** Foto privada (evidencia de entrega): se pide con los enlaces de gestión y se muestra como blob. */
export async function privateImageUrl(id: string, thumb = false): Promise<string> {
  const headers: Record<string, string> = {};
  const t = tokenHeader();
  if (t) headers['x-manage-token'] = t;
  const res = await fetch(`/api/files/${id}${thumb ? '?min=1' : ''}`, { credentials: 'same-origin', headers });
  if (!res.ok) throw new ApiError('No se pudo cargar la foto.', res.status);
  return URL.createObjectURL(await res.blob());
}

// ---------- Tipos de la API ----------
export interface PublicConfig {
  appName: string;
  emergencyPhone: string;
  turnstileSiteKey: string;
  tileUrl: string;
  tileAttribution: string;
  defaultLat: number | null;
  defaultLng: number | null;
  defaultZoom: number;
  photos: boolean;
}

export type Role = 'ciudadano' | 'verificador' | 'admin';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone?: string;
  community_name?: string;
  verification_status?: string;
  created_at?: string;
}

export interface MyOrg {
  id: string;
  name: string;
  verification_status: string;
  role: 'admin' | 'miembro';
}

export interface Me {
  user: SessionUser | null;
  orgs?: MyOrg[];
  volunteer?: boolean;
}

export interface Publisher {
  kind: 'organization' | 'community' | 'person';
  name: string | null;
  id: string | null;
  verified: boolean;
}

export interface PubItem {
  id: string;
  product_id: string | null;
  category: string;
  label: string;
  unit: string;
  qty_committed: number;
  /** Inventario de un centro visto por el público: se sabe qué hay, no cuánto. */
  qty_hidden?: boolean;
  // necesidad
  qty_requested?: number;
  qty_received?: number;
  qty_pending?: number;
  // donación
  qty_available?: number;
  qty_delivered?: number;
  qty_free?: number;
  expires_at?: string | null;
}

export interface Pub {
  id: string;
  kind: 'need' | 'donation';
  title: string;
  description: string;
  province_code: string;
  canton_code: string;
  locality: string;
  lat: number | null;
  lng: number | null;
  status: string;
  verification_status: string;
  publisher: Publisher;
  stale: boolean;
  confirmed_at: string;
  created_at: string;
  updated_at: string;
  items: PubItem[];
  photos: string[];
  distance_km?: number | null;
  // necesidad
  beneficiary_type?: string;
  people_count?: number | null;
  urgency?: string;
  needed_by?: string | null;
  // donación
  delivery_mode?: string;
  /** Es el inventario de un centro de acopio. */
  inventory?: boolean;
  point_id?: string | null;
  point_name?: string | null;
  available_from?: string | null;
  available_until?: string | null;
}

export interface Viewer {
  owner: boolean;
  staff: boolean;
  can_coordinate: boolean;
}

export interface PubDetail extends Pub {
  activity: { proposed: number; accepted: number; deliveries: number; received: number };
  viewer: Viewer;
}

export interface PrivatePub extends Pub {
  address: string;
  contact_name: string;
  contact_phone: string;
  share_contact: boolean;
  hidden: boolean;
  org_id: string | null;
  owned_by_account: boolean;
}

export interface Commitment {
  id: string;
  need_id: string;
  need_item_id: string;
  donation_id: string;
  donation_item_id: string;
  qty: number;
  qty_delivered: number;
  status: string;
  proposed_by: 'donante' | 'beneficiario' | 'coordinacion';
  message: string;
  reason: string;
  created_at: string;
  need_item_label: string;
  donation_item_label: string;
  unit: string;
  other_title: string;
  other_province: string;
  other_canton: string;
  other_verification: string;
  other_status: string;
  /** Fotos públicas de la otra publicación (solo si es visible). */
  other_photos?: string[];
}

export interface DeliveryRow {
  id: string;
  code: string;
  status: string;
  planned_at: string | null;
  received_at: string | null;
  transport_mode: string;
  needs_volunteer: number | boolean;
  need_id?: string;
  donation_id?: string;
  other_title?: string;
  need_title?: string;
  donation_title?: string;
  created_at: string;
  updated_at: string;
}

export interface Movement {
  kind: string;
  qty: number;
  actor: string;
  note: string;
  created_at: string;
  delivery_id: string | null;
  item_label: string;
  unit: string;
}

export interface Manage {
  pub: PrivatePub;
  commitments: Commitment[];
  deliveries: DeliveryRow[];
  verifications: { status: string; reason: string; created_at: string }[];
  movements: Movement[];
  conversations: { id: string; need_id: string | null; donation_id: string | null; user_id: string | null; last_message_at: string; other_title: string | null }[];
  viewer: Viewer;
}

/** Una línea de coincidencia, vista desde la publicación propia ("my") hacia la otra. */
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

export interface Match {
  pub: {
    id: string;
    kind: 'need' | 'donation';
    title: string;
    province_code: string;
    canton_code: string;
    locality: string;
    verification_status: string;
    urgency: string | null;
    delivery_mode: string | null;
    distance_km: number | null;
  };
  score: number;
  lines: MatchLine[];
}

export interface DeliveryLine {
  id: string;
  commitment_id: string;
  label: string;
  unit: string;
  category: string;
  qty_planned: number;
  qty_dispatched: number;
  qty_received: number;
}

export interface Contact {
  name: string;
  phone: string;
  address: string;
  lat: number | null;
  lng: number | null;
}

export interface DeliveryDetail {
  id: string;
  code: string;
  status: string;
  transport_mode: string;
  needs_volunteer: boolean;
  transporter_user_id: string | null;
  transporter_name: string;
  transporter_phone: string;
  pickup_place: string;
  dropoff_place: string;
  pickup_point: { id: string; name: string; address: string; lat: number; lng: number } | null;
  dropoff_point: { id: string; name: string; address: string; lat: number; lng: number } | null;
  planned_at: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  need: { id: string; title: string; province_code: string; canton_code: string; locality: string; contact: Contact | null };
  donation: { id: string; title: string; province_code: string; canton_code: string; locality: string; contact: Contact | null };
  lines: DeliveryLine[];
  events: { status: string; note: string; actor: string; created_at: string }[];
  photos: string[];
  viewer: { need_side: boolean; donation_side: boolean; transporter: boolean; staff: boolean; can_update: boolean; can_receive: boolean };
}

export interface Tracking {
  code: string;
  status: string;
  planned_at: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  created_at: string;
  updated_at: string;
  transport_mode: string;
  from: string;
  to: string;
  lines: { label: string; unit: string; qty_planned: number; qty_received: number }[];
  events: { status: string; created_at: string }[];
}

export interface DeliveryListRow {
  id: string;
  code: string;
  status: string;
  planned_at: string | null;
  received_at: string | null;
  transport_mode: string;
  needs_volunteer: number | boolean;
  transporter_user_id: string | null;
  created_at: string;
  updated_at: string;
  need_title: string;
  need_province: string;
  need_canton: string;
  donation_title: string;
  donation_province: string;
  donation_canton: string;
}

export interface VolunteerTask {
  id: string;
  code: string;
  status: string;
  planned_at: string | null;
  from: string;
  to: string;
  need_province: string;
  lines: { label: string; unit: string; qty: number }[];
}

export interface VolunteerProfile {
  user_id: string;
  province_code: string;
  canton_code: string;
  availability: string;
  skills: string;
  has_vehicle: boolean;
  vehicle_type: string;
  capacity_kg: number | null;
  active: boolean;
}

export interface Product {
  id: string;
  category: string;
  name: string;
  default_unit: string;
}

export interface Catalog {
  categories: { id: string; label: string }[];
  units: { id: string; label: string }[];
  products: Product[];
}

export interface Stats {
  province: string | null;
  needs: { open: number; critical: number; covered: number; total: number };
  donations: { available: number; total: number };
  deliveries: { completed: number; active: number; distributed_at_points?: number };
  organizations: { verified: number };
  points: number;
  volunteers: number;
  by_unit: { unit: string; pending: number; offered: number; committed: number; received: number; distributed?: number }[];
  by_province: { province_code: string; open: number; critical: number; covered: number; total: number; donations: number; deliveries: number }[];
  by_category: { category: string; needs_open: number; donations_available: number; deliveries_received: number }[];
  updated_at: string;
}

export interface Point {
  id: string;
  name: string;
  type: string;
  address: string;
  province_code: string;
  canton_code: string;
  lat: number;
  lng: number;
  schedule: string;
  responsible: string;
  contact: string;
  accepts: string[];
  needs: string;
  status: string;
  org_id: string | null;
  org_name: string | null;
  /** El inventario del centro (una donación permanente), si lo activó. */
  inventory_donation_id: string | null;
  updated_at: string;
}

/** Un producto del inventario de un centro: lo libre para dar y lo apartado para entregas. */
export interface StockItem {
  id: string;
  product_id: string | null;
  category: string;
  label: string;
  unit: string;
  free: number;
  reserved: number;
  expires_at: string | null;
}

export interface InventoryView {
  point: Point;
  inventory: { id: string; items: StockItem[] } | null;
  can_admin: boolean;
  left_here: { id: string; title: string; created_at: string; items: { label: string; unit: string; free: number }[] }[];
  requests?: number;
  to_dispatch?: number;
  today?: { in: number; out: number };
  history?: { kind: string; qty: number; origin: string; note: string; actor: string; created_at: string; delivery_id: string | null; label: string | null; unit: string | null }[];
}

/** Inventarios que la persona lleva (para "Dar desde el inventario"). */
export interface MyInventory {
  donation_id: string;
  point_id: string;
  point_name: string;
  items: StockItem[];
}

export interface Org {
  id: string;
  name: string;
  kind: string;
  province_code: string;
  canton_code: string;
  description: string;
  phone: string;
  email: string;
  website: string;
  verification_status: string;
  created_at: string;
  open_needs?: number;
  open_donations?: number;
}

export interface OrgDetail extends Org {
  ruc?: string;
  stats: {
    needs: number;
    needs_covered: number;
    donations: number;
    deliveries_completed: number;
    units_received: number;
    units_delivered: number;
    by_category: { category: string; unit: string; qty: number }[];
  };
  points: Point[];
  viewer: { role: 'admin' | 'miembro' | null; staff: boolean };
}

export interface MapNeed {
  id: string;
  title: string;
  lat: number;
  lng: number;
  approx: boolean;
  province_code: string;
  canton_code: string;
  locality: string;
  urgency: string;
  status: string;
  verified: boolean;
  category: string | null;
  items: number;
}

export interface MapDonation {
  id: string;
  title: string;
  lat: number;
  lng: number;
  approx: boolean;
  province_code: string;
  canton_code: string;
  locality: string;
  status: string;
  verified: boolean;
  delivery_mode: string;
  category: string | null;
  items: number;
}

export interface MapData {
  needs: MapNeed[];
  donations: MapDonation[];
  points: Point[];
  deliveries: { need_id: string; status: string; lat: number; lng: number; approx: boolean }[];
  given?: Given[];
  calls?: Call[];
}

/** Un llamado: minga de limpieza, se necesitan manos, reparto u otro. */
export interface Call {
  id: string;
  kind: string;
  title: string;
  description: string;
  province_code: string;
  canton_code: string;
  locality: string;
  meeting_point: string;
  lat: number;
  lng: number;
  starts_at: string;
  ends_at: string | null;
  people_needed: number | null;
  going: number;
  bring: string[];
  categories: string[];
  for_whom: string;
  by_label: string;
  contact_phone: string;
  status: 'abierto' | 'completo' | 'cancelado';
  status_note: string;
}

export interface CallDetail extends Call {
  ended: boolean;
  hidden: boolean;
  created_at: string;
  can_manage: boolean;
}

/** Dónde ya se entregó ayuda: una marca hecha a mano o una entrega confirmada por quien la recibió. */
export interface Given {
  id: string;
  source: 'marca' | 'entrega';
  lat: number;
  lng: number;
  approx: boolean;
  province_code: string;
  canton_code: string;
  locality: string;
  categories: string[];
  people_count: number | null;
  people_unit: string;
  delivered_on: string;
  by_label: string;
  need_id: string | null;
}

export interface AidMark {
  id: string;
  lat: number;
  lng: number;
  approx: boolean;
  province_code: string;
  canton_code: string;
  locality: string;
  categories: string[];
  people_count: number | null;
  people_unit: string;
  delivered_on: string;
  note: string;
  by_label: string;
  hidden: boolean;
  photos: string[];
  created_at: string;
  can_manage: boolean;
}

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string;
  read_at: string | null;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  need_id: string | null;
  donation_id: string | null;
  user_id: string | null;
  need_title: string | null;
  donation_title: string | null;
  last_body: string | null;
  last_message_at: string;
  unread: number;
}

export interface Thread {
  id: string;
  need: { id: string; title: string } | null;
  donation: { id: string; title: string } | null;
  inquiry: boolean;
  my_sides: string[];
  messages: { id: string; sender_side: string; sender_label: string; body: string; created_at: string; mine: boolean }[];
}

export interface MyPub extends PrivatePub {
  via: 'cuenta' | 'organizacion' | 'enlace';
  proposals_waiting: number;
}
