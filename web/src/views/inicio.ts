// Inicio: ¿hay peligro en mi zona? y qué hacer ahora.
import { LEVEL_INFO } from '../../../src/shared/alertLevels';
import { html, mount, on, $, type Html } from '../dom';
import { icon } from '../icons';
import type { View } from '../router';
import { state, subscribe } from '../state';
import { openLocationSheet } from '../locationSheet';
import { useGps } from '../location';
import { toast, busy } from '../dom';
import { alertRow, distanceTo, emptyState, loadPoints, loadStats, pointRow } from '../components';
import { loadRainContext, type RainContext } from '../rainContext';
import { headlineFor, hourStrip, shareButton, shareText, weatherCard } from './wxParts';

function noLocation(): Html {
  return html`<article class="card wx">
    <div style="display:grid;gap:12px">
      <h1 style="font-size:22px;line-height:1.25">¿Hay peligro de lluvia en tu zona?</h1>
      <p class="muted">Comparte tu ubicación para ver el pronóstico de las próximas horas, las alertas de tu zona y los albergues más cercanos.</p>
      <button class="btn btn-primary btn-block" type="button" data-gps>${icon('locate')} Usar mi ubicación</button>
      <button class="btn btn-secondary btn-block" type="button" data-change-loc>${icon('search')} Buscar mi ciudad</button>
      <p class="hint">Tu ubicación se queda en este teléfono; no se envía a nuestro servidor.</p>
    </div>
  </article>`;
}

function skeletonWeather(): Html {
  return html`<article class="card" aria-busy="true" aria-label="Cargando el pronóstico">
    <div class="skel skel-line" style="width:40%"></div>
    <div style="display:flex;gap:16px;align-items:center;margin:16px 0">
      <div class="skel" style="width:76px;height:76px;border-radius:50%"></div>
      <div style="flex:1"><div class="skel" style="height:48px;width:50%"></div><div class="skel skel-line" style="width:60%"></div></div>
    </div>
    <div class="skel skel-line"></div><div class="skel skel-line" style="width:75%"></div>
  </article>`;
}

function weatherBlock(ctx: RainContext): Html {
  if (!state.location) return noLocation();
  if (!ctx.forecast || !ctx.summary || !ctx.level) {
    return html`<div class="err-box" role="alert"><b>No pudimos obtener el pronóstico</b>
      <span>${ctx.forecastError ?? 'Inténtalo de nuevo en un momento.'}</span>
      <div><button class="btn btn-secondary btn-sm" type="button" data-retry>${icon('refresh')} Reintentar</button></div></div>`;
  }
  return weatherCard(ctx);
}

function hoursBlock(ctx: RainContext): Html {
  if (!state.location || !ctx.forecast) return html``;
  return html`<section class="card" aria-labelledby="h-hours">
    <h2 class="sec-title" id="h-hours">Próximas horas <a href="#/lluvia">Ver 7 días</a></h2>
    ${hourStrip(ctx.forecast)}
  </section>`;
}

