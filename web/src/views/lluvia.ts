// Detalle del pronóstico: nivel, gráfico de 48 h, 7 días y cómo se calcula.
import { DEFAULT_THRESHOLDS, LEVEL_INFO } from '../../../src/shared/alertLevels';
import { html, mount, on, toast, type Html } from '../dom';
import { icon } from '../icons';
import type { View } from '../router';
import { state, subscribe } from '../state';
import { openLocationSheet } from '../locationSheet';
import { alertRow } from '../components';
import { loadRainContext, type RainContext } from '../rainContext';
import { callButton, dayList, headlineFor, levelChipFor, levelSource, rainChart, shareButton, shareText, summaryLine } from './wxParts';
import { disableNotifications, enableNotifications, markSeen, notifyEnabled, notifySupported } from '../notify';

function notifyBlock(ctx: RainContext): Html {
  if (!notifySupported()) return html``;
  const on_ = notifyEnabled();
  return html`<section class="card" aria-labelledby="h-notify">
    <h2 class="sec-title" id="h-notify">Avisos en este teléfono</h2>
    <p class="small muted" style="margin-bottom:12px">${
      on_
        ? 'Te avisaremos si sube el nivel de lluvia o hay un aviso de ayuda cerca, mientras la app esté abierta o instalada.'
        : 'Recibe un aviso si sube el nivel de lluvia o hay un aviso de ayuda cerca de ti.'
    }</p>
    <button class="btn ${on_ ? 'btn-secondary' : 'btn-primary'}" type="button" data-notify="${on_ ? 'off' : 'on'}" data-ids="${ctx.alerts.map((a) => a.id).join(',')}">
      ${icon('bell')} ${on_ ? 'Desactivar avisos' : 'Activar avisos'}
    </button>
  </section>`;
}

/** Ancho útil del gráfico: la columna principal menos el relleno de la tarjeta. */
function chartWidthFor(root: HTMLElement): number {
  const w = root.clientWidth || 360;
  const col = window.matchMedia('(min-width: 900px)').matches ? w * 0.57 : w;
  return Math.max(280, Math.min(760, col - 32));
}

function body(ctx: RainContext, chartWidth: number): Html {
  const loc = state.location!;
  if (!ctx.forecast || !ctx.summary || !ctx.level) {
    return html`<div class="err-box" role="alert"><b>No pudimos obtener el pronóstico</b><span>${ctx.forecastError ?? ''}</span>
      <div><button class="btn btn-secondary btn-sm" type="button" data-retry>${icon('refresh')} Reintentar</button></div></div>`;
  }
  const f = ctx.forecast;
  const info = LEVEL_INFO[ctx.level];
  const t = DEFAULT_THRESHOLDS;
  const head = headlineFor(ctx);
  return html`<div class="cols">
    <div class="stack">
      <section class="card wx" data-level="${ctx.level}" aria-labelledby="h-level">
        <div class="wx-head"><h2 class="wx-level" id="h-level">${head.title}</h2>${levelChipFor(ctx.level)}</div>
        ${levelSource(loc.name, head.alert)}
        <p class="wx-detail">${summaryLine(ctx.summary, f.timezone)}</p>
        <ul class="advice">${info.advice.map((a) => html`<li>${icon('check')}<span>${a}</span></li>`)}</ul>
        <div class="btn-row">
          ${ctx.level === 'rojo' ? callButton() : ''}
          ${shareButton(shareText(ctx.level, loc.name, ctx.summary, head.title))}
        </div>
      </section>
      <section class="card" aria-labelledby="h-chart">
        <h2 class="sec-title" id="h-chart">Lluvia por hora (48 h)</h2>
        ${rainChart(f, 48, chartWidth)}
        <p class="hint" style="margin-top:6px">Milímetros de lluvia esperados en cada hora. Más oscuro, más intenso.</p>
      </section>
      ${ctx.alerts.length
        ? html`<section class="card flush" aria-labelledby="h-al"><h2 class="sec-title" id="h-al">Avisos de los coordinadores</h2><ul class="rows">${ctx.alerts.map(alertRow)}</ul></section>`
        : ''}
    </div>
    <div class="stack">
      <section class="card flush" aria-labelledby="h-days">
        <h2 class="sec-title" id="h-days">Próximos 7 días</h2>
        ${dayList(f)}
      </section>
      ${notifyBlock(ctx)}
      <details class="card">
        <summary>¿Cómo calculamos el nivel? ${icon('chevron', 'chev')}</summary>
        <div class="prose small" style="display:grid;gap:10px">
          <p>Sumamos la lluvia prevista para tus próximas 24 horas y miramos la hora más intensa:</p>
          <ul class="advice">
            <li><span class="chip lv-amarillo">Amarilla</span><span>desde ${t.amarillo.sum24} mm en 24 h o ${t.amarillo.hourly} mm en una hora</span></li>
            <li><span class="chip lv-naranja">Naranja</span><span>desde ${t.naranja.sum24} mm en 24 h o ${t.naranja.hourly} mm en una hora</span></li>
            <li><span class="chip lv-rojo">Roja</span><span>desde ${t.rojo.sum24} mm en 24 h o ${t.rojo.hourly} mm en una hora</span></li>
          </ul>
          <p>Si los coordinadores publican un aviso más grave para tu zona, mostramos ese nivel. El pronóstico viene de Open-Meteo y es automático: no reemplaza las alertas oficiales de ${state.config.officialAlertsName}.</p>
          ${state.config.officialAlertsUrl ? html`<p><a href="${state.config.officialAlertsUrl}" target="_blank" rel="noopener">Ver alertas oficiales</a></p>` : ''}
        </div>
      </details>
    </div>
  </div>`;
}

