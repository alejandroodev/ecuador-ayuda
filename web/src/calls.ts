// Llamados (mingas, manos, repartos): textos, íconos, la fila de lista y el "Voy" de este teléfono.
import { CALL_KIND_LABELS, type CallKind } from '../../src/shared/constants';
import { cantonName } from '../../src/shared/territory';
import { html, type Html } from './dom';
import { icon } from './icons';
import type { Call } from './api';

export const CALL_ICON: Record<string, string> = { limpieza: 'broom', manos: 'users', reparto: 'box', otro: 'bell' };
export const callIcon = (kind: string) => icon(CALL_ICON[kind] ?? 'bell');
export const callKindLabel = (kind: string) => CALL_KIND_LABELS[kind as CallKind] ?? 'Llamado';

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const time = (d: Date) => d.toLocaleTimeString('es-EC', { hour: 'numeric', minute: '2-digit' });

/** «Hoy», «Mañana» o «sáb. 14 dic.». */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  if (dayKey(d) === dayKey(now)) return 'Hoy';
  if (dayKey(d) === dayKey(tomorrow)) return 'Mañana';
  return d.toLocaleDateString('es-EC', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** «Hoy, 8:00 a. m. a 12:00 p. m.» o «Ahora, hasta las 12:00 p. m.». */
export function whenText(c: Pick<Call, 'starts_at' | 'ends_at'>): string {
  const s = new Date(c.starts_at);
  const e = c.ends_at ? new Date(c.ends_at) : null;
  const now = Date.now();
  if (s.getTime() <= now && (!e || e.getTime() > now)) return e ? `Ahora, hasta las ${time(e)}` : `Empezó a las ${time(s)}`;
  return `${dayLabel(c.starts_at)}, ${time(s)}${e ? ` a ${dayKey(e) === dayKey(s) ? time(e) : `${dayLabel(c.ends_at!)} ${time(e)}`}` : ''}`;
}

/** Fecha completa, para lo que se comparte (un «mañana» enviado hoy se lee mal otro día). */
export function fullWhenText(c: Pick<Call, 'starts_at' | 'ends_at'>): string {
  const s = new Date(c.starts_at);
  const e = c.ends_at ? new Date(c.ends_at) : null;
  const day = s.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${time(s)}${e ? ` a ${dayKey(e) === dayKey(s) ? time(e) : e.toLocaleDateString('es-EC', { day: 'numeric', month: 'long' }) + ' ' + time(e)}` : ''}`;
}

/** «Van 12 de 20» o «Van 3». */
export function goingText(c: Pick<Call, 'going' | 'people_needed'>): string {
  if (c.people_needed) return `Van ${c.going} de ${c.people_needed} personas`;
  return c.going === 1 ? 'Va 1 persona' : `Van ${c.going} personas`;
}

export function callStatusTag(c: Pick<Call, 'status'>): Html | '' {
  if (c.status === 'cancelado') return html`<span class="tag bad">Cancelado</span>`;
  if (c.status === 'completo') return html`<span class="tag ok">Ya hay suficiente gente</span>`;
  return '';
}

/** Una fila de llamado (lista, inicio, zona, mapa). */
export function callRow(c: Call): Html {
  return html`<li><a class="row-link compact" href="#/llamado/${c.id}"><span class="ico ico-call">${callIcon(c.kind)}</span>
    <span class="row-main"><span class="row-title">${c.title}</span>
      <span class="row-sub">${whenText(c)} · ${c.locality || cantonName(c.canton_code)}</span>
      <span class="row-tags"><span class="tag call">${callKindLabel(c.kind)}</span>${callStatusTag(c)}${
        c.kind !== 'reparto' && c.status !== 'cancelado' && (c.going || c.people_needed) ? html`<span class="tag num">${goingText(c)}</span>` : ''
      }</span></span>${icon('chevron', 'chev')}</a></li>`;
}

// ---------- "Voy" en este teléfono ----------
const DEVICE = 'ea.device';
const GOING = 'ea.going';

/** Clave al azar de este teléfono: cuenta un "Voy" por teléfono sin pedir datos. */
export function deviceKey(): string {
  let k = localStorage.getItem(DEVICE);
  if (!k || k.length < 16) {
    k = crypto.randomUUID();
    localStorage.setItem(DEVICE, k);
  }
  return k;
}

function goingMap(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(GOING) ?? '{}');
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Cuántos van desde este teléfono (0 si no marcó "Voy"). */
export const myGoing = (id: string) => Number(goingMap()[id] ?? 0);

export function setMyGoing(id: string, people: number) {
  const m = goingMap();
  if (people > 0) m[id] = people;
  else delete m[id];
  // Solo se guardan los 60 más recientes.
  const keys = Object.keys(m);
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete m[k];
  localStorage.setItem(GOING, JSON.stringify(m));
}
