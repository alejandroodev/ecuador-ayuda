// Donar: lo más urgente, centros de acopio, donaciones ofrecidas y formulario para ofrecer.
import { CATEGORIES } from '../../../src/shared/constants';
import { html, mount, on, listen, $, busy, timeAgo, localToIso, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type HelpRequest, type Offer } from '../api';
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
  loadPoints,
  offerStatusTag,
  pointRow,
  skeletonRows,
  urgencyTag,
  verifiedTag,
} from '../components';
import { choiceGroup, honeypot, initialLocation, locationField, mountTurnstile, optNumber, readForm, showFormError } from '../forms';
import { sortByNeed } from './pedidos';

function urgentRow(r: HelpRequest): Html {
  const km = distanceTo(r.lat, r.lng);
  return html`<li><a class="row-link" href="#/donar/nuevo?pedido=${r.id}">
    <span class="ico">${catIcon(r.category)}</span>
    <span class="row-main">
      <span class="row-title">${r.title}</span>
      <span class="row-sub">${[r.zone, distanceText(km), r.people_count ? `${r.people_count} personas` : ''].filter(Boolean).join(' · ')}</span>
    </span>
    <span class="row-end">${urgencyTag(r.urgency)}<b style="color:var(--accent-text)">Donar</b></span>
  </a></li>`;
}

function offerRow(o: Offer): Html {
  return html`<li class="row-item">
    <span class="ico">${catIcon(o.category)}</span>
    <span class="row-main">
      <span class="row-title">${o.title}</span>
      <span class="row-sub">${[o.quantity, o.zone, timeAgo(o.created_at)].filter(Boolean).join(' · ')}</span>
      <span class="row-tags">${verifiedTag(o.verified)} ${offerStatusTag(o.status)}</span>
    </span>
  </li>`;
}

export const donarView: View = ({ root }) => {
  mount(
    root,
    html`<div class="page-head">
        <div><h1>Quiero donar</h1><p>Mira lo que se necesita cerca de ti y ofrece lo que puedas. Un coordinador te llamará para organizar la entrega.</p></div>
        <a class="btn btn-primary" href="#/donar/nuevo">${icon('heart')} Ofrecer una donación</a>
      </div>
      <div class="cols">
        <section class="stack" aria-labelledby="t-urg">
          <div class="card flush">
            <h2 class="sec-title" id="t-urg">Lo más urgente <a href="#/pedidos">Ver todos</a></h2>
            <div data-urgent>${skeletonRows(3)}</div>
          </div>
          <div class="card flush">
            <h2 class="sec-title">Donaciones ofrecidas</h2>
            <div data-offers>${skeletonRows(2)}</div>
          </div>
        </section>
        <section class="stack" aria-labelledby="t-acopio">
          <div class="card flush">
            <h2 class="sec-title" id="t-acopio">Dónde dejar donaciones <a href="#/mapa">Mapa</a></h2>
            <div data-points>${skeletonRows(2)}</div>
          </div>
          <div class="card">
            <h2 class="sec-title">Antes de donar</h2>
            <ul class="advice">
              <li>${icon('check')}<span>Lo que más se pide en emergencias: <b>agua embotellada, alimentos no perecibles, artículos de higiene y frazadas</b>.</span></li>
              <li>${icon('check')}<span>Revisa que los alimentos y medicinas no estén caducados.</span></li>
              <li>${icon('check')}<span>Ropa limpia y en buen estado, separada por talla si puedes.</span></li>
              <li>${icon('check')}<span>No entregues dinero a personas que no puedas verificar.</span></li>
            </ul>
          </div>
        </section>
      </div>`,
  );

  const loadUrgent = async () => {
    const box = $('[data-urgent]', root)!;
    try {
      const items = sortByNeed((await api.get<{ items: HelpRequest[] }>('/requests?status=abierto')).items).slice(0, 6);
      mount(
        box,
        items.length
          ? html`<ul class="rows">${items.map(urgentRow)}</ul>`
          : emptyState('check', 'No hay pedidos abiertos', 'Por ahora no hay pedidos sin atender. Puedes dejar tu oferta y te avisaremos.'),
      );
    } catch (err) {
      mount(box, html`<div class="pad">${errorBox((err as Error).message)}</div>`);
    }
  };

  const loadOffers = async () => {
    const box = $('[data-offers]', root)!;
    try {
      const items = (await api.get<{ items: Offer[] }>('/offers')).items.slice(0, 8);
      mount(
        box,
        items.length
          ? html`<ul class="rows">${items.map(offerRow)}</ul>`
          : emptyState('heart', 'Aún no hay donaciones ofrecidas', 'Sé el primero: cuéntanos qué puedes donar.'),
      );
    } catch (err) {
      mount(box, html`<div class="pad">${errorBox((err as Error).message)}</div>`);
    }
  };

  const loadAcopio = async () => {
    const box = $('[data-points]', root)!;
    try {
      const pts = (await loadPoints()).filter((p) => p.type === 'acopio' || p.type === 'reparto');
      const withKm = pts.map((p) => ({ p, km: distanceTo(p.lat, p.lng) })).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
      mount(
        box,
        withKm.length
          ? html`<ul class="rows">${withKm.slice(0, 5).map(({ p, km }) => pointRow(p, km))}</ul>
              ${withKm[0].p.needs ? html`<p class="hint" style="padding:0 16px 14px">Necesitan en ${withKm[0].p.name}: ${withKm[0].p.needs}</p>` : ''}`
          : emptyState('box', 'Aún no hay centros de acopio', 'Cuando los coordinadores registren uno, aparecerá aquí y en el mapa.'),
      );
    } catch (err) {
      mount(box, html`<div class="pad">${errorBox((err as Error).message)}</div>`);
    }
  };

  const all = () => Promise.all([loadUrgent(), loadOffers(), loadAcopio()]);
  void all();
  const off = on(root, 'click', '[data-retry]', () => void all());
  return off;
};

