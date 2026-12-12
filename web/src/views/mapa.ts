// Mapa nacional: necesidades por urgencia, donaciones, entregas en camino, dónde ya se entregó y centros,
// con filtros y vista de lista.
import { CATEGORIES, CATEGORY_LABELS, URGENCIES, URGENCY_LABELS } from '../../../src/shared/constants';
import { getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, html, listen, mount, on, toast, type Html } from '../dom';
import { icon } from '../icons';
import { api, type Call, type Given, type MapData, type MapDonation, type MapNeed, type Point } from '../api';
import { CALL_ICON, callIcon, callKindLabel, callRow, callStatusTag, goingText, whenText } from '../calls';
import { catIcon, deliveryModeLabel, errorBox, pointStatusLabel, pointTypeLabel, urgencyTag } from '../components';
import { provinceOptions, selectOptions } from '../forms';
import { L, callMarker, clusterMarker, createMap, donationMarker, givenMarker, gridCluster, meMarker, needMarker, pointMarker, transitMarker } from '../map';
import { categoriesText, dayText, givenRow, peopleText } from '../given';
import { useGps } from '../location';
import { state } from '../state';
import type { ViewContext } from '../router';

type LayerKey = 'needs' | 'covered' | 'donations' | 'deliveries' | 'given' | 'calls' | 'points';
const LAYERS: { key: LayerKey; label: string; cls: string }[] = [
  { key: 'needs', label: 'Necesidades', cls: 'lg-need' },
  { key: 'calls', label: 'Llamados', cls: 'lg-calls' },
  { key: 'given', label: 'Ya entregado', cls: 'lg-given' },
  { key: 'covered', label: 'Cubiertas', cls: 'lg-covered' },
  { key: 'donations', label: 'Donaciones', cls: 'lg-donation' },
  { key: 'deliveries', label: 'En camino', cls: 'lg-transit' },
  { key: 'points', label: 'Centros', cls: 'lg-point' },
];

