// Mapa: puntos de acopio, albergues, reparto, salud y pedidos de ayuda aproximados.
import { POINT_TYPES, URGENCY_LABELS, type Urgency } from '../../../src/shared/constants';
import { html, mount, on, $, directionsUrl } from '../dom';
import { icon, POINT_COLOR } from '../icons';
import { api, type HelpRequest, type Point } from '../api';
import type { View } from '../router';
import { state, subscribe } from '../state';
import { catLabel, distanceTo, emptyState, errorBox, loadPoints, pointLabel, pointRow, skeletonRows } from '../components';
import { openLocationSheet } from '../locationSheet';

const URGENCY_COLOR: Record<string, string> = { critica: '#DC2626', alta: '#C2410C', media: '#CA8A04', baja: '#2563EB' };
type Layer = (typeof POINT_TYPES)[number] | 'pedidos';
const LAYER_LABEL: Record<Layer, string> = {
  acopio: 'Acopio',
  albergue: 'Albergues',
  reparto: 'Reparto',
  salud: 'Salud',
  pedidos: 'Pedidos de ayuda',
};

function pointPopup(p: Point): string {
  return html`<b>${p.name}</b><br /><span style="color:#6b7280">${pointLabel(p.type)}</span>
    ${p.address ? html`<br />${p.address}` : ''}
    ${p.schedule ? html`<br />Horario: ${p.schedule}` : ''}
    ${p.needs ? html`<br /><b style="font-size:14px">Necesitan:</b> ${p.needs}` : ''}
    ${p.contact ? html`<br />Contacto: ${p.contact}` : ''}
    <br /><a href="${directionsUrl(p.lat, p.lng)}" target="_blank" rel="noopener">Cómo llegar</a>`.__html;
}

function requestPopup(r: HelpRequest): string {
  return html`<b>${r.title}</b><br />${catLabel(r.category)} · Urgencia ${(URGENCY_LABELS[r.urgency as Urgency] ?? r.urgency).toLowerCase()}
    <br />${r.zone}<br /><span style="color:#6b7280">Ubicación aproximada (~1 km)</span>
    <br /><a href="#/donar/nuevo?pedido=${r.id}">Donar para este pedido</a>`.__html;
}

