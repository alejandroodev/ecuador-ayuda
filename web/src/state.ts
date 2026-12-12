// Estado compartido de la página: configuración, sesión (con organizaciones) y ubicación del visitante.
import type { Me, MyOrg, PublicConfig, SessionUser } from './api';

export interface UserLocation {
  lat: number;
  lng: number;
  name: string;
  source: 'gps' | 'busqueda';
  at: number;
}

type EventName = 'location' | 'user' | 'config' | 'unread';

const LOC_KEY = 'ea.location';

const listeners = new Map<EventName, Set<() => void>>();

export const DEFAULT_CONFIG: PublicConfig = {
  appName: 'Ecuador Ayuda',
  emergencyPhone: '911',
  turnstileSiteKey: '',
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  defaultLat: null,
  defaultLng: null,
  defaultZoom: 7,
  photos: false,
};

function loadLocation(): UserLocation | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOC_KEY) ?? 'null');
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng)) return v;
  } catch {
    /* sin datos guardados */
  }
  return null;
}

export const state = {
  config: DEFAULT_CONFIG,
  /** true cuando ya llegó /api/config (o falló): Turnstile y las fotos dependen de él. */
  configLoaded: false,
  user: null as SessionUser | null,
  orgs: [] as MyOrg[],
  volunteer: false,
  /** true cuando ya se consultó la sesión. */
  sessionLoaded: false,
  unread: 0,
  location: loadLocation(),
};

export const isStaff = () => state.user?.role === 'verificador' || state.user?.role === 'admin';
export const isAdmin = () => state.user?.role === 'admin';

export function subscribe(ev: EventName, fn: () => void): () => void {
  if (!listeners.has(ev)) listeners.set(ev, new Set());
  listeners.get(ev)!.add(fn);
  return () => listeners.get(ev)?.delete(fn);
}

export function emit(ev: EventName) {
  listeners.get(ev)?.forEach((fn) => fn());
}

export function setLocation(loc: UserLocation) {
  state.location = loc;
  localStorage.setItem(LOC_KEY, JSON.stringify(loc));
  emit('location');
}

export function setSession(me: Me | null) {
  state.user = me?.user ?? null;
  state.orgs = me?.orgs ?? [];
  state.volunteer = Boolean(me?.volunteer);
  state.sessionLoaded = true;
  emit('user');
}

export function setUnread(n: number) {
  if (n === state.unread) return;
  state.unread = n;
  emit('unread');
}

export function setConfig(config: PublicConfig | null) {
  if (config) {
    state.config = { ...DEFAULT_CONFIG, ...Object.fromEntries(Object.entries(config).filter(([, v]) => v !== '' && v !== null)) };
  }
  state.configLoaded = true;
  emit('config');
}

function waitFor(ev: EventName, ready: () => boolean, ms: number): Promise<void> {
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const off = subscribe(ev, () => {
      off();
      clearTimeout(t);
      resolve();
    });
    const t = setTimeout(() => {
      off();
      resolve();
    }, ms);
  });
}

/** Espera a que llegue la configuración del servidor (máximo `ms`). */
export const whenConfigLoaded = (ms = 4000) => waitFor('config', () => state.configLoaded, ms);
/** Espera a saber si hay sesión (máximo `ms`). */
export const whenSessionLoaded = (ms = 4000) => waitFor('user', () => state.sessionLoaded, ms);