export function mapaView({ root, query }: ViewContext) {
  const q = (k: string) => query.get(k) ?? '';
  const active = new Set<LayerKey>(
    (q('capas') || 'needs,calls,given,donations,deliveries,points').split(',').filter((k): k is LayerKey => LAYERS.some((l) => l.key === k)),
  );
  mount(
    root,
    html`<div class="map-page">
      <div class="map-bar">
        <div class="chips" role="group" aria-label="Capas del mapa">${LAYERS.map(
          (l) => html`<button class="chip ${l.cls}" type="button" data-layer="${l.key}" aria-pressed="${String(active.has(l.key))}"><i aria-hidden="true"></i>${l.label}</button>`,
        )}</div>
        <details class="map-filters">
          <summary class="btn btn-secondary btn-sm">${icon('filter')} Filtros<span class="badge num" data-fcount hidden></span></summary>
          <form class="map-filter-form" data-mfilters>
            <label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions(q('province'), 'Todo el país')}</select></label>
            <label class="field"><span class="label">Categoría</span><select class="select" name="category">${selectOptions(
              CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
              q('category'),
              'Todas',
            )}</select></label>
            <label class="field"><span class="label">Urgencia</span><select class="select" name="urgency">${selectOptions(
              [...URGENCIES].reverse().map((u) => ({ value: u, label: URGENCY_LABELS[u] })),
              q('urgency'),
              'Todas',
            )}</select></label>
            <label class="check"><input type="checkbox" name="verified" value="1" ${q('verified') === '1' ? 'checked' : ''} /> Solo verificadas</label>
          </form>
        </details>
        <div class="seg" role="group" aria-label="Vista">
          <button class="seg-btn" type="button" data-view="map" aria-pressed="true">${icon('map')} Mapa</button>
          <button class="seg-btn" type="button" data-view="list" aria-pressed="false">${icon('list')} Lista</button>
        </div>
      </div>
      <div class="map-wrap" data-map-wrap>
        <div id="big-map" class="big-map" role="region" aria-label="Mapa de ayuda en Ecuador"></div>
        <button class="btn btn-secondary btn-sm map-locate" type="button" data-locate>${icon('locate')} Mi ubicación</button>
        <div class="map-status small" data-map-status role="status" aria-live="polite"></div>
        <details class="legend">
          <summary>Leyenda</summary>
          <ul class="plain">
            <li><span class="mk mk-need mk-urg-critica"></span> Necesidad crítica</li>
            <li><span class="mk mk-need mk-urg-alta"></span> Urgencia alta</li>
            <li><span class="mk mk-need mk-urg-media"></span> Urgencia media</li>
            <li><span class="mk mk-need mk-urg-baja"></span> Urgencia baja</li>
            <li><span class="mk mk-call">${icon('broom')}</span> Llamado: minga, manos o reparto</li>
            <li><span class="mk mk-given">${icon('box')}</span> Ya se entregó ayuda aquí (30 días)</li>
            <li><span class="mk mk-need mk-covered">${icon('check')}</span> Necesidad cubierta (ya tiene quien dé)</li>
            <li><span class="mk mk-donation">${icon('heart')}</span> Donación disponible</li>
            <li><span class="mk mk-transit">${icon('truck')}</span> Entrega en camino</li>
            <li><span class="pin pin-legend">${icon('box')}</span> Centro de acopio o albergue</li>
            <li><span class="mk mk-need mk-urg-media mk-approx"></span> Borde punteado: zona aproximada</li>
          </ul>
        </details>
      </div>
      <div class="map-list" data-map-list hidden></div>
    </div>`,
  );

  const el = $('#big-map', root)!;
  const p0 = getProvince(q('province'));
  const map = createMap(el, p0 ? { center: [p0.lat, p0.lng], zoom: 9 } : {});
  const group = L.layerGroup().addTo(map);
  let me: L.Marker | null = null;
  if (state.location) me = meMarker(state.location.lat, state.location.lng).addTo(map);
  const form = $<HTMLFormElement>('[data-mfilters]', root)!;
  const status = $('[data-map-status]', root)!;
  const list = $('[data-map-list]', root)!;
  let data: MapData = { needs: [], donations: [], points: [], deliveries: [], given: [], calls: [] };
  let seq = 0;
  let focused = false;

  const filters = () => {
    const fd = new FormData(form);
    const p = new URLSearchParams();
    fd.forEach((v, k) => {
      if (String(v)) p.set(k, String(v));
    });
    return p;
  };

  const syncUrl = () => {
    const p = filters();
    p.set('capas', [...active].join(','));
    history.replaceState(null, '', `#/mapa?${p}`);
    const n = ['province', 'category', 'urgency', 'verified'].filter((k) => p.get(k)).length;
    const badge = $('[data-fcount]', root)!;
    badge.hidden = !n;
    badge.textContent = String(n);
  };

  const needPopup = (n: MapNeed) =>
    html`<div class="pop"><div class="pop-tags">${n.status === 'cubierta' ? html`<span class="tag ok">Cubierta</span>` : urgencyTag(n.urgency)}${n.verified ? html`<span class="tag ok">Verificada</span>` : ''}</div>
      <b>${n.title}</b><span class="muted">${placeLabel(n.province_code, n.canton_code, n.locality)}</span>
      <span class="small">${n.items === 1 ? '1 producto' : `${n.items} productos`}${n.approx ? ' · zona aproximada' : ''}</span>
      <a class="btn btn-primary btn-sm" href="#/necesidad/${n.id}">Ver necesidad</a></div>`.__html;
  const donationPopup = (d: MapDonation) =>
    html`<div class="pop"><div class="pop-tags"><span class="tag blue">Donación</span>${d.verified ? html`<span class="tag ok">Verificada</span>` : ''}</div>
      <b>${d.title}</b><span class="muted">${placeLabel(d.province_code, d.canton_code, d.locality)}</span>
      <span class="small">${deliveryModeLabel(d.delivery_mode)}</span>
      <a class="btn btn-primary btn-sm" href="#/donacion/${d.id}">Ver donación</a></div>`.__html;
  const pointPopup = (p: Point) =>
    html`<div class="pop"><div class="pop-tags"><span class="tag">${pointTypeLabel(p.type)}</span><span class="tag ${p.status === 'abierto' ? 'ok' : p.status === 'lleno' ? 'warn' : 'bad'}">${pointStatusLabel(p.status)}</span></div>
      <b>${p.name}</b><span class="muted">${p.address || placeLabel(p.province_code, p.canton_code)}</span>
      ${p.schedule ? html`<span class="small">${icon('clock', 'inline-ico')} ${p.schedule}</span>` : ''}
      <a class="btn btn-primary btn-sm" href="#/centro/${p.id}">Ver centro</a></div>`.__html;

  const givenPopup = (g: Given) =>
    html`<div class="pop"><div class="pop-tags"><span class="tag ok">Ya se entregó aquí</span></div>
      <b>${categoriesText(g.categories)}</b>
      <span class="muted">${placeLabel(g.province_code, g.canton_code, g.locality)}</span>
      <span class="small">${dayText(g.delivered_on)}${g.people_count ? ` · ${peopleText(g.people_count, g.people_unit)}` : ''}</span>
      <span class="small">${g.source === 'entrega' ? 'Confirmado por quien lo recibió' : g.by_label ? `Entregó: ${g.by_label}` : 'Marcado por alguien de la comunidad'}</span>
      ${g.source === 'marca'
        ? html`<a class="btn btn-secondary btn-sm" href="#/marca/${g.id}">Ver detalle</a>`
        : html`<a class="btn btn-secondary btn-sm" href="#/necesidad/${g.need_id}">Ver la necesidad</a>`}</div>`.__html;

  const callPopup = (c: Call) =>
    html`<div class="pop"><div class="pop-tags"><span class="tag call">${callIcon(c.kind)} ${callKindLabel(c.kind)}</span>${callStatusTag(c)}</div>
      <b>${c.title}</b>
      <span class="small">${whenText(c)}</span>
      <span class="muted">${c.meeting_point}</span>
      ${c.kind !== 'reparto' && (c.going || c.people_needed) ? html`<span class="small">${goingText(c)}</span>` : ''}
      <a class="btn btn-primary btn-sm" href="#/llamado/${c.id}">${c.kind === 'reparto' ? 'Ver el reparto' : c.status === 'abierto' ? 'Ver y decir «Voy»' : 'Ver el llamado'}</a></div>`.__html;

  type Item =
    | { lat: number; lng: number; kind: 'need'; v: MapNeed }
    | { lat: number; lng: number; kind: 'donation'; v: MapDonation }
    | { lat: number; lng: number; kind: 'point'; v: Point }
    | { lat: number; lng: number; kind: 'transit'; v: MapData['deliveries'][number] }
    | { lat: number; lng: number; kind: 'given'; v: Given }
    | { lat: number; lng: number; kind: 'call'; v: Call };

  const markers = new Map<string, L.Marker>();
  const draw = () => {
    group.clearLayers();
    markers.clear();
    const zoom = map.getZoom();
    const byKind: Record<string, Item[]> = {
      need: data.needs.filter((n) => (n.status === 'cubierta' ? active.has('covered') : active.has('needs'))).map((v) => ({ lat: v.lat, lng: v.lng, kind: 'need', v })),
      donation: active.has('donations') ? data.donations.map((v) => ({ lat: v.lat, lng: v.lng, kind: 'donation', v })) : [],
      point: active.has('points') ? data.points.map((v) => ({ lat: Number(v.lat), lng: Number(v.lng), kind: 'point', v })) : [],
      transit: active.has('deliveries') ? data.deliveries.map((v) => ({ lat: v.lat, lng: v.lng, kind: 'transit', v })) : [],
      given: active.has('given') ? (data.given ?? []).map((v) => ({ lat: v.lat, lng: v.lng, kind: 'given', v })) : [],
      call: active.has('calls') ? (data.calls ?? []).map((v) => ({ lat: v.lat, lng: v.lng, kind: 'call', v })) : [],
    };
    for (const [kind, items] of Object.entries(byKind)) {
      for (const g of gridCluster(items, zoom)) {
        if (g.items.length > 1) {
          const m = clusterMarker(g.lat, g.lng, g.items.length, kind);
          m.on('click', () => map.setView([g.lat, g.lng], Math.min(map.getZoom() + 2, 14)));
          m.addTo(group);
          continue;
        }
        const it = g.items[0];
        let m: L.Marker;
        if (it.kind === 'need') {
          m = needMarker(it.lat, it.lng, it.v.urgency, it.v.status === 'cubierta', it.v.approx, it.v.title).bindPopup(needPopup(it.v));
          markers.set(`need:${it.v.id}`, m);
        } else if (it.kind === 'donation') {
          m = donationMarker(it.lat, it.lng, it.v.approx, it.v.title).bindPopup(donationPopup(it.v));
          markers.set(`donation:${it.v.id}`, m);
        } else if (it.kind === 'point') {
          m = pointMarker(it.v.type, it.lat, it.lng, it.v.name).bindPopup(pointPopup(it.v));
          markers.set(`point:${it.v.id}`, m);
        } else if (it.kind === 'call') {
          m = callMarker(it.lat, it.lng, CALL_ICON[it.v.kind] ?? 'bell', `${callKindLabel(it.v.kind)}: ${it.v.title}`).bindPopup(callPopup(it.v));
          markers.set(`call:${it.v.id}`, m);
        } else if (it.kind === 'given') {
          m = givenMarker(it.lat, it.lng, it.v.approx, `Ya se entregó: ${categoriesText(it.v.categories)}`).bindPopup(givenPopup(it.v));
          markers.set(`given:${it.v.id}`, m);
        } else {
          m = transitMarker(it.lat, it.lng).bindPopup(
            html`<div class="pop"><b>Entrega en camino</b><span class="small muted">Zona aproximada del destino.</span><a class="btn btn-secondary btn-sm" href="#/necesidad/${it.v.need_id}">Ver la necesidad</a></div>`.__html,
          );
        }
        m.addTo(group);
      }
    }
    const shown = byKind.need.length + byKind.donation.length + byKind.point.length + byKind.transit.length + byKind.given.length + byKind.call.length;
    status.textContent = shown ? '' : 'No hay nada con estos filtros en el mapa.';
    if (!list.hidden) drawList();
  };

  const drawList = () => {
    const c = map.getCenter();
    const dist = (p: { lat: number; lng: number }) => (p.lat - c.lat) ** 2 + (p.lng - c.lng) ** 2;
    const needs = data.needs.filter((n) => (n.status === 'cubierta' ? active.has('covered') : active.has('needs'))).sort((a, b) => dist(a) - dist(b));
    const dons = active.has('donations') ? [...data.donations].sort((a, b) => dist(a) - dist(b)) : [];
    const pts = active.has('points') ? [...data.points].sort((a, b) => dist(a) - dist(b)) : [];
    const given = active.has('given') ? [...(data.given ?? [])].sort((a, b) => dist(a) - dist(b)) : [];
    const calls = active.has('calls') ? [...(data.calls ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at)) : [];
    const section = (title: string, rows: Html[], total: number) =>
      rows.length
        ? html`<section class="card flush"><h2 class="sec-title">${title} <span class="muted num">${total}</span></h2><ul class="rows">${rows}</ul></section>`
        : '';
    mount(
      list,
      html`<p class="small muted">Ordenado por cercanía al centro del mapa.</p>
        ${section(
          'Necesidades',
          needs.slice(0, 60).map(
            (n) => html`<li><a class="row-link compact" href="#/necesidad/${n.id}"><span class="ico">${catIcon(n.category)}</span>
              <span class="row-main"><span class="row-title">${n.title}</span><span class="row-sub">${placeLabel(n.province_code, n.canton_code, n.locality)}</span>
              <span class="row-tags">${n.status === 'cubierta' ? html`<span class="tag ok">Cubierta</span>` : urgencyTag(n.urgency)}</span></span>${icon('chevron', 'chev')}</a></li>`,
          ),
          needs.length,
        )}
        ${section('Llamados (por fecha)', calls.slice(0, 60).map(callRow), calls.length)}
        ${section('Ya se entregó (30 días)', given.slice(0, 60).map(givenRow), given.length)}
        ${section(
          'Donaciones',
          dons.slice(0, 60).map(
            (d) => html`<li><a class="row-link compact" href="#/donacion/${d.id}"><span class="ico">${catIcon(d.category)}</span>
              <span class="row-main"><span class="row-title">${d.title}</span><span class="row-sub">${placeLabel(d.province_code, d.canton_code, d.locality)} · ${deliveryModeLabel(d.delivery_mode)}</span></span>${icon('chevron', 'chev')}</a></li>`,
          ),
          dons.length,
        )}
        ${section(
          'Centros',
          pts.slice(0, 60).map(
            (p) => html`<li><a class="row-link compact" href="#/centro/${p.id}"><span class="ico">${icon('box')}</span>
              <span class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${pointTypeLabel(p.type)} · ${pointStatusLabel(p.status)} · ${placeLabel(p.province_code, p.canton_code)}</span></span>${icon('chevron', 'chev')}</a></li>`,
          ),
          pts.length,
        )}
        ${!needs.length && !dons.length && !pts.length && !given.length && !calls.length ? html`<div class="card"><p class="muted">No hay nada con estos filtros.</p></div>` : ''}`,
    );
  };

  const load = async () => {
    const id = ++seq;
    syncUrl();
    status.textContent = 'Cargando…';
    const p = filters();
    p.set('layers', [...active].join(',') || 'none');
    try {
      const r = await api.get<MapData>(`/map?${p}`);
      if (id !== seq) return;
      data = r;
      status.textContent = '';
      draw();
      if (!focused) {
        focused = true;
        const focus = q('necesidad')
          ? `need:${q('necesidad')}`
          : q('donacion')
            ? `donation:${q('donacion')}`
            : q('centro')
              ? `point:${q('centro')}`
              : q('marca')
                ? `given:${q('marca')}`
                : q('llamado')
                  ? `call:${q('llamado')}`
                  : '';
        const item = focus.startsWith('need:')
          ? data.needs.find((n) => n.id === q('necesidad'))
          : focus.startsWith('donation:')
            ? data.donations.find((d) => d.id === q('donacion'))
            : focus.startsWith('given:')
              ? (data.given ?? []).find((g) => g.id === q('marca'))
              : focus.startsWith('call:')
                ? (data.calls ?? []).find((x) => x.id === q('llamado'))
              : focus
                ? data.points.find((x) => x.id === q('centro'))
                : null;
        if (item) {
          map.setView([Number(item.lat), Number(item.lng)], 14);
          setTimeout(() => markers.get(focus)?.openPopup(), 50);
        }
      }
    } catch (err) {
      if (id !== seq) return;
      mount(status, errorBox(err));
      $('[data-retry]', status)?.addEventListener('click', () => void load(), { once: true });
    }
  };

  map.on('zoomend', draw);
  const offs = [
    on(root, 'click', '[data-layer]', (_e, btn) => {
      const k = btn.dataset.layer as LayerKey;
      if (active.has(k)) active.delete(k);
      else active.add(k);
      btn.setAttribute('aria-pressed', String(active.has(k)));
      void load();
    }),
    listen(form, 'change', (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.name === 'province') {
        const p = getProvince(t.value);
        if (p) map.setView([p.lat, p.lng], 9);
        else map.setView([-1.6, -78.6], 6);
      }
      void load();
    }),
    on(root, 'click', '[data-view]', (_e, btn) => {
      const v = btn.dataset.view;
      $$('[data-view]', root).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      $('[data-map-wrap]', root)!.hidden = v === 'list';
      list.hidden = v !== 'list';
      if (v === 'list') drawList();
      else setTimeout(() => map.invalidateSize(), 30);
    }),
    on(root, 'click', '[data-locate]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        const loc = await useGps();
        me?.remove();
        me = meMarker(loc.lat, loc.lng).addTo(map);
        map.setView([loc.lat, loc.lng], 12);
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
      } finally {
        busy(btn as HTMLButtonElement, false);
      }
    }),
  ];
  void load();
  return () => {
    offs.forEach((o) => o());
    map.remove();
  };
}