export const lluviaView: View = ({ root }) => {
  const head = () => html`<div class="page-head">
    <div><h1>Lluvia en ${state.location?.name ?? 'tu zona'}</h1><p>Pronóstico automático para tu ubicación y avisos de los coordinadores.</p></div>
    <div class="btn-row">
      <button class="btn btn-secondary btn-sm" type="button" data-change-loc>${icon('pin')} Cambiar</button>
      <button class="btn btn-secondary btn-sm" type="button" data-refresh>${icon('refresh')} Actualizar</button>
    </div>
  </div>`;

  let alive = true;
  let last: RainContext | null = null;
  const draw = () => {
    if (!state.location) {
      mount(
        root,
        html`${head()}<div class="card">${html`<div class="empty">${icon('pin')}<h3>Elige tu ubicación</h3><p>Necesitamos saber dónde estás para mostrarte el pronóstico.</p><button class="btn btn-primary" type="button" data-change-loc>Elegir ubicación</button></div>`}</div>`,
      );
      return;
    }
    mount(root, html`${head()}<div data-body>${last ? body(last, chartWidthFor(root)) : html`<div class="card" aria-busy="true"><div class="skel" style="height:220px"></div></div>`}</div>`);
  };
  const load = async (force = false) => {
    if (!state.location) return draw();
    const ctx = await loadRainContext(force);
    if (!alive) return;
    last = ctx;
    draw();
  };
  draw();
  void load();

  const offs = [
    subscribe('location', () => {
      last = null;
      void load();
    }),
    on(root, 'click', '[data-change-loc]', () => openLocationSheet()),
    on(root, 'click', '[data-refresh],[data-retry]', () => {
      toast('Actualizando el pronóstico…');
      void load(true);
    }),
    on(root, 'click', '[data-notify]', async (_e, btn) => {
      if (btn.dataset.notify === 'on') {
        const ok = await enableNotifications();
        if (ok) {
          markSeen((btn.dataset.ids ?? '').split(',').filter(Boolean));
          toast('Avisos activados en este teléfono.');
        } else {
          toast('No se pudieron activar. Revisa los permisos de notificaciones del navegador.', 'error', 6000);
        }
      } else {
        disableNotifications();
        toast('Avisos desactivados.');
      }
      draw();
    }),
  ];
  const timer = setInterval(() => void load(), 30 * 60 * 1000);
  return () => {
    alive = false;
    clearInterval(timer);
    offs.forEach((off) => off());
  };
};
