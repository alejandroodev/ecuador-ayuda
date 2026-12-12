// Estado compartido de la página: configuración, sesión y ubicación del visitante.
import type { PublicConfig, SessionUser } from './api';

export interface UserLocation {
  lat: number;
  lng: number;
  name: string;
  source: 'gps' | 'busqueda';
  at: number;
}

type EventName = 'location' | 'user' | 'config' | 'level';

const LOC_KEY = 'al.location';

const listeners = new Map<EventName, Set<() => void>>();

export const DEFAULT_CONFIG: PublicConfig = {
  appName: 'Alertas Lluvias',
  regionName: '',
  officialAlertsName: 'INAMHI y la Secretaría de Gestión de Riesgos',
  officialAlertsUrl: 'https://www.inamhi.gob.ec',
  emergencyPhone: '911',
  turnstileSiteKey: '',
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  defaultLat: null,
  defaultLng: null,
  defaultZoom: 12,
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
  /** true cuando ya llegó /api/config (o falló): Turnstile depende de él. */
  configLoaded: false,
  user: null as SessionUser | null,
  location: loadLocation(),
};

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

export function setUser(user: SessionUser | null) {
  state.user = user;
  emit('user');
}

export function setConfig(config: PublicConfig | null) {
  if (config) {
    state.config = { ...DEFAULT_CONFIG, ...Object.fromEntries(Object.entries(config).filter(([, v]) => v !== '' && v !== null)) };
  }
  state.configLoaded = true;
  emit('config');
}

/** Espera a que llegue la configuración del servidor (máximo `ms`). */
export function whenConfigLoaded(ms = 4000): Promise<void> {
  if (state.configLoaded) return Promise.resolve();
  return new Promise((resolve) => {
    const off = subscribe('config', () => {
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