export const nuevaDonacionView: View = async ({ root, query }) => {
  const pedidoId = query.get('pedido');
  let pedido: HelpRequest | null = null;
  if (pedidoId) {
    mount(root, skeletonRows(2));
    try {
      pedido = await api.get<HelpRequest>(`/requests/${encodeURIComponent(pedidoId)}`);
    } catch {
      pedido = null;
    }
  }

  mount(
    root,
    html`${backLink('#/donar', 'Donar')}
    <div class="page-head"><div><h1>Ofrecer una donación</h1><p>Cuéntanos qué puedes donar. Un coordinador te llamará para acordar dónde y cuándo entregarla.</p></div></div>
    ${pedido
      ? html`<div class="card" style="display:flex;gap:12px;align-items:center">
          <span class="ico">${catIcon(pedido.category)}</span>
          <div style="flex:1;min-width:0"><span class="small muted">Vas a donar para este pedido</span>
            <div class="row-title">${pedido.title}</div>
            <div class="row-sub">${[pedido.zone, pedido.quantity].filter(Boolean).join(' · ')}</div></div>
          ${urgencyTag(pedido.urgency)}
        </div>`
      : ''}
    <div class="cols"><div class="card">
      <form class="form" novalidate data-form>
        ${choiceGroup('category', '¿Qué tipo de donación es?', CATEGORIES.map((c) => ({ value: c, label: catLabel(c), icon: catIcon(c) })), pedido?.category)}
        <div class="field"><label for="f-title">¿Qué puedes donar?</label>
          <input class="input" id="f-title" name="title" required minlength="3" maxlength="120" placeholder="Ej.: 10 bidones de agua de 20 litros" /></div>
        <div class="two">
          <div class="field"><label for="f-qty">Cantidad</label><input class="input" id="f-qty" name="quantity" maxlength="120" placeholder="Ej.: 10 unidades" /></div>
          <div class="field"><label for="f-until">Disponible hasta (opcional)</label><input class="input num" id="f-until" name="available_until" type="datetime-local" /></div>
        </div>
        <div class="field"><label for="f-zone">¿Desde qué sector o ciudad?</label>
          <input class="input" id="f-zone" name="zone" required minlength="2" maxlength="120" placeholder="Ej.: Norte de Quito, La Carolina" value="${state.location?.name ?? ''}" /></div>
        <div data-loc></div>
        <div class="field"><label for="f-desc">Detalles (opcional)</label>
          <textarea class="textarea" id="f-desc" name="description" maxlength="1000" placeholder="Ej.: Puedo llevarlo en mi camioneta el sábado por la mañana."></textarea></div>
        <div class="privacy">${icon('lock')}<span>Tu nombre y teléfono <b>solo los ven los coordinadores</b>, para coordinar la entrega.</span></div>
        <div class="two">
          <div class="field"><label for="f-name">Tu nombre o el de tu organización</label><input class="input" id="f-name" name="donor_name" required minlength="2" maxlength="80" autocomplete="name" /></div>
          <div class="field"><label for="f-phone">Teléfono o WhatsApp</label><input class="input num" id="f-phone" name="donor_phone" type="tel" required inputmode="tel" autocomplete="tel" placeholder="09XX XXX XXX" /></div>
        </div>
        ${honeypot()}
        <div data-turnstile></div>
        <button class="btn btn-primary btn-block" type="submit">Ofrecer donación</button>
      </form>
    </div></div>`,
  );

  const form = $<HTMLFormElement>('[data-form]', root)!;
  const destroyLoc = locationField($('[data-loc]', root)!, {
    label: 'Ubicación para recoger (opcional)',
    hint: 'Ayuda a asignar tu donación a un pedido o centro cercano. En público solo se muestra la zona.',
    ...initialLocation(),
  });
  const getToken = await mountTurnstile($('[data-turnstile]', root)!);

  const off = listen(form, 'submit', async (e) => {
    e.preventDefault();
    const v = readForm(form);
    if (!v.category) return showFormError(form, 'Elige el tipo de donación.');
    if (!form.reportValidity()) return;
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    showFormError(form, null);
    try {
      await api.post('/offers', {
        category: v.category,
        title: v.title,
        quantity: v.quantity,
        available_until: localToIso(v.available_until),
        zone: v.zone,
        lat: optNumber(v.lat),
        lng: optNumber(v.lng),
        description: v.description,
        donor_name: v.donor_name,
        donor_phone: v.donor_phone,
        request_id: pedido?.id ?? null,
        website: v.website,
        turnstileToken: getToken(),
      });
      invalidate('stats');
      mount(
        root,
        html`<div class="card success" role="status">
          <span class="ok-mark">${icon('check')}</span>
          <h2>¡Gracias por donar!</h2>
          <p>Un coordinador te llamará al <b class="num">${v.donor_phone}</b> para acordar la entrega${pedido ? html` para "${pedido.title}"` : ''}.</p>
          <p class="small muted">Cuando la entrega esté en camino recibirás un código (ENT-…) para seguirla.</p>
          <div class="btn-row" style="justify-content:center"><a class="btn btn-primary" href="#/donar">Volver a Donar</a><a class="btn btn-secondary" href="#/mapa">Ver centros de acopio</a></div>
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