export const mapaView: View = async ({ root, query }) => {
  const focusPoint = query.get('punto');
  const focusReq = query.get('pedido');
  const visible = new Set<Layer>([...POINT_TYPES, 'pedidos']);

  mount(
    root,
    html`<div class="page-head">
        <div><h1>Mapa de ayuda</h1><p>Centros de acopio, albergues, puntos de reparto y salud. Los pedidos se muestran en una zona aproximada para proteger a las familias.</p></div>
        <button class="btn btn-secondary" type="button" data-me>${icon('locate')} ${state.location ? 'Cambiar ubicación' : 'Mi ubicación'}</button>
      </div>
      <div class="layer-chips" role="group" aria-label="Capas del mapa">
        ${(Object.keys(LAYER_LABEL) as Layer[]).map(
          (k) => html`<label class="choice"><input type="checkbox" data-layer="${k}" checked /><span><i style="display:inline-block;width:10px;height:10px;border-radius:50%;box-shadow:0 0 0 2px #fff;background:${
            k === 'pedidos' ? URGENCY_COLOR.alta : POINT_COLOR[k]
          }"></i>${LAYER_LABEL[k]}</span></label>`,
        )}
      </div>
      <div class="map-wrap"><div class="map" data-map role="region" aria-label="Mapa"></div></div>
      <p class="legend" aria-label="Colores de los pedidos">
        ${Object.entries(URGENCY_COLOR).map(([u, c]) => html`<span><i style="background:${c}"></i>Pedido urgencia ${URGENCY_LABELS[u as Urgency].toLowerCase()}</span>`)}
      </p>
      <section class="card flush" aria-labelledby="h-near">
        <h2 class="sec-title" id="h-near">${state.location ? 'Más cercanos a ti' : 'Todos los puntos'}</h2>
        <div data-list>${skeletonRows(3)}</div>
      </section>`,
  );

  const m = await import('../map');
  const map = m.createMap($('[data-map]', root)!);
  const groups = new Map<Layer, ReturnType<typeof m.L.layerGroup>>();
  for (const k of Object.keys(LAYER_LABEL) as Layer[]) groups.set(k, m.L.layerGroup().addTo(map));
  let me: ReturnType<typeof m.meMarker> | null = null;
  let points: Point[] = [];
  const markers = new Map<string, ReturnType<typeof m.pointMarker>>();

  const drawMe = () => {
    me?.remove();
    me = state.location ? m.meMarker(state.location.lat, state.location.lng).addTo(map) : null;
  };

  const drawList = () => {
    const box = $('[data-list]', root)!;
    const withKm = points.map((p) => ({ p, km: distanceTo(p.lat, p.lng) })).filter(({ p }) => visible.has(p.type as Layer));
    withKm.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || a.p.name.localeCompare(b.p.name));
    mount(
      box,
      withKm.length
        ? html`<ul class="rows">${withKm.slice(0, 12).map(({ p, km }) => pointRow(p, km))}</ul>`
        : emptyState('map', 'No hay puntos para mostrar', 'Cuando los coordinadores registren centros de acopio o albergues, aparecerán aquí.'),
    );
  };

  const loadAll = async () => {
    try {
      points = await loadPoints();
      for (const g of groups.values()) g.clearLayers();
      markers.clear();
      for (const p of points) {
        const mk = m.pointMarker(p.type, p.lat, p.lng, p.name).bindPopup(pointPopup(p));
        groups.get(p.type as Layer)?.addLayer(mk);
        markers.set(p.id, mk);
      }
      drawList();
    } catch (err) {
      mount($('[data-list]', root)!, html`<div class="pad">${errorBox((err as Error).message)}</div>`);
    }
    try {
      const reqs = (await api.get<{ items: HelpRequest[] }>('/requests')).items;
      for (const r of reqs) {
        if (r.lat === null || r.lng === null) continue;
        const mk = m.requestMarker(r.lat, r.lng, URGENCY_COLOR[r.urgency] ?? URGENCY_COLOR.baja, r.title).bindPopup(requestPopup(r));
        groups.get('pedidos')!.addLayer(mk);
        if (r.id === focusReq) {
          map.setView([r.lat, r.lng], 14);
          mk.openPopup();
        }
      }
    } catch {
      /* los pedidos son secundarios en el mapa */
    }
    const target = focusPoint ? points.find((p) => p.id === focusPoint) : null;
    if (target) {
      map.setView([target.lat, target.lng], 16);
      markers.get(target.id)?.openPopup();
      $('[data-map]', root)!.scrollIntoView({ block: 'center' });
    } else if (!focusReq && !state.location && points.length) {
      map.fitBounds(m.L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])).pad(0.2), { maxZoom: 14 });
    }
  };

  drawMe();
  void loadAll();

  const offs: (() => void)[] = [
    on(root, 'change', '[data-layer]', (_e, el) => {
      const input = el as HTMLInputElement;
      const k = input.dataset.layer as Layer;
      if (input.checked) {
        visible.add(k);
        groups.get(k)!.addTo(map);
      } else {
        visible.delete(k);
        groups.get(k)!.remove();
      }
      drawList();
    }),
    on(root, 'click', '[data-me]', () => openLocationSheet()),
    on(root, 'click', '[data-retry]', () => void loadAll()),
    subscribe('location', () => {
      drawMe();
      if (state.location) map.setView([state.location.lat, state.location.lng], 13);
      drawList();
    }),
  ];

  return () => {
    offs.forEach((off) => off());
    map.remove();
  };
};
