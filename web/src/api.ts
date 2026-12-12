// Cliente de la API (/api). Los errores llegan como { error: "mensaje en español" }.

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Sin señal. Revisa tu conexión e inténtalo de nuevo.', 0);
  }
  const text = await res.text();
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
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

// ---------- Tipos de la API ----------
export interface PublicConfig {
  appName: string;
  regionName: string;
  officialAlertsName: string;
  officialAlertsUrl: string;
  emergencyPhone: string;
  turnstileSiteKey: string;
  tileUrl: string;
  tileAttribution: string;
  defaultLat: number | null;
  defaultLng: number | null;
  defaultZoom: number;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'coordinador';
}

export interface HelpRequest {
  id: string;
  category: string;
  title: string;
  description: string;
  quantity: string;
  people_count: number | null;
  urgency: string;
  zone: string;
  lat: number | null;
  lng: number | null;
  status: string;
  verified: boolean;
  created_at: string;
  updated_at: string;
  contact_name?: string;
  contact_phone?: string;
  hidden?: boolean;
}

export interface Offer {
  id: string;
  category: string;
  title: string;
  description: string;
  quantity: string;
  zone: string;
  lat: number | null;
  lng: number | null;
  available_until: string | null;
  request_id: string | null;
  status: string;
  verified: boolean;
  created_at: string;
  updated_at: string;
  donor_name?: string;
  donor_phone?: string;
  hidden?: boolean;
}

export interface Point {
  id: string;
  name: string;
  type: string;
  address: string;
  zone: string;
  lat: number;
  lng: number;
  schedule: string;
  contact: string;
  needs: string;
  active: boolean;
}

export interface AlertItem {
  id: string;
  kind: 'lluvia' | 'ayuda';
  level: string;
  title: string;
  message: string;
  zone: string;
  lat: number | null;
  lng: number | null;
  radius_km: number | null;
  starts_at: string | null;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

export interface DeliveryEvent {
  status: string;
  note: string;
  created_at: string;
}

export interface Delivery {
  id: string;
  code: string;
  request_id: string | null;
  offer_id: string | null;
  point_id: string | null;
  description: string;
  responsible: string;
  notes: string;
  status: string;
  created_at: string;
  updated_at: string;
  request_title?: string | null;
  request_zone?: string | null;
  request_contact_name?: string | null;
  request_contact_phone?: string | null;
  offer_title?: string | null;
  offer_donor_name?: string | null;
  offer_donor_phone?: string | null;
  point_name?: string | null;
  events?: DeliveryEvent[];
}

export interface Tracking {
  code: string;
  status: string;
  description: string;
  responsible: string;
  created_at: string;
  updated_at: string;
  request_category: string | null;
  request_zone: string | null;
  request_title: string | null;
  offer_title: string | null;
  point_name: string | null;
  point_address: string | null;
  events: DeliveryEvent[];
}

export interface Stats {
  openRequests: number;
  inProgress: number;
  attended: number;
  offers: number;
  delivered: number;
  points: number;
  alerts: number;
}

export interface UserItem {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'coordinador';
  active: boolean;
  created_at: string;
}
