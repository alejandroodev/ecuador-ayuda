// Piezas de interfaz reutilizadas por varias pantallas.
import {
  BENEFICIARY_LABELS,
  CATEGORY_LABELS,
  COMMITMENT_STATUS_LABELS,
  DELIVERY_MODE_LABELS,
  DELIVERY_STATUS_LABELS,
  DONATION_STATUS_LABELS,
  NEED_STATUS_LABELS,
  ORG_KIND_LABELS,
  POINT_STATUS_LABELS,
  POINT_TYPE_LABELS,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  TRANSPORT_LABELS,
  UNIT_LABELS,
  URGENCY_LABELS,
  VERIFICATION_LABELS,
} from '../../src/shared/constants';
import { placeLabel } from '../../src/shared/territory';
import { formatDistance } from '../../src/shared/geo';
import { $, busy, fmtNum, html, mount, on, raw, timeAgo, toast, whatsappUrl, copyText, type Html } from './dom';
import { icon, CATEGORY_ICON } from './icons';
import { api, ApiError, type Catalog, type Pub, type PubItem, type Publisher, type Stats } from './api';
import { honeypot, readForm } from './forms';
import { isStaff } from './state';
import { dataSaver } from './saver';

type L = Record<string, string>;
const lbl = (m: L, v: string | null | undefined) => (v ? (m[v] ?? v) : '');

export const catLabel = (c: string) => lbl(CATEGORY_LABELS as L, c);
export const unitLabel = (u: string) => lbl(UNIT_LABELS as L, u);
export const urgencyLabel = (u: string) => lbl(URGENCY_LABELS as L, u);
export const beneficiaryLabel = (b: string) => lbl(BENEFICIARY_LABELS as L, b);
export const deliveryModeLabel = (m: string) => lbl(DELIVERY_MODE_LABELS as L, m);
export const transportLabel = (m: string) => lbl(TRANSPORT_LABELS as L, m);
export const pointTypeLabel = (t: string) => lbl(POINT_TYPE_LABELS as L, t);
export const pointStatusLabel = (s: string) => lbl(POINT_STATUS_LABELS as L, s);
export const orgKindLabel = (k: string) => lbl(ORG_KIND_LABELS as L, k);
export const deliveryStatusLabel = (s: string) => lbl(DELIVERY_STATUS_LABELS as L, s);
export const pubStatusLabel = (kind: 'need' | 'donation', s: string) =>
  kind === 'need' ? lbl(NEED_STATUS_LABELS as L, s) : lbl(DONATION_STATUS_LABELS as L, s);
export const catIcon = (c: string | null | undefined) => icon(CATEGORY_ICON[c ?? ''] ?? 'box');

export const qtyText = (n: number, unit: string) => `${fmtNum(n)} ${unitLabel(unit)}`;
export const placeOf = (p: { province_code: string; canton_code: string; locality?: string | null }) =>
  placeLabel(p.province_code, p.canton_code, p.locality);
export const distanceText = (km: number | null | undefined) => (km === null || km === undefined ? '' : formatDistance(km));

// ---------- Etiquetas ----------
export function urgencyTag(u: string | null | undefined): Html {
  if (!u) return html``;
  return html`<span class="tag urg-${u}">Urgencia ${urgencyLabel(u).toLowerCase()}</span>`;
}

export function verificationTag(v: string): Html {
  if (v === 'verificada') return html`<span class="tag ok" title="Revisada por el equipo de verificación">${icon('check')} Verificada</span>`;
  if (v === 'en_revision') return html`<span class="tag" title="El equipo pidió más información">${icon('clock')} En revisión</span>`;
  if (v === 'rechazada') return html`<span class="tag bad">Rechazada</span>`;
  return html`<span class="tag" title="Aún no la revisa el equipo de verificación">Sin verificar</span>`;
}

const NEED_CLS: L = { abierta: 'blue', parcialmente_cubierta: 'blue', cubierta: 'ok', rechazada: 'bad' };
const DONATION_CLS: L = {
  disponible: 'blue',
  parcialmente_comprometida: 'blue',
  totalmente_comprometida: 'ok',
  parcialmente_entregada: 'blue',
  entregada: 'ok',
};
export function pubStatusTag(kind: 'need' | 'donation', s: string): Html {
  const cls = (kind === 'need' ? NEED_CLS : DONATION_CLS)[s] ?? '';
  return html`<span class="tag ${cls}">${pubStatusLabel(kind, s)}</span>`;
}

