// "Mapa" con ahorro de datos: en lugar del mapa (Leaflet y sus imágenes pesan bastante), listas cortas
// de lo cercano: necesidades, zonas y centros de acopio o albergues. El mapa se abre igual si se pide.
import { PROVINCES, placeLabel } from '../../../src/shared/territory';
import { formatDistance, haversineKm } from '../../../src/shared/geo';
import { $, busy, html, mount, on, toast } from '../dom';
import { icon, POINT_ICON } from '../icons';
import { api, type Point, type Pub } from '../api';
import { emptyState, loadInto, pageHead, pointStatusLabel, pointTypeLabel, pubRow } from '../components';
import { useGps } from '../location';
import { setSaver } from '../saver';
import { state } from '../state';
import type { ViewContext } from '../router';

/** Provincia más cercana a un punto (por el centro de cada provincia): para pedir solo sus centros. */
function nearestProvince(lat: number, lng: number): string {
  let best = PROVINCES[0];
  for (const p of PROVINCES) if (haversineKm(lat, lng, p.lat, p.lng) < haversineKm(lat, lng, best.lat, best.lng)) best = p;
  return best.code;
}

export function cercaView({ root }: ViewContext) {
  const draw = () => {
    const loc = state.location;
    mount(
      root,
      html`${pageHead(loc ? `Cerca de ${loc.name}` : 'Lo que hay cerca')}
        <div class="notice saver-notice">${icon('info')}<span>Estás ahorrando datos: te mostramos listas en lugar del mapa.</span>
          <div class="btn-row"><a class="btn btn-secondary btn-sm" href="#/mapa?ver=mapa">${icon('map')} Ver el mapa igual</a>
            <button class="btn btn-ghost btn-sm" type="button" data-saver-stop>Dejar de ahorrar datos</button></div></div>
        ${loc ? '' : html`<div><button class="btn btn-secondary" type="button" data-near>${icon('locate')} Usar mi ubicación</button></div>`}
        <section class="card flush" aria-labelledby="h-c-needs">
          <h2 class="sec-title" id="h-c-needs">${loc ? 'Necesidades cerca' : 'Necesidades más urgentes'}<a href="#/necesidades">Ver todas</a></h2>
          <div data-c-needs></div>
        </section>
        <section class="card flush" aria-labelledby="h-c-zones">
          <h2 class="sec-title" id="h-c-zones">Dónde falta más<a href="#/zonas">Por zona</a></h2>
          <div data-c-zones></div>
        </section>
        ${loc
          ? html`<section class="card flush" aria-labelledby="h-c-points">
              <h2 class="sec-title" id="h-c-points">Centros y albergues cerca</h2>
              <div data-c-points></div>
            </section>`
          : ''}`,
    );

    const needsBox = $('[data-c-needs]', root)!;
    loadInto(
      needsBox,
      () => api.get<{ items: Pub[] }>(`/needs?${loc ? `sort=cerca&lat=${loc.lat}&lng=${loc.lng}` : 'sort=urgencia'}&limit=8`),
      (r) =>
        mount(needsBox, r.items.length ? html`<ul class="rows">${r.items.map(pubRow)}</ul>` : emptyState('check', 'No hay necesidades abiertas', 'Cuando alguien publique una, aparecerá aquí.')),
      3,
    );
    const zonesBox = $('[data-c-zones]', root)!;
    loadInto(
      zonesBox,
      async () => {
        const m = await import('./zonas');
        return { row: m.zoneRow, zones: (await m.loadZones()).items.slice(0, 4) };
      },
      ({ row, zones }) => mount(zonesBox, zones.length ? html`<ul class="rows">${zones.map(row)}</ul>` : html`<p class="pad muted">Sin necesidades abiertas por ahora.</p>`),
      2,
    );
    const pointsBox = $('[data-c-points]', root);
    if (pointsBox && loc) {
      loadInto(
        pointsBox,
        () => api.get<{ items: Point[] }>(`/points?province=${nearestProvince(loc.lat, loc.lng)}`),
        (r) => {
          const near = r.items
            .filter((p) => p.status !== 'cerrado')
            .map((p) => ({ p, km: haversineKm(loc.lat, loc.lng, p.lat, p.lng) }))
            .sort((a, b) => a.km - b.km)
            .slice(0, 8);
          mount(
            pointsBox,
            near.length
              ? html`<ul class="rows">${near.map(
                  ({ p, km }) => html`<li><a class="row-link compact" href="#/centro/${p.id}"><span class="ico">${icon(POINT_ICON[p.type] ?? 'box')}</span>
                    <span class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${pointTypeLabel(p.type)} · ${pointStatusLabel(p.status)} · ${placeLabel(p.province_code, p.canton_code)}</span></span>
                    <span class="row-end num">${formatDistance(km)}</span>${icon('chevron', 'chev')}</a></li>`,
                )}</ul>`
              : html`<p class="pad muted">No hay centros registrados cerca.</p>`,
          );
        },
        3,
      );
    }
  };
  draw();

  const offs = [
    on(root, 'click', '[data-near]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await useGps();
        draw();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        busy(btn as HTMLButtonElement, false);
      }
    }),
    on(root, 'click', '[data-saver-stop]', () => {
      setSaver(false);
      location.hash = '/mapa';
    }),
  ];
  return () => offs.forEach((o) => o());
}
