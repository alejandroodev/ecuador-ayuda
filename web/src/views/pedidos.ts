// Pedidos de ayuda: lista pública (sin datos de contacto) y formulario para pedir ayuda.
import { CATEGORIES, URGENCIES, URGENCY_LABELS } from '../../../src/shared/constants';
import { html, mount, on, listen, $, busy, timeAgo, whatsappUrl, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type HelpRequest } from '../api';
import type { View } from '../router';
import { state } from '../state';
import {
  backLink,
  catIcon,
  catLabel,
  distanceText,
  distanceTo,
  emptyState,
  errorBox,
  invalidate,
  requestStatusTag,
  skeletonRows,
  urgencyTag,
  verifiedTag,
} from '../components';
import { choiceGroup, honeypot, initialLocation, locationField, mountTurnstile, optNumber, readForm, showFormError } from '../forms';

/** Primero lo más urgente; a igual urgencia, lo más cercano y luego lo más antiguo (ya viene por fecha). */
export function sortByNeed(items: HelpRequest[]): HelpRequest[] {
  const rank = (u: string) => URGENCIES.indexOf(u as (typeof URGENCIES)[number]);
  const far = (r: HelpRequest) => distanceTo(r.lat, r.lng) ?? Number.POSITIVE_INFINITY;
  return [...items].sort((a, b) => rank(b.urgency) - rank(a.urgency) || (state.location ? far(a) - far(b) : 0));
}

export function requestDetails(r: HelpRequest): Html {
  const share = `Pedido de ayuda: ${r.title} (${r.zone}). ¿Puedes ayudar? ${location.origin}/#/pedidos?id=${r.id}`;
  return html`<div class="expand">
    ${r.description ? html`<p class="prose">${r.description}</p>` : ''}
    <div class="contact">
      ${r.quantity ? html`<span>Cantidad: <b>${r.quantity}</b></span>` : ''}
      ${r.people_count ? html`<span><b>${r.people_count}</b> personas</span>` : ''}
      <span>${catLabel(r.category)}</span>
    </div>
    <div class="btn-row">
      ${r.status === 'abierto' || r.status === 'en_proceso'
        ? html`<a class="btn btn-primary btn-sm" href="#/donar/nuevo?pedido=${r.id}">${icon('heart')} Donar para este pedido</a>`
        : ''}
      <a class="btn btn-wa btn-sm" href="${whatsappUrl(share)}" target="_blank" rel="noopener">${icon('share')} Compartir por WhatsApp</a>
      ${r.lat !== null ? html`<a class="btn btn-ghost btn-sm" href="#/mapa?pedido=${r.id}">${icon('map')} Ver zona</a>` : ''}
    </div>
  </div>`;
}

export function requestRow(r: HelpRequest, open: boolean): Html {
  const km = distanceTo(r.lat, r.lng);
  return html`<li data-id="${r.id}">
    <button class="row-link" type="button" aria-expanded="${open}" data-toggle="${r.id}">
      <span class="ico">${catIcon(r.category)}</span>
      <span class="row-main">
        <span class="row-title">${r.title}</span>
        <span class="row-sub">${[r.zone, distanceText(km), timeAgo(r.created_at)].filter(Boolean).join(' · ')}</span>
        <span class="row-tags">${verifiedTag(r.verified)} ${r.status !== 'abierto' ? requestStatusTag(r.status) : ''}</span>
      </span>
      <span class="row-end">${r.urgency !== 'baja' ? urgencyTag(r.urgency) : ''}</span>
    </button>
    ${open ? requestDetails(r) : ''}
  </li>`;
}