const DELIVERY_CLS: L = { recibida: 'ok', recibida_parcial: 'blue', despachada: 'blue', en_transito: 'blue', con_incidencia: 'bad' };
export const deliveryStatusTag = (s: string) => html`<span class="tag ${DELIVERY_CLS[s] ?? ''}">${deliveryStatusLabel(s)}</span>`;

const COMMIT_CLS: L = { aceptado: 'blue', cumplido: 'ok', rechazado: 'bad' };
export const commitmentTag = (s: string) => html`<span class="tag ${COMMIT_CLS[s] ?? ''}">${lbl(COMMITMENT_STATUS_LABELS as L, s)}</span>`;

export const staleTag = () => html`<span class="tag" title="Quien publicó no la confirma hace más de 15 días">${icon('clock')} ¿Sigue vigente?</span>`;

export function publisherText(p: Publisher): Html {
  const check = p.verified ? html` ${icon('check', 'inline-ico')}<span class="sr">(verificada)</span>` : '';
  if (p.kind === 'organization' && p.id) return html`<a href="#/organizacion/${p.id}">${p.name}</a>${check}`;
  if (p.kind === 'community') return html`${p.name}${check}`;
  return html`Una persona${check}`;
}

// ---------- Cantidades ----------
/** Barra de avance de un producto: recibido (lleno), comprometido (claro) y lo que falta. */
export function itemProgress(kind: 'need' | 'donation', it: PubItem): Html {
  // Inventario de un centro, visto por el público: se dice qué hay, no cuánto.
  if (it.qty_hidden) {
    return html`<div class="item"><div class="item-head">
      <span class="item-name">${catIcon(it.category)}<span>${it.label}</span></span>
      <span class="item-qty">Hay disponible</span></div></div>`;
  }
  const total = kind === 'need' ? (it.qty_requested ?? 0) : (it.qty_available ?? 0);
  const done = kind === 'need' ? (it.qty_received ?? 0) : (it.qty_delivered ?? 0);
  const committed = it.qty_committed;
  const open = kind === 'need' ? (it.qty_pending ?? 0) : (it.qty_free ?? 0);
  const pct = (v: number) => (total > 0 ? Math.min(100, (v / total) * 100) : 0);
  const doneWord = kind === 'need' ? 'recibidos' : 'entregados';
  const openWord = kind === 'need' ? 'Faltan' : 'Quedan';
  return html`<div class="item">
    <div class="item-head">
      <span class="item-name">${catIcon(it.category)}<span>${it.label}</span></span>
      <span class="item-qty num">${open > 0 ? html`${openWord} <b>${fmtNum(open)}</b> de ${qtyText(total, it.unit)}` : html`<b>Completo</b> · ${qtyText(total, it.unit)}`}</span>
    </div>
    <div class="meter" aria-hidden="true"><i class="m-done" style="width:${pct(done)}%"></i><i class="m-com" style="width:${pct(committed)}%"></i></div>
    ${done > 0 || committed > 0
      ? html`<span class="item-sub num">${[
          committed > 0 ? `${fmtNum(committed)} comprometidos` : '',
          done > 0 ? `${fmtNum(done)} ${doneWord}` : '',
        ]
          .filter(Boolean)
          .join(' · ')}</span>`
      : ''}
  </div>`;
}

