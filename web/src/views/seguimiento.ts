// Seguimiento público de una entrega por su código (ENT-XXXXXX). No muestra datos personales.
import { DELIVERY_STATUS_LABELS, type DeliveryStatus } from '../../../src/shared/constants';
import { html, mount, on, $, busy, fmtDateTime, timeAgo, whatsappUrl, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type Tracking } from '../api';
import { navigate, type View } from '../router';
import { backLink, catLabel, deliveryStatusTag, errorBox } from '../components';

const normalizeCode = (v: string) => {
  const s = v.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const body = s.startsWith('ENT') ? s.slice(3) : s;
  return body ? `ENT-${body}` : '';
};

function codeForm(value = ''): Html {
  return html`<form class="form" data-code-form novalidate>
    <div class="field"><label for="f-code">Código de entrega</label>
      <input class="input code-input num" id="f-code" name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false"
        placeholder="ENT-XXXXXX" value="${value}" maxlength="14" />
      <span class="hint">Lo recibes del coordinador cuando se registra la entrega.</span></div>
    <button class="btn btn-primary btn-block" type="submit">${icon('search')} Buscar entrega</button>
  </form>`;
}

/** Nombres para quien sigue la entrega: los mismos del indicador de pasos ("Registrada", no "Pendiente"). */
const PUBLIC_STATUS: Record<string, string> = {
  pendiente: 'Registrada',
  en_camino: 'En camino',
  entregado: 'Entregada',
  cancelado: 'Cancelada',
};
const statusName = (s: string) => PUBLIC_STATUS[s] ?? DELIVERY_STATUS_LABELS[s as DeliveryStatus] ?? s;

function steps(status: string): Html {
  const order = ['pendiente', 'en_camino', 'entregado'];
  const idx = order.indexOf(status);
  if (status === 'cancelado') {
    return html`<div class="steps" aria-label="Entrega cancelada"><div class="step cancel done"><i></i>Cancelada</div></div>`;
  }
  const names = ['Registrada', 'En camino', 'Entregada'];
  return html`<div class="steps" role="img" aria-label="Paso ${idx + 1} de 3: ${names[idx] ?? ''}">${names.map(
    (n, i) => html`<div class="step ${i <= idx ? 'done' : ''}"><i></i>${n}</div>`,
  )}</div>`;
}

function trackingCard(t: Tracking): Html {
  const what = t.description || t.offer_title || t.request_title || 'Entrega de ayuda';
  const facts: [string, string | null][] = [
    ['Tipo de ayuda', t.request_category ? catLabel(t.request_category) : null],
    ['Para la zona', t.request_zone],
    ['Pedido', t.request_title && t.request_title !== what ? t.request_title : null],
    ['Donación', t.offer_title && t.offer_title !== what ? t.offer_title : null],
    ['Punto', t.point_name ? [t.point_name, t.point_address].filter(Boolean).join(' · ') : null],
    ['Responsable', t.responsible || null],
  ];
  const share = `Seguimiento de la entrega ${t.code}: ${statusName(t.status)}. ${location.origin}/#/seguimiento/${t.code}`;
  return html`<section class="card" aria-labelledby="h-code">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
        <div><span class="small muted">Entrega</span><h1 id="h-code" class="num" style="font-size:26px;letter-spacing:0.04em">${t.code}</h1></div>
        ${deliveryStatusTag(t.status, statusName(t.status))}
      </div>
      <p style="font-size:17px;font-weight:600;margin-top:8px">${what}</p>
      ${steps(t.status)}
      <p class="small muted">Actualizado ${timeAgo(t.updated_at)}</p>
    </section>
    <div class="cols">
      <section class="card" aria-labelledby="h-hist">
        <h2 class="sec-title" id="h-hist">Historial</h2>
        <ol class="timeline">${[...t.events].reverse().map(
          (e) => html`<li><div><b>${statusName(e.status)}</b>
            ${e.note ? html`<span>${e.note}</span><br />` : ''}<span class="small muted num">${fmtDateTime(e.created_at)}</span></div></li>`,
        )}</ol>
      </section>
      <section class="card" aria-labelledby="h-det">
        <h2 class="sec-title" id="h-det">Detalles</h2>
        <dl class="facts">${facts
          .filter(([, v]) => v)
          .map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
        <div class="btn-row" style="margin-top:14px">
          <a class="btn btn-wa btn-sm" href="${whatsappUrl(share)}" target="_blank" rel="noopener">${icon('share')} Compartir por WhatsApp</a>
          <button class="btn btn-secondary btn-sm" type="button" data-refresh>${icon('refresh')} Actualizar</button>
        </div>
      </section>
    </div>`;
}

export const seguimientoView: View = ({ root, params }) => {
  const code = params.code ? normalizeCode(params.code) : '';

  const load = async () => {
    if (!code) return;
    const box = $('[data-result]', root)!;
    try {
      const t = await api.get<Tracking>(`/track/${encodeURIComponent(code)}`);
      mount(box, trackingCard(t));
    } catch (err) {
      mount(
        box,
        err instanceof ApiError && err.status === 404
          ? html`<div class="card empty">${icon('search')}<h3>No encontramos esa entrega</h3><p>Revisa el código (por ejemplo ENT-7K3Q9P). Si el problema sigue, pregunta al coordinador que te lo dio.</p></div>`
          : errorBox((err as Error).message),
      );
    }
  };

  mount(
    root,
    code
      ? html`${backLink('#/seguimiento', 'Otro código')}
          <div data-result class="view"><div class="card" aria-busy="true"><div class="skel skel-line" style="width:40%"></div><div class="skel" style="height:32px;width:60%;margin:8px 0"></div><div class="skel skel-line"></div></div></div>`
      : html`<div class="page-head"><div><h1>Seguir una entrega</h1><p>Escribe el código para ver en qué estado está la ayuda.</p></div></div>
          <div class="cols"><div class="card">${codeForm()}</div>
            <div class="card"><h2 class="sec-title">¿Cómo funciona?</h2>
              <ul class="advice">
                <li>${icon('check')}<span>Un coordinador registra la entrega y te da un código.</span></li>
                <li>${icon('truck')}<span>Aquí verás cuándo sale y cuándo llega, sin datos personales.</span></li>
                <li>${icon('share')}<span>Puedes compartir el enlace con tu familia o con quien donó.</span></li>
              </ul></div></div>`,
  );
  void load();

  const offs = [
    on(root, 'submit', '[data-code-form]', (e, form) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('input[name=code]', form)!;
      const c = normalizeCode(input.value);
      if (c.length < 8) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      busy($<HTMLButtonElement>('button[type=submit]', form));
      navigate(`/seguimiento/${c}`);
    }),
    on(root, 'click', '[data-refresh], [data-retry]', () => void load()),
  ];
  return () => offs.forEach((off) => off());
};
