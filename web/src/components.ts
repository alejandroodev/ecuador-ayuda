// Piezas de interfaz reutilizadas por varias pantallas.
import {
  CATEGORY_LABELS,
  DELIVERY_STATUS_LABELS,
  OFFER_STATUS_LABELS,
  POINT_TYPE_LABELS,
  REQUEST_STATUS_LABELS,
  URGENCY_LABELS,
  type Category,
  type DeliveryStatus,
  type OfferStatus,
  type PointType,
  type RequestStatus,
  type Urgency,
} from '../../src/shared/constants';
import { LEVEL_INFO, isRainLevel } from '../../src/shared/alertLevels';
import { formatDistance, haversineKm } from '../../src/shared/geo';
import { html, timeAgo, fmtDateTime, type Html } from './dom';
import { icon, CATEGORY_ICON, POINT_ICON } from './icons';
import { api, type AlertItem, type Point, type Stats } from './api';
import { state } from './state';

export const catLabel = (c: string) => CATEGORY_LABELS[c as Category] ?? c;
export const catIcon = (c: string) => icon(CATEGORY_ICON[c] ?? 'box');
export const pointLabel = (t: string) => POINT_TYPE_LABELS[t as PointType] ?? t;

export function levelChip(level: string): Html {
  if (isRainLevel(level)) return html`<span class="chip lv-${level}">Alerta ${LEVEL_INFO[level].label.toLowerCase()}</span>`;
  return html`<span class="chip lv-info">Aviso</span>`;
}

export function urgencyTag(u: string): Html {
  return html`<span class="tag urg-${u}">Urgencia ${(URGENCY_LABELS[u as Urgency] ?? u).toLowerCase()}</span>`;
}

export function verifiedTag(v: boolean): Html {
  return v
    ? html`<span class="tag ok" title="Revisado por un coordinador">${icon('check')} Verificado</span>`
    : html`<span class="tag" title="Aún no lo revisa un coordinador">Sin verificar</span>`;
}

export function requestStatusTag(s: string): Html {
  const cls = s === 'atendido' ? 'ok' : s === 'en_proceso' ? 'blue' : s === 'cerrado' ? '' : 'warn';
  return html`<span class="tag ${cls}">${REQUEST_STATUS_LABELS[s as RequestStatus] ?? s}</span>`;
}

export function offerStatusTag(s: string): Html {
  const cls = s === 'entregada' ? 'ok' : s === 'asignada' ? 'blue' : s === 'retirada' ? '' : 'ok';
  return html`<span class="tag ${cls}">${OFFER_STATUS_LABELS[s as OfferStatus] ?? s}</span>`;
}

export function deliveryStatusTag(s: string, label = DELIVERY_STATUS_LABELS[s as DeliveryStatus] ?? s): Html {
  const cls = s === 'entregado' ? 'ok' : s === 'en_camino' ? 'blue' : s === 'cancelado' ? 'bad' : 'warn';
  return html`<span class="tag ${cls}">${label}</span>`;
}

export function distanceTo(lat: number | null, lng: number | null): number | null {
  const loc = state.location;
  if (!loc || lat === null || lng === null) return null;
  return haversineKm(loc.lat, loc.lng, lat, lng);
}

export const distanceText = (km: number | null) => (km === null ? '' : formatDistance(km));

export function emptyState(ico: string, title: string, text: string, action?: Html): Html {
  return html`<div class="empty">${icon(ico)}<h3>${title}</h3><p>${text}</p>${action ?? ''}</div>`;
}

export function skeletonRows(n = 3): Html {
  return html`<div class="card" aria-busy="true" aria-label="Cargando">${Array.from(
    { length: n },
    () => html`<div style="display:flex;gap:12px;align-items:center;padding:8px 0">
      <div class="skel" style="width:40px;height:40px;border-radius:12px"></div>
      <div style="flex:1"><div class="skel skel-line" style="width:70%"></div><div class="skel skel-line" style="width:45%"></div></div>
    </div>`,
  )}</div>`;
}

export function errorBox(message: string): Html {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const title = offline ? 'Sin señal' : 'No se pudo cargar';
  const text = offline ? 'Aún no hay datos guardados de esta pantalla. Cuando vuelva la señal, toca Reintentar.' : message;
  return html`<div class="err-box" role="alert"><b>${title}</b><span>${text}</span>
    <div><button class="btn btn-secondary btn-sm" type="button" data-retry>${icon('refresh')} Reintentar</button></div></div>`;
}

export function alertRow(a: AlertItem): Html {
  const when = a.expires_at ? `Vigente hasta ${fmtDateTime(a.expires_at)}` : `Publicado ${timeAgo(a.created_at)}`;
  return html`<li class="alert-row">
    <span class="ico" style="${a.kind === 'lluvia' ? 'background:var(--lv-naranja-soft);color:var(--lv-naranja-text)' : ''}">${icon(a.kind === 'lluvia' ? 'alert' : 'bell')}</span>
    <div class="alert-body">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${a.kind === 'lluvia' ? levelChip(a.level) : html`<span class="chip lv-info">Aviso de ayuda</span>`}</div>
      <h3>${a.title}</h3>
      ${a.message ? html`<p>${a.message}</p>` : ''}
      <span class="meta">${[a.zone, when].filter(Boolean).join(' · ')}</span>
    </div>
  </li>`;
}

export function pointRow(p: Point, km: number | null): Html {
  return html`<li><a class="row-link" href="#/mapa?punto=${p.id}">
    <span class="ico">${icon(POINT_ICON[p.type] ?? 'pin')}</span>
    <span class="row-main">
      <span class="row-title">${p.name}</span>
      <span class="row-sub">${[pointLabel(p.type), p.schedule].filter(Boolean).join(' · ')}</span>
    </span>
    <span class="row-end num">${distanceText(km)}</span>
    ${icon('chevron', 'chev')}
  </a></li>`;
}

// ---------- Datos compartidos con caché corta ----------
const memo = new Map<string, { at: number; data: unknown }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, force = false): Promise<T> {
  const hit = memo.get(key);
  if (!force && hit && Date.now() - hit.at < ttlMs) return hit.data as T;
  const data = await load();
  memo.set(key, { at: Date.now(), data });
  return data;
}

export const loadAlerts = (force = false) =>
  cached('alerts', 60_000, async () => (await api.get<{ items: AlertItem[] }>('/alerts')).items, force);
export const loadPoints = (force = false) =>
  cached('points', 120_000, async () => (await api.get<{ items: Point[] }>('/points')).items, force);
export const loadStats = (force = false) => cached('stats', 60_000, () => api.get<Stats>('/stats'), force);
export const invalidate = (...keys: string[]) => keys.forEach((k) => memo.delete(k));

export function backLink(href: string, label: string): Html {
  return html`<a class="btn btn-ghost btn-sm" href="${href}" style="justify-self:start;margin-left:-10px">${icon('back')} ${label}</a>`;
}