export function itemsSummary(items: PubItem[], max = 3): string {
  const names = items.map((i) => i.label.toLowerCase());
  if (!names.length) return '';
  const head = names.slice(0, max);
  const rest = names.length - head.length;
  const text = rest > 0 ? `${head.join(', ')} y ${rest} más` : head.length > 1 ? `${head.slice(0, -1).join(', ')} y ${head.at(-1)}` : head[0];
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Fila de lista para una necesidad o donación. */
export function pubRow(p: Pub): Html {
  const href = p.kind === 'need' ? `#/necesidad/${p.id}` : `#/donacion/${p.id}`;
  const firstCat = p.items[0]?.category;
  return html`<li><a class="row-link" href="${href}">
    <span class="ico">${catIcon(firstCat)}</span>
    <span class="row-main">
      <span class="row-title">${p.title}</span>
      <span class="row-sub">${itemsSummary(p.items)}</span>
      <span class="row-sub">${[placeOf(p), timeAgo(p.created_at)].filter(Boolean).join(' · ')}</span>
      <span class="row-tags">
        ${p.kind === 'need' ? urgencyTag(p.urgency) : p.inventory ? html`<span class="tag blue">${icon('box')} Centro de acopio</span>` : html`<span class="tag">${deliveryModeLabel(p.delivery_mode ?? '')}</span>`}
        ${p.status !== 'abierta' && p.status !== 'disponible' ? pubStatusTag(p.kind, p.status) : ''}
        ${p.verification_status === 'verificada' ? verificationTag('verificada') : ''}
        ${p.stale ? staleTag() : ''}
      </span>
    </span>
    ${p.distance_km !== null && p.distance_km !== undefined ? html`<span class="row-end num">${distanceText(p.distance_km)}</span>` : ''}
    ${icon('chevron', 'chev')}
  </a></li>`;
}

// ---------- Cómo funciona y qué sigue ----------
type Flow = 'any' | 'need' | 'donation' | 'offer';
const FLOW: Record<Flow, [string, string][]> = {
  any: [
    ['Publicas', 'Lo que falta o lo que puedes dar, con cantidades.'],
    ['Se ponen de acuerdo', 'Quien necesita acepta lo que le sirve.'],
    ['Coordinan la entrega', 'Quién lo lleva, cuándo y dónde.'],
    ['Quien recibe confirma', 'Cuenta lo que llegó. Lo que falte sigue pendiente.'],
  ],
  need: [
    ['Publicas lo que falta', 'Con cantidades y qué tan urgente es.'],
    ['Aceptas lo que te sirve', 'Te avisamos cuando alguien ofrezca ayuda.'],
    ['Coordinan la entrega', 'Quién lo lleva, cuándo y dónde.'],
    ['Confirmas lo que llegó', 'Si llega menos, lo que falta sigue pendiente.'],
  ],
  donation: [
    ['Publicas lo que donas', 'Con cantidades y una foto.'],
    ['Aceptas pedidos', 'Te avisamos cuando alguien lo pida. También puedes ofrecerlo a una necesidad.'],
    ['Coordinan la entrega', 'Quién lo lleva, cuándo y dónde. Avisas cuando sale.'],
    ['Quien recibe confirma', 'Cuenta lo que llegó y la entrega se cierra.'],
  ],
  offer: [
    ['Ofreces lo que puedes dar', 'Eliges qué y cuánto.'],
    ['Quien publicó acepta', 'Te avisamos cuando responda.'],
    ['Coordinan la entrega', 'Quién lo lleva, cuándo y dónde.'],
    ['Quien recibe confirma', 'Cuenta lo que llegó y la entrega se cierra.'],
  ],
};

/** El camino de la ayuda en cuatro pasos; `done` marca cuántos ya se cumplieron. */
export function processSteps(flow: Flow, done = 0): Html {
  return html`<ol class="process">${FLOW[flow].map(([title, text], i) => {
    const state = i < done ? 'done' : i === done && done > 0 ? 'current' : '';
    return html`<li class="${state}" ${state === 'current' ? raw('aria-current="step"') : ''}>
      <span class="process-dot" aria-hidden="true">${i < done ? icon('check') : String(i + 1)}</span>
      <span class="process-text"><b>${title}</b><span>${text}</span>${i < done ? html`<span class="sr"> (hecho)</span>` : ''}</span>
    </li>`;
  })}</ol>`;
}

export interface Todo {
  ico: string;
  title: string;
  text?: string;
  action?: Html;
}

/** "Lo que te toca ahora": las tareas pendientes, cada una con su botón. */
export function todoCard(todos: Todo[], idle: { title: string; text: string; action?: Html }): Html {
  return html`<section class="card next-card" aria-labelledby="h-next">
    <h2 class="sec-title" id="h-next">Lo que te toca ahora</h2>
    ${todos.length
      ? html`<ul class="todo-list">${todos.map(
          (t) => html`<li class="todo"><span class="todo-ico">${icon(t.ico)}</span>
            <span class="todo-main"><b>${t.title}</b>${t.text ? html`<span>${t.text}</span>` : ''}</span>
            ${t.action ? html`<span class="todo-act">${t.action}</span>` : ''}</li>`,
        )}</ul>`
      : html`<div class="todo idle"><span class="todo-ico">${icon('clock')}</span>
          <span class="todo-main"><b>${idle.title}</b><span>${idle.text}</span></span>
          ${idle.action ? html`<span class="todo-act">${idle.action}</span>` : ''}</div>`}
  </section>`;
}

// ---------- Estados ----------
export function emptyState(ico: string, title: string, text: string, action?: Html): Html {
  // El título no es un encabezado: un estado vacío aparece bajo h1 o h2 según la pantalla.
  return html`<div class="empty">${icon(ico)}<p class="empty-title">${title}</p><p>${text}</p>${action ?? ''}</div>`;
}

export function skeletonRows(n = 3): Html {
  return html`<div class="card" aria-busy="true" aria-label="Cargando">${Array.from(
    { length: n },
    () => html`<div class="skel-row">
      <div class="skel" style="width:40px;height:40px;border-radius:12px"></div>
      <div style="flex:1"><div class="skel skel-line" style="width:70%"></div><div class="skel skel-line" style="width:45%"></div></div>
    </div>`,
  )}</div>`;
}

export function errorBox(err: unknown): Html {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const status = err instanceof ApiError ? err.status : 0;
  const title = offline ? 'Sin señal' : status === 404 ? 'No la encontramos' : status === 403 ? 'No tienes acceso' : 'No se pudo cargar';
  const text = offline
    ? 'Aún no hay datos guardados de esta pantalla. Cuando vuelva la señal, toca Reintentar.'
    : err instanceof Error
      ? err.message
      : 'Inténtalo de nuevo.';
  const retry = status === 404 || status === 403 ? '' : html`<div><button class="btn btn-secondary btn-sm" type="button" data-retry>${icon('refresh')} Reintentar</button></div>`;
  return html`<div class="err-box" role="alert"><b>${title}</b><span>${text}</span>${retry}</div>`;
}

/**
 * Carga datos dentro de `el`: esqueleto mientras llega, error con "Reintentar" si falla.
 * `draw` pinta el resultado; devuelve una función para recargar.
 */
export function loadInto<T>(el: HTMLElement, load: () => Promise<T>, draw: (data: T) => void, rows = 3): () => Promise<void> {
  const run = async () => {
    mount(el, skeletonRows(rows));
    try {
      draw(await load());
    } catch (err) {
      mount(el, errorBox(err));
      $('[data-retry]', el)?.addEventListener('click', () => void run(), { once: true });
    }
  };
  void run();
  return run;
}

export function backLink(href: string, label: string): Html {
  return html`<a class="btn btn-ghost btn-sm back" href="${href}">${icon('back')} ${label}</a>`;
}

export function pageHead(title: string, sub?: string | Html, actions?: Html): Html {
  return html`<div class="page-head"><div><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>${actions ?? ''}</div>`;
}

/**
 * Miniatura pública (`?min=1`, ~20 KB); con `link`, al tocarla se abre la foto completa. Con ahorro de
 * datos no se descarga nada hasta que se toca «Ver foto».
 */
export function photoThumb(id: string, alt: string, size: number, opts: { link?: boolean; label?: string } = {}): Html {
  const src = `/api/files/${id}?min=1`;
  if (dataSaver()) {
    return html`<button class="photo-load" type="button" data-photo-src="${src}" data-photo-full="${opts.link ? `/api/files/${id}` : ''}" data-photo-alt="${alt}" aria-label="Ver ${alt.toLowerCase() || 'la foto'}">${icon('camera')}<span>Ver foto</span></button>`;
  }
  const img = html`<img src="${src}" alt="${alt}" width="${size}" height="${size}" loading="lazy" decoding="async" />`;
  return opts.link ? html`<a href="/api/files/${id}" target="_blank" rel="noopener" ${opts.label ? raw(`aria-label="${opts.label.replace(/"/g, '&quot;')}"`) : ''}>${img}</a>` : img;
}

