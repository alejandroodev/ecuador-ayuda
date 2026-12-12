// Piezas del pronóstico: tarjeta principal, tira de horas, días y gráfico de 48 h.
import { LEVEL_INFO, type RainLevel, type RainSummary } from '../../../src/shared/alertLevels';
import { html, raw, fmtHour, fmtTime, fmtDay, fmtMm, whatsappUrl, type Html } from '../dom';
import { icon } from '../icons';
import { wxIcon } from '../wxIcons';
import { describeCode, rainStep, currentIndex, type Forecast } from '../weather';
import { state } from '../state';
import type { RainContext } from '../rainContext';
import type { AlertItem } from '../api';

const RAMP = ['var(--rain-0)', 'var(--rain-1)', 'var(--rain-2)', 'var(--rain-3)', 'var(--rain-4)', 'var(--rain-5)'];

export function levelText(level: RainLevel): string {
  return level === 'verde' ? 'Sin alerta' : `Alerta ${LEVEL_INFO[level].label.toLowerCase()}`;
}

export function levelChipFor(level: RainLevel): Html {
  return html`<span class="chip lv-${level}">${levelText(level)}</span>`;
}

export function summaryLine(s: RainSummary, tz: string): string {
  const parts = [`Próximas 24 h: ${fmtMm(s.sum)}`];
  if (s.firstRainAt) parts.push(`lluvia desde las ${fmtTime(new Date(s.firstRainAt * 1000), tz)}`);
  if (s.maxHourly >= 1 && s.maxHourlyAt) parts.push(`máx. ${fmtMm(s.maxHourly)}/h a las ${fmtTime(new Date(s.maxHourlyAt * 1000), tz)}`);
  if (s.maxProbability !== null) parts.push(`probabilidad hasta ${s.maxProbability} %`);
  return parts.join(' · ');
}

/**
 * Titular del nivel. Si lo sube un aviso de los coordinadores (p. ej., un río desbordado),
 * el titular es ese aviso: decir "lluvia intensa" sería falso.
 */
export function headlineFor(ctx: Pick<RainContext, 'level' | 'alerts' | 'raisedByAlert'>): { title: string; alert: AlertItem | null } {
  const level = ctx.level ?? 'verde';
  const alert = ctx.raisedByAlert ? (ctx.alerts.find((a) => a.kind === 'lluvia' && a.level === level) ?? null) : null;
  return { title: alert ? alert.title : LEVEL_INFO[level].title, alert };
}

export function shareText(level: RainLevel, place: string, s: RainSummary, title = LEVEL_INFO[level].title): string {
  return `${levelText(level)} en ${place}: ${title}. Pronóstico de lluvia para las próximas 24 h: ${fmtMm(s.sum)}. Mira qué hacer y dónde pedir ayuda: ${location.origin}/`;
}

export function shareButton(text: string): Html {
  return html`<a class="btn btn-wa" href="${whatsappUrl(text)}" target="_blank" rel="noopener">${icon('share')} Compartir por WhatsApp</a>`;
}

export function callButton(): Html {
  const phone = state.config.emergencyPhone;
  return html`<a class="btn btn-call" href="tel:${phone}">${icon('phone')} Llamar al ${phone}</a>`;
}

/** Lugar y de dónde sale el nivel, bajo el titular. */
export function levelSource(place: string, alert: AlertItem | null): Html {
  return html`<p class="wx-src">${icon('pin')}<span>${place} · ${alert ? 'aviso de los coordinadores' : 'según el pronóstico'}</span></p>`;
}

export function weatherCard(ctx: RainContext): Html {
  const f = ctx.forecast!;
  const s = ctx.summary!;
  const level = ctx.level!;
  const place = state.location?.name ?? 'Tu ubicación';
  const info = describeCode(f.current.weather_code);
  const head = headlineFor(ctx);
  return html`<article class="card wx" data-level="${level}" aria-labelledby="wx-level">
    <div class="wx-head">
      <h2 class="wx-level" id="wx-level">${head.title}</h2>
      ${levelChipFor(level)}
    </div>
    ${levelSource(place, head.alert)}
    <div class="wx-main">
      ${wxIcon(info, f.current.is_day === 1, 'wx-icon')}
      <span class="wx-temp num">${Math.round(f.current.temperature_2m)}°</span>
      <span class="wx-cond">${info.label}</span>
    </div>
    <p class="wx-detail">${summaryLine(s, f.timezone)}</p>
    ${level === 'rojo' ? html`<div class="btn-row">${callButton()}</div>` : ''}
    <p class="wx-meta num">${ctx.stale ? 'Sin señal: datos de las ' : 'Actualizado a las '}${fmtTime(new Date(f.fetchedAt))} · Pronóstico automático, no oficial</p>
  </article>`;
}