export const pedidosView: View = ({ root, query }) => {
  let items: HelpRequest[] = [];
  let openId = query.get('id');
  const filters = { category: '', urgency: '', status: '' };

  mount(
    root,
    html`<div class="page-head">
        <div><h1>Pedidos de ayuda</h1><p>Lo que necesitan las familias y zonas afectadas. Los teléfonos solo los ven los coordinadores.</p></div>
        <a class="btn btn-primary" href="#/pedidos/nuevo">${icon('plus')} Pedir ayuda</a>
      </div>
      <div class="filters" role="group" aria-label="Filtrar pedidos">
        <select class="select" data-f="category" aria-label="Tipo de ayuda"><option value="">Todo tipo</option>${CATEGORIES.map((c) => html`<option value="${c}">${catLabel(c)}</option>`)}</select>
        <select class="select" data-f="urgency" aria-label="Urgencia"><option value="">Toda urgencia</option>${URGENCIES.map((u) => html`<option value="${u}">${URGENCY_LABELS[u]}</option>`)}</select>
        <select class="select" data-f="status" aria-label="Estado"><option value="">Abiertos y en proceso</option><option value="atendido">Atendidos</option></select>
      </div>
      <div data-list>${skeletonRows(4)}</div>`,
  );

  const draw = () => {
    const box = $('[data-list]', root)!;
    if (!items.length) {
      mount(
        box,
        html`<div class="card">${emptyState(
          'users',
          filters.category || filters.urgency || filters.status ? 'No hay pedidos con esos filtros' : 'No hay pedidos abiertos',
          'Si tú o tu familia necesitan ayuda, publica un pedido: un coordinador lo revisará.',
          html`<a class="btn btn-primary" href="#/pedidos/nuevo">Pedir ayuda</a>`,
        )}</div>`,
      );
      return;
    }
    const sorted = sortByNeed(items);
    mount(box, html`<div class="card flush"><ul class="rows">${sorted.map((r) => requestRow(r, r.id === openId))}</ul></div>
      <p class="hint" style="margin-top:8px">${items.length} ${items.length === 1 ? 'pedido' : 'pedidos'}. "Sin verificar" significa que un coordinador aún no lo revisa.</p>`);
    if (openId) $(`[data-id="${openId}"]`, root)?.scrollIntoView({ block: 'center' });
  };

  const load = async () => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    try {
      items = (await api.get<{ items: HelpRequest[] }>(`/requests?${qs}`)).items;
      draw();
    } catch (err) {
      mount($('[data-list]', root)!, errorBox((err as Error).message));
    }
  };
  void load();

  const offs = [
    on(root, 'change', '[data-f]', (_e, el) => {
      filters[(el as HTMLSelectElement).dataset.f as keyof typeof filters] = (el as HTMLSelectElement).value;
      mount($('[data-list]', root)!, skeletonRows(3));
      void load();
    }),
    on(root, 'click', '[data-toggle]', (_e, el) => {
      openId = openId === el.dataset.toggle ? null : el.dataset.toggle!;
      draw();
    }),
    on(root, 'click', '[data-retry]', () => void load()),
  ];
  return () => offs.forEach((off) => off());
};