/** Miniaturas de una publicación; la foto completa solo se descarga al abrirla. */
export function photoGallery(ids: string[], alt = 'Foto de la publicación'): Html {
  if (!ids.length) return html``;
  return html`<div class="photos">${ids.map((id, i) => photoThumb(id, `${alt} ${i + 1}`, 132, { link: true }))}</div>`;
}

export function shareRow(url: string, text: string): Html {
  return html`<div class="btn-row">
    <a class="btn btn-wa btn-sm" href="${whatsappUrl(`${text}\n${url}`)}" target="_blank" rel="noopener">${icon('whatsapp')} Compartir por WhatsApp</a>
    <button class="btn btn-secondary btn-sm" type="button" data-copy="${url}">${icon('copy')} Copiar enlace</button>
  </div>`;
}

/** Tarjeta con el enlace secreto de gestión: copiar o enviárselo a uno mismo por WhatsApp. */
export function manageLinkCard(url: string, title: string): Html {
  return html`<section class="card manage-link" aria-labelledby="h-link">
    <h2 class="sec-title" id="h-link">${icon('link')} Guarda tu enlace de gestión</h2>
    <p>Con este enlace respondes, coordinas la entrega y cierras tu publicación. Ya lo guardamos en este teléfono, pero si lo pierdes no podemos recuperarlo.</p>
    <input class="input link-input" readonly value="${url}" aria-label="Enlace de gestión" />
    <div class="btn-row">
      <button class="btn btn-primary btn-sm" type="button" data-copy="${url}">${icon('copy')} Copiar enlace</button>
      <a class="btn btn-wa btn-sm" href="${whatsappUrl(`Mi enlace para gestionar «${title}» en Ecuador Ayuda (no lo compartas):\n${url}`)}" target="_blank" rel="noopener">${icon('whatsapp')} Enviármelo por WhatsApp</a>
    </div>
    <p class="notice">${icon('lock')}<span>Quien tenga este enlace puede gestionar tu publicación: no lo publiques ni lo compartas en grupos.</span></p>
  </section>`;
}

