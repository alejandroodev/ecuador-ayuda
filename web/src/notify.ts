// Notificaciones del navegador mientras la página (o la app instalada) está abierta:
// cuando sube el nivel de lluvia o aparece un aviso de ayuda cercano.
import { LEVEL_ORDER, LEVEL_INFO, type RainLevel } from '../../src/shared/alertLevels';
import type { AlertItem } from './api';

const PREF_KEY = 'al.notify';
const LAST_LEVEL_KEY = 'al.notify.level';
const SEEN_KEY = 'al.notify.seen';

export const notifySupported = () => 'Notification' in window;
export const notifyEnabled = () =>
  notifySupported() && Notification.permission === 'granted' && localStorage.getItem(PREF_KEY) === '1';

export async function enableNotifications(): Promise<boolean> {
  if (!notifySupported()) return false;
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') return false;
  localStorage.setItem(PREF_KEY, '1');
  return true;
}

/** Marca avisos como vistos (al activar las notificaciones, para no repetir los que ya están en pantalla). */
export function markSeen(ids: string[]) {
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
  } catch {
    seen = [];
  }
  localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen, ...ids])].slice(-200)));
}

export function disableNotifications() {
  localStorage.setItem(PREF_KEY, '0');
}

async function show(title: string, body: string, tag: string) {
  const opts: NotificationOptions = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return void (await reg.showNotification(title, opts));
  } catch {
    /* sin service worker: se usa la API directa */
  }
  new Notification(title, opts);
}

/** Compara con lo último notificado y avisa solo de lo nuevo. */
export function checkAndNotify(level: RainLevel | null, place: string, nearbyAid: AlertItem[]) {
  if (!notifyEnabled()) return;
  if (level) {
    const last = (localStorage.getItem(LAST_LEVEL_KEY) as RainLevel | null) ?? 'verde';
    if (LEVEL_ORDER[level] > LEVEL_ORDER[last] && level !== 'verde') {
      void show(`Alerta ${LEVEL_INFO[level].label.toLowerCase()} en ${place}`, LEVEL_INFO[level].title, 'nivel');
    }
    localStorage.setItem(LAST_LEVEL_KEY, level);
  }
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
  } catch {
    seen = [];
  }
  const fresh = nearbyAid.filter((a) => !seen.includes(a.id));
  for (const a of fresh.slice(0, 2)) void show(a.title, a.message || 'Nuevo aviso de ayuda cerca de ti.', `aviso-${a.id}`);
  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, ...fresh.map((a) => a.id)].slice(-200)));
}