function adviceBlock(ctx: RainContext): Html {
  if (!ctx.level || !ctx.summary || !state.location) return html``;
  const info = LEVEL_INFO[ctx.level];
  const head = headlineFor(ctx);
  return html`<section class="card" aria-labelledby="h-todo">
    <h2 class="sec-title" id="h-todo">Qué hacer ahora</h2>
    <ul class="advice">${info.advice.map((a) => html`<li>${icon('check')}<span>${a}</span></li>`)}</ul>
    <div class="btn-row" style="margin-top:14px">${shareButton(shareText(ctx.level, state.location.name, ctx.summary, head.title))}</div>
  </section>`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function alertsBlock(ctx: RainContext): Html {
  if (!ctx.alerts.length) return html``;
  return html`<section class="card flush" aria-labelledby="h-alerts">
    <h2 class="sec-title" id="h-alerts">${state.location ? 'Avisos para tu zona' : 'Avisos activos'}</h2>
    <ul class="rows">${ctx.alerts.slice(0, 5).map(alertRow)}</ul>
  </section>`;
}

function actionsBlock(stats: { openRequests: number; points: number } | null): Html {
  return html`<nav class="actions" aria-label="Acciones">
    <a class="action primary" href="#/pedidos/nuevo">${icon('help')}<div><b>Pedir ayuda</b><span>Agua, comida, abrigo, medicinas</span></div></a>
    <a class="action" href="#/donar">${icon('heart')}<div><b>Quiero donar</b><span>${stats?.openRequests ? count(stats.openRequests, 'pedido abierto', 'pedidos abiertos') : 'Mira lo que se necesita'}</span></div></a>
    <a class="action" href="#/mapa">${icon('map')}<div><b>Albergues y acopio</b><span>${stats?.points ? count(stats.points, 'punto activo', 'puntos activos') : 'En el mapa'}</span></div></a>
    <a class="action" href="#/seguimiento">${icon('truck')}<div><b>Seguir una entrega</b><span>Con tu código ENT</span></div></a>
  </nav>`;
}

export const inicioView: View = ({ root }) => {
  mount(
    root,
    html`<h1 class="sr">Inicio</h1>
      <div class="cols home">
        <div class="stack" data-col="a">
          <div data-wx>${state.location ? skeletonWeather() : noLocation()}</div>
          <div data-actions>${actionsBlock(null)}</div>
          <div data-hours></div>
          <div data-alerts></div>
          <div data-advice></div>
          <div data-points></div>
        </div>
        <div class="stack" data-col="b"></div>
      </div>`,
  );

  // Celular: una columna con el peligro y las acciones primero.
  // Escritorio: pronóstico y avisos a la izquierda; acciones, qué hacer y puntos a la derecha.
  // Se mueven los nodos (no solo el orden visual) para que el teclado y el lector de pantalla sigan el mismo orden.
  const slot = (k: string) => $(`[data-${k}]`, root)!;
  const colA = $('[data-col="a"]', root)!;
  const colB = $('[data-col="b"]', root)!;
  const wide = window.matchMedia('(min-width: 900px)');
  const arrange = () => {
    if (wide.matches) {
      colA.append(slot('wx'), slot('hours'), slot('alerts'));
      colB.append(slot('actions'), slot('advice'), slot('points'));
    } else {
      colA.append(slot('wx'), slot('actions'), slot('hours'), slot('alerts'), slot('advice'), slot('points'));
    }
    colB.hidden = !wide.matches;
  };
  arrange();
  wide.addEventListener('change', arrange);

  let alive = true;
  const load = async (force = false) => {
    const ctx = await loadRainContext(force);
    if (!alive) return;
    mount(slot('wx'), weatherBlock(ctx));
    mount(slot('hours'), hoursBlock(ctx));
    mount(slot('alerts'), alertsBlock(ctx));
    mount(slot('advice'), adviceBlock(ctx));
  };

  const loadSide = async () => {
    const [stats, points] = await Promise.allSettled([loadStats(), loadPoints()]);
    if (!alive) return;
    if (stats.status === 'fulfilled') mount($('[data-actions]', root)!, actionsBlock(stats.value));
    const box = $('[data-points]', root)!;
    if (points.status === 'rejected') {
      mount(box, html``);
      return;
    }
    const list = points.value
      .map((p) => ({ p, km: distanceTo(p.lat, p.lng) }))
      .sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9))
      .slice(0, 4);
    mount(
      box,
      html`<section class="card flush" aria-labelledby="h-points">
        <h2 class="sec-title" id="h-points">${state.location ? 'Puntos de ayuda cercanos' : 'Puntos de ayuda'} <a href="#/mapa">Ver mapa</a></h2>
        ${list.length
          ? html`<ul class="rows">${list.map(({ p, km }) => pointRow(p, km))}</ul>`
          : emptyState('tent', 'Aún no hay puntos publicados', 'Cuando los coordinadores registren albergues o centros de acopio, aparecerán aquí con su distancia.')}
      </section>`,
    );
  };

  void load();
  void loadSide();

  const offs = [
    subscribe('location', () => {
      mount($('[data-wx]', root)!, skeletonWeather());
      void load();
      void loadSide();
    }),
    on(root, 'click', '[data-change-loc]', () => openLocationSheet()),
    on(root, 'click', '[data-retry]', () => void load(true)),
    on(root, 'click', '[data-gps]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await useGps();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        busy(btn as HTMLButtonElement, false);
      }
    }),
  ];
  const timer = setInterval(() => void load(), 30 * 60 * 1000);
  return () => {
    alive = false;
    wide.removeEventListener('change', arrange);
    clearInterval(timer);
    offs.forEach((off) => off());
  };
};