/** Botones [data-copy] dentro de root. */
export function bindCopy(root: HTMLElement) {
  const offs = [
    on(root, 'click', '[data-copy]', async (_e, btn) => {
      const ok = await copyText(btn.dataset.copy ?? '');
      toast(ok ? 'Enlace copiado.' : 'No se pudo copiar. Mantén presionado el enlace para copiarlo.', ok ? 'info' : 'error');
    }),
    on(root, 'focusin', '.link-input', (_e, input) => (input as HTMLInputElement).select()),
  ];
  return () => offs.forEach((o) => o());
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

export const loadCatalog = () => cached('catalog', 10 * 60_000, () => api.get<Catalog>('/catalog'));
export const loadStats = (province = '', force = false) =>
  cached(`stats:${province}`, 60_000, () => api.get<Stats>(`/stats${province ? `?province=${province}` : ''}`), force);
export const invalidate = (...keys: string[]) => keys.forEach((k) => memo.delete(k));

// ---------- Denunciar ----------
export function reportButton(entity: string, id: string, label = 'Denunciar'): Html {
  return html`<button class="btn btn-ghost btn-sm muted-btn" type="button" data-report="${entity}:${id}">${icon('flag')} ${label}</button>`;
}

export function bindReport(root: HTMLElement) {
  return on(root, 'click', '[data-report]', (_e, btn) => {
    const [entity, id] = (btn.dataset.report ?? '').split(':');
    openReport(entity, id);
  });
}

export function openReport(entity: string, id: string) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.setAttribute('aria-labelledby', 'rep-title');
  mount(
    dlg,
    html`<form class="sheet-in form" method="dialog">
      <div class="sheet-head"><h2 id="rep-title">Denunciar</h2>
        <button class="btn btn-ghost btn-sm" type="button" data-close aria-label="Cerrar">${icon('x')}</button></div>
      <p class="muted small">El equipo de verificación revisa cada denuncia. No mostramos quién denunció.</p>
      <fieldset><legend>¿Qué pasa?</legend>
        <div class="stack-tight">${REPORT_REASONS.map(
          (r, i) => html`<label class="check"><input type="radio" name="reason" value="${r}" ${i === 0 ? 'checked' : ''} required /> ${REPORT_REASON_LABELS[r]}</label>`,
        )}</div>
      </fieldset>
      <div class="field"><label for="rep-details">Detalles (opcional)</label>
        <textarea class="textarea" id="rep-details" name="details" maxlength="1000"></textarea></div>
      ${honeypot()}
      <div class="btn-row"><button class="btn btn-primary" type="submit">Enviar denuncia</button>
        <button class="btn btn-secondary" type="button" data-close>Cancelar</button></div>
    </form>`,
  );
  document.body.appendChild(dlg);
  const close = () => {
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-close]') || e.target === dlg) close();
  });
  dlg.addEventListener('cancel', () => dlg.remove());
  const form = $<HTMLFormElement>('form', dlg)!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    try {
      await api.post('/reports', { entity_type: entity, entity_id: id, reason: v.reason, details: v.details || undefined, website: v.website });
      close();
      toast('Gracias. El equipo revisará la denuncia.');
    } catch (err) {
      toast((err as Error).message, 'error');
      busy(btn, false);
    }
  });
  dlg.showModal();
}