export const nuevoPedidoView: View = async ({ root }) => {
  mount(
    root,
    html`${backLink('#/pedidos', 'Pedidos')}
    <div class="page-head"><div><h1>Pedir ayuda</h1><p>Cuéntanos qué necesitas. Un coordinador revisará tu pedido y te contactará.</p></div></div>
    <div class="cols"><div class="card">
      <form class="form" novalidate data-form>
        ${choiceGroup('category', '¿Qué tipo de ayuda necesitas?', CATEGORIES.map((c) => ({ value: c, label: catLabel(c), icon: catIcon(c) })))}
        <div class="field"><label for="f-title">¿Qué necesitas exactamente?</label>
          <input class="input" id="f-title" name="title" required minlength="3" maxlength="120" placeholder="Ej.: Agua potable para 4 familias" /></div>
        <div class="two">
          <div class="field"><label for="f-qty">Cantidad aproximada</label><input class="input" id="f-qty" name="quantity" maxlength="120" placeholder="Ej.: 20 bidones" /></div>
          <div class="field"><label for="f-people">¿Cuántas personas?</label><input class="input num" id="f-people" name="people_count" type="number" inputmode="numeric" min="1" max="100000" /></div>
        </div>
        ${choiceGroup('urgency', '¿Qué tan urgente es?', URGENCIES.map((u) => ({ value: u, label: URGENCY_LABELS[u] })), 'media')}
        <div class="field"><label for="f-zone">Barrio, sector o comunidad</label>
          <input class="input" id="f-zone" name="zone" required minlength="2" maxlength="120" placeholder="Ej.: Cooperativa Nueva Prosperina, Bloque 3" />
          <span class="hint">No escribas tu dirección exacta: el coordinador te la pedirá por teléfono.</span></div>
        <div data-loc></div>
        <div class="field"><label for="f-desc">Detalles (opcional)</label>
          <textarea class="textarea" id="f-desc" name="description" maxlength="1000" placeholder="Ej.: Hay dos niños pequeños y una persona mayor. El agua entró a la casa."></textarea></div>
        <div class="privacy">${icon('lock')}<span>Tu nombre y teléfono <b>solo los ven los coordinadores</b>. En la lista pública aparece el pedido sin tus datos.</span></div>
        <div class="two">
          <div class="field"><label for="f-name">Tu nombre</label><input class="input" id="f-name" name="contact_name" required minlength="2" maxlength="80" autocomplete="name" /></div>
          <div class="field"><label for="f-phone">Teléfono o WhatsApp</label><input class="input num" id="f-phone" name="contact_phone" type="tel" required inputmode="tel" autocomplete="tel" placeholder="09XX XXX XXX" /></div>
        </div>
        ${honeypot()}
        <div data-turnstile></div>
        <button class="btn btn-primary btn-block" type="submit">Enviar pedido</button>
        <p class="notice">${icon('phone')}<span>Si tu vida corre peligro ahora, llama al <a href="tel:${state.config.emergencyPhone}"><b>${state.config.emergencyPhone}</b></a>.</span></p>
      </form>
    </div></div>`,
  );

  const form = $<HTMLFormElement>('[data-form]', root)!;
  const destroyLoc = locationField($('[data-loc]', root)!, {
    label: 'Ubicación aproximada (opcional)',
    hint: 'Ayuda a encontrar donaciones y albergues cercanos. En público solo se muestra la zona, nunca el punto exacto.',
    ...initialLocation(),
  });
  const getToken = await mountTurnstile($('[data-turnstile]', root)!);

  const off = listen(form, 'submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    if (!v.category) return showFormError(form, 'Elige el tipo de ayuda que necesitas.');
    if (!form.reportValidity()) return;
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    showFormError(form, null);
    try {
      await api.post('/requests', {
        category: v.category,
        title: v.title,
        quantity: v.quantity,
        people_count: optNumber(v.people_count),
        urgency: v.urgency || 'media',
        zone: v.zone,
        lat: optNumber(v.lat),
        lng: optNumber(v.lng),
        description: v.description,
        contact_name: v.contact_name,
        contact_phone: v.contact_phone,
        website: v.website,
        turnstileToken: getToken(),
      });
      invalidate('stats');
      mount(
        root,
        html`<div class="card success" role="status">
          <span class="ok-mark">${icon('check')}</span>
          <h2>Recibimos tu pedido</h2>
          <p>Un coordinador lo revisará y te llamará al <b class="num">${v.contact_phone}</b>. Mientras tanto aparece en la lista como "Sin verificar".</p>
          <p class="small muted">Si te dan un código de entrega (ENT-…), puedes seguirlo en "Seguir una entrega".</p>
          <div class="btn-row" style="justify-content:center"><a class="btn btn-primary" href="#/pedidos">Ver pedidos</a><a class="btn btn-secondary" href="#/">Volver al inicio</a></div>
        </div>`,
      );
    } catch (err) {
      showFormError(form, err instanceof ApiError ? err.message : 'No se pudo enviar. Inténtalo de nuevo.');
      busy(btn, false);
    }
  });
  return () => {
    off();
    destroyLoc();
  };
};