export function hourStrip(f: Forecast, hours = 24): Html {
  const start = currentIndex(f);
  const end = Math.min(f.hourly.time.length, start + hours);
  // Misma escala que el gráfico de 48 h: el máximo de las horas mostradas, al menos 5 mm.
  const scale = Math.max(5, ...f.hourly.precipitation.slice(start, end).map((v) => v ?? 0));
  const cells: Html[] = [];
  for (let i = start; i < end; i++) {
    const t = new Date(f.hourly.time[i] * 1000);
    const mm = f.hourly.precipitation[i] ?? 0;
    const step = rainStep(mm);
    const h = Math.min(100, (mm / scale) * 100);
    const info = describeCode(f.hourly.weather_code[i]);
    cells.push(html`<li class="hour ${i === start ? 'now' : ''}">
      <span class="h num">${i === start ? 'Ahora' : fmtHour(t, f.timezone).slice(0, 2)}</span>
      ${wxIcon(info, f.hourly.is_day[i] === 1)}
      <span class="t num">${Math.round(f.hourly.temperature_2m[i])}°</span>
      <span class="bar" aria-hidden="true"><i style="height:${step === 0 ? 0 : Math.max(12, h)}%;background:${RAMP[step]}"></i></span>
      <span class="mm num">${mm >= 0.1 ? mm.toFixed(1).replace('.', ',') : '0'}${i === start ? ' mm' : ''}</span>
    </li>`);
  }
  return html`<ul class="hours" aria-label="Pronóstico por hora: temperatura y lluvia en milímetros">${cells}</ul>`;
}

export function dayList(f: Forecast): Html {
  const d = f.daily;
  const lo = Math.min(...d.temperature_2m_min);
  const hi = Math.max(...d.temperature_2m_max);
  const span = Math.max(1, hi - lo);
  return html`<ul class="rows">${d.time.map((t, i) => {
    const info = describeCode(d.weather_code[i]);
    const left = ((d.temperature_2m_min[i] - lo) / span) * 100;
    const width = Math.max(6, ((d.temperature_2m_max[i] - d.temperature_2m_min[i]) / span) * 100);
    const prob = d.precipitation_probability_max[i];
    const mm = d.precipitation_sum[i] ?? 0;
    return html`<li class="day">
      <span class="d">${i === 0 ? 'Hoy' : fmtDay(new Date(t * 1000), f.timezone)}<span class="rmm num" style="display:block">${fmtMm(mm)}</span></span>
      ${wxIcon(info, true)}
      <span class="p num">${prob !== null && prob >= 10 ? `${prob} %` : ''}</span>
      <span class="range num">
        <span class="lo">${Math.round(d.temperature_2m_min[i])}°</span>
        <span class="track"><i style="left:${left}%;width:${Math.min(100 - left, width)}%"></i></span>
        <span>${Math.round(d.temperature_2m_max[i])}°</span>
      </span>
    </li>`;
  })}</ul>`;
}

/**
 * Gráfico de barras de lluvia por hora (48 h), en SVG.
 * `width` es el ancho real en píxeles: así el texto se ve a su tamaño en el celular.
 */
export function rainChart(f: Forecast, hours = 48, width = 680): Html {
  const start = currentIndex(f);
  const end = Math.min(f.hourly.time.length, start + hours);
  const n = end - start;
  const W = Math.round(width);
  const H = W < 420 ? 170 : 200;
  const every = W < 420 ? 12 : 6;
  const padL = 34;
  const padB = 26;
  const padT = 10;
  const vals = Array.from({ length: n }, (_, k) => f.hourly.precipitation[start + k] ?? 0);
  const max = Math.max(5, Math.ceil(Math.max(...vals)));
  const bw = (W - padL) / n;
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const bars = vals
    .map((v, k) => {
      if (v < 0.1) return '';
      const x = padL + k * bw + 1;
      return `<rect x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(H - padB - y(v)).toFixed(1)}" rx="2" fill="${RAMP[rainStep(v)]}"/>`;
    })
    .join('');
  const labels = vals
    .map((_, k) => {
      const t = new Date(f.hourly.time[start + k] * 1000);
      const hh = Number(new Intl.DateTimeFormat('es-EC', { hour: 'numeric', hour12: false, timeZone: f.timezone }).format(t));
      if (k !== 0 && hh % every !== 0) return '';
      if (k !== 0 && k < 3) return ''; // no encimar con "Ahora"
      const x = padL + k * bw;
      if (x > W - 36) return ''; // no cabe la etiqueta
      const txt =k === 0 ? 'Ahora' : hh === 0 ? fmtDay(t, f.timezone) : `${String(hh).padStart(2, '0')}:00`;
      return `<line class="grid" x1="${x}" x2="${x}" y1="${padT}" y2="${H - padB}"/><text x="${x + 3}" y="${H - 8}">${txt}</text>`;
    })
    .join('');
  const total = vals.reduce((a, b) => a + b, 0);
  return html`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lluvia por hora en las próximas ${n} horas: ${fmtMm(total)} en total, máximo ${fmtMm(Math.max(...vals))} en una hora.">
    ${raw(`<line class="grid" x1="${padL}" x2="${W}" y1="${y(max)}" y2="${y(max)}"/><line class="grid" x1="${padL}" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>
    <text x="0" y="${y(max) + 4}">${max} mm</text><text x="0" y="${y(0)}">0</text>${labels}${bars}`)}
  </svg>`;
}