// ---------- Diálogo de confirmación con texto opcional ----------
/**
 * Pide confirmación (y, si se indica, un texto como el motivo). Devuelve el texto,
 * '' si se confirmó sin texto, o null si se canceló.
 */
export function askDialog(opts: { title: string; text?: string; field?: string; required?: boolean; confirm: string; danger?: boolean }): Promise<string | null> {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet';
    dlg.setAttribute('aria-labelledby', 'ask-title');
    mount(
      dlg,
      html`<form class="sheet-in form" method="dialog">
        <div class="sheet-head"><h2 id="ask-title">${opts.title}</h2></div>
        ${opts.text ? html`<p class="muted">${opts.text}</p>` : ''}
        ${opts.field
          ? html`<div class="field"><label for="ask-text">${opts.field}</label>
              <textarea class="textarea" id="ask-text" name="text" maxlength="300" ${opts.required ? 'required' : ''}></textarea></div>`
          : ''}
        <div class="btn-row"><button class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" type="submit">${opts.confirm}</button>
          <button class="btn btn-secondary" type="button" data-cancel>Volver</button></div>
      </form>`,
    );
    document.body.appendChild(dlg);
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-cancel]') || e.target === dlg) finish(null);
    });
    dlg.addEventListener('cancel', () => finish(null));
    $<HTMLFormElement>('form', dlg)!.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(($<HTMLTextAreaElement>('textarea', dlg)?.value ?? '').trim());
    });
    dlg.showModal();
  });
}

// ---------- Verificación (solo el equipo) ----------
export function verifyPanel(entity: 'need' | 'donation' | 'organization', id: string, current: string): Html {
  if (!isStaff()) return html``;
  return html`<details class="card" data-verify="${entity}:${id}">
    <summary>${icon('shield')} Verificación <span class="muted small">· ${lbl(VERIFICATION_LABELS as L, current)}</span></summary>
    <form class="form" data-verify-form>
      <fieldset><legend>Resultado de la revisión</legend>
        <div class="choices">
          <label class="choice"><input type="radio" name="status" value="verificada" required /><span>Verificar</span></label>
          <label class="choice"><input type="radio" name="status" value="en_revision" /><span>Pedir más información</span></label>
          <label class="choice"><input type="radio" name="status" value="rechazada" /><span>Rechazar</span></label>
        </div>
      </fieldset>
      <div class="field"><label>Motivo o información que falta <span class="hint">(obligatorio al pedir información o rechazar)</span>
        <textarea class="textarea" name="reason" maxlength="500"></textarea></label></div>
      <div><button class="btn btn-primary btn-sm" type="submit">Guardar revisión</button></div>
      <div data-verify-history class="small muted"></div>
    </form>
  </details>`;
}

export function bindVerify(root: HTMLElement, onDone: () => void) {
  const offs = [
    on<SubmitEvent>(root, 'submit', '[data-verify-form]', async (e, form) => {
      e.preventDefault();
      const [entity, id] = (form.closest<HTMLElement>('[data-verify]')!.dataset.verify ?? '').split(':');
      const v = readForm(form as HTMLFormElement);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        await api.post('/verifications', { entity_type: entity, entity_id: id, status: v.status, reason: v.reason || undefined });
        toast('Revisión guardada.');
        onDone();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        busy(btn, false);
      }
    }),
  ];
  // Historial al abrir.
  const details = $<HTMLDetailsElement>('[data-verify]', root);
  if (details) {
    details.addEventListener(
      'toggle',
      async () => {
        if (!details.open) return;
        const [entity, id] = (details.dataset.verify ?? '').split(':');
        const box = $('[data-verify-history]', details)!;
        try {
          const r = await api.get<{ items: { status: string; reason: string; created_at: string; reviewer: string | null }[] }>(
            `/verifications/history?entity_type=${entity}&entity_id=${id}`,
          );
          mount(
            box,
            r.items.length
              ? html`<b>Historial</b><ul class="plain">${r.items.map(
                  (h) => html`<li>${lbl(VERIFICATION_LABELS as L, h.status)} · ${h.reviewer ?? 'Equipo'} · ${timeAgo(h.created_at)}${h.reason ? html` — ${h.reason}` : ''}</li>`,
                )}</ul>`
              : html`Sin revisiones anteriores.`,
          );
        } catch {
          box.textContent = '';
        }
      },
      { once: true },
    );
  }
  return () => offs.forEach((o) => o());
}
