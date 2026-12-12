// Panel de coordinación: acceso, verificación de pedidos y donaciones, y entregas.
import {
  DELIVERY_STATUSES,
  DELIVERY_STATUS_LABELS,
  OFFER_STATUSES,
  OFFER_STATUS_LABELS,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  ROLE_LABELS,
  URGENCY_LABELS,
  type DeliveryStatus,
  type Urgency,
} from '../../../src/shared/constants';
import { html, mount, on, listen, $, $$, busy, toast, timeAgo, whatsappUrl, whatsappTo, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type Delivery, type HelpRequest, type Offer, type Point, type SessionUser } from '../api';
import { navigate, type View } from '../router';
import { setUser, state } from '../state';
import {
  catIcon,
  catLabel,
  deliveryStatusTag,
  emptyState,
  errorBox,
  invalidate,
  offerStatusTag,
  requestStatusTag,
  skeletonRows,
  urgencyTag,
  verifiedTag,
} from '../components';
import { readForm, showFormError } from '../forms';
import { alertsTab, pointsTab, usersTab } from './panelAdmin';

export type TabName = 'verificar' | 'entregas' | 'puntos' | 'alertas' | 'usuarios';
export interface TabCtx {
  box: HTMLElement;
  go: (tab: TabName, preset?: Record<string, string>) => void;
  preset: Record<string, string>;
}
export type Tab = (ctx: TabCtx) => (() => void) | void;

const errMsg = (err: unknown) => (err instanceof Error ? err.message : 'Algo salió mal. Inténtalo de nuevo.');

export function phoneLinks(name: string | null | undefined, phone: string | null | undefined): Html {
  if (!name && !phone) return html``;
  return html`${name ? html`<span>${name}</span>` : ''}${
    phone
      ? html`<a href="tel:${phone.replace(/\s/g, '')}" class="num">${phone}</a><a href="${whatsappTo(phone)}" target="_blank" rel="noopener">WhatsApp</a>`
      : ''
  }`;
}

const trackText = (code: string) =>
  `Puedes seguir la entrega de ayuda con el código ${code} aquí: ${location.origin}/#/seguimiento/${code}`;

// ---------- Acceso ----------
function loginView(root: HTMLElement) {
  mount(
    root,
    html`<div class="login"><div class="card">
      <span class="ico">${icon('shield')}</span>
      <h1>Acceso para coordinadores</h1>
      <p class="muted">Para quienes verifican pedidos y organizan entregas. Si quieres coordinar en tu zona, pide una cuenta a la persona que administra la página.</p>
      <form class="form" data-login novalidate>
        <div class="field"><label for="l-email">Correo</label>
          <input class="input" id="l-email" name="email" type="email" required autocomplete="username" inputmode="email" /></div>
        <div class="field"><label for="l-pass">Contraseña</label>
          <input class="input" id="l-pass" name="password" type="password" required autocomplete="current-password" /></div>
        <button class="btn btn-primary btn-block" type="submit">Entrar</button>
      </form>
    </div></div>`,
  );
  const form = $<HTMLFormElement>('[data-login]', root)!;
  return listen(form, 'submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const v = readForm(form);
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    showFormError(form, null);
    try {
      const r = await api.post<{ user: SessionUser }>('/auth/login', { email: v.email, password: v.password });
      setUser(r.user);
      navigate('/panel');
    } catch (err) {
      showFormError(form, errMsg(err));
      busy(btn, false);
    }
  });
}

// ---------- Verificar pedidos y donaciones ----------
function reqItem(r: HelpRequest): Html {
  return html`<li class="admin-item" data-id="${r.id}">
    <div class="top">
      <div class="who"><span class="ico">${catIcon(r.category)}</span>
        <div style="min-width:0"><div class="row-title">${r.title}</div>
          <div class="row-sub">${[catLabel(r.category), r.zone, timeAgo(r.created_at)].filter(Boolean).join(' · ')}</div></div></div>
      ${urgencyTag(r.urgency)}
    </div>
    <div class="tags">${verifiedTag(r.verified)} ${requestStatusTag(r.status)} ${r.hidden ? html`<span class="tag bad">Oculto</span>` : ''}</div>
    ${r.description ? html`<p class="prose small">${r.description}</p>` : ''}
    <div class="contact">${phoneLinks(r.contact_name, r.contact_phone)}${r.quantity ? html`<span>Cantidad: ${r.quantity}</span>` : ''}${
      r.people_count ? html`<span>${r.people_count} personas</span>` : ''
    }</div>
    <div class="btn-row">
      <button class="btn ${r.verified ? 'btn-secondary' : 'btn-primary'} btn-sm" type="button" data-act="verified">${
        r.verified ? 'Quitar verificación' : html`${icon('check')} Verificar`
      }</button>
      <button class="btn btn-secondary btn-sm" type="button" data-act="deliver">${icon('truck')} Crear entrega</button>
      <select class="select select-sm" data-status-of="${r.id}" aria-label="Estado del pedido">${REQUEST_STATUSES.map(
        (s) => html`<option value="${s}" ${s === r.status ? 'selected' : ''}>${REQUEST_STATUS_LABELS[s]}</option>`,
      )}</select>
      <button class="btn btn-ghost btn-sm" type="button" data-act="hidden">${r.hidden ? html`${icon('eye')} Mostrar` : html`${icon('eyeOff')} Ocultar`}</button>
    </div>
  </li>`;
}

function offItem(o: Offer): Html {
  return html`<li class="admin-item" data-id="${o.id}">
    <div class="top">
      <div class="who"><span class="ico">${catIcon(o.category)}</span>
        <div style="min-width:0"><div class="row-title">${o.title}</div>
          <div class="row-sub">${[catLabel(o.category), o.quantity, o.zone, timeAgo(o.created_at)].filter(Boolean).join(' · ')}</div></div></div>
    </div>
    <div class="tags">${verifiedTag(o.verified)} ${offerStatusTag(o.status)} ${o.request_id ? html`<span class="tag blue">Para un pedido</span>` : ''} ${
      o.hidden ? html`<span class="tag bad">Oculta</span>` : ''
    }</div>
    ${o.description ? html`<p class="prose small">${o.description}</p>` : ''}
    <div class="contact">${phoneLinks(o.donor_name, o.donor_phone)}</div>
    <div class="btn-row">
      <button class="btn ${o.verified ? 'btn-secondary' : 'btn-primary'} btn-sm" type="button" data-act="verified">${
        o.verified ? 'Quitar verificación' : html`${icon('check')} Verificar`
      }</button>
      <button class="btn btn-secondary btn-sm" type="button" data-act="deliver">${icon('truck')} Crear entrega</button>
      <select class="select select-sm" data-status-of="${o.id}" aria-label="Estado de la donación">${OFFER_STATUSES.map(
        (s) => html`<option value="${s}" ${s === o.status ? 'selected' : ''}>${OFFER_STATUS_LABELS[s]}</option>`,
      )}</select>
      <button class="btn btn-ghost btn-sm" type="button" data-act="hidden">${o.hidden ? html`${icon('eye')} Mostrar` : html`${icon('eyeOff')} Ocultar`}</button>
    </div>
  </li>`;
}

const verifyTab: Tab = ({ box, go }) => {
  let kind: 'req' | 'off' = 'req';
  let status = '';
  let items: (HelpRequest | Offer)[] = [];
  const path = () => (kind === 'req' ? '/requests' : '/offers');

  mount(
    box,
    html`<div class="filters" role="group" aria-label="Qué revisar">
        <label class="choice"><input type="radio" name="vk" value="req" checked /><span>Pedidos de ayuda</span></label>
        <label class="choice"><input type="radio" name="vk" value="off" /><span>Donaciones</span></label>
        <select class="select" data-filter aria-label="Estado"></select>
      </div>
      <div class="card flush"><div data-list>${skeletonRows(3)}</div></div>`,
  );

  const fillFilter = () => {
    const sel = $<HTMLSelectElement>('[data-filter]', box)!;
    mount(
      sel,
      kind === 'req'
        ? html`<option value="">Abiertos y en proceso</option>${REQUEST_STATUSES.map((s) => html`<option value="${s}">${REQUEST_STATUS_LABELS[s]}</option>`)}`
        : html`<option value="">Disponibles y asignadas</option>${OFFER_STATUSES.map((s) => html`<option value="${s}">${OFFER_STATUS_LABELS[s]}</option>`)}`,
    );
    sel.value = status;
  };

  const draw = () => {
    const list = $('[data-list]', box)!;
    if (!items.length) {
      mount(list, emptyState('check', 'Nada por revisar', kind === 'req' ? 'No hay pedidos con este estado.' : 'No hay donaciones con este estado.'));
      return;
    }
    const pending = items.filter((i) => !i.verified && !i.hidden).length;
    mount(
      list,
      html`<p class="hint" style="padding:14px 16px 0">${pending ? `${pending} sin verificar. ` : ''}Llama o escribe antes de verificar: así evitamos pedidos falsos.</p>
        <ul class="rows">${items.map((i) => (kind === 'req' ? reqItem(i as HelpRequest) : offItem(i as Offer)))}</ul>`,
    );
  };

  const load = async () => {
    mount($('[data-list]', box)!, skeletonRows(3));
    const qs = new URLSearchParams({ all: '1' });
    if (status) qs.set('status', status);
    try {
      items = (await api.get<{ items: (HelpRequest | Offer)[] }>(`${path()}?${qs}`)).items;
      items.sort((a, b) => Number(a.verified) - Number(b.verified));
      draw();
    } catch (err) {
      mount($('[data-list]', box)!, html`<div class="pad" style="padding-top:16px">${errorBox(errMsg(err))}</div>`);
    }
  };

  const patch = async (id: string, body: Record<string, unknown>, el: HTMLElement) => {
    busy(el as HTMLButtonElement);
    try {
      const updated = await api.patch<HelpRequest | Offer>(`${path()}/${id}`, body);
      items = items.map((i) => (i.id === id ? updated : i));
      draw();
      invalidate('stats');
      toast('Cambios guardados.');
    } catch (err) {
      toast(errMsg(err), 'error');
      busy(el as HTMLButtonElement, false);
    }
  };

  fillFilter();
  void load();

  const offs = [
    on(box, 'change', 'input[name=vk]', (_e, el) => {
      kind = (el as HTMLInputElement).value as 'req' | 'off';
      status = '';
      fillFilter();
      void load();
    }),
    on(box, 'change', '[data-filter]', (_e, el) => {
      status = (el as HTMLSelectElement).value;
      void load();
    }),
    on(box, 'change', '[data-status-of]', (_e, el) => void patch(el.dataset.statusOf!, { status: (el as HTMLSelectElement).value }, el)),
    on(box, 'click', '[data-act]', (_e, el) => {
      const id = el.closest<HTMLElement>('[data-id]')!.dataset.id!;
      const item = items.find((i) => i.id === id);
      if (!item) return;
      const act = el.dataset.act;
      if (act === 'deliver') return go('entregas', kind === 'req' ? { request_id: id } : { offer_id: id });
      if (act === 'verified') void patch(id, { verified: !item.verified }, el);
      if (act === 'hidden') void patch(id, { hidden: !item.hidden }, el);
    }),
    on(box, 'click', '[data-retry]', () => void load()),
  ];
  return () => offs.forEach((off) => off());
};

// ---------- Entregas ----------
const NEXT: Record<string, DeliveryStatus[]> = {
  pendiente: ['en_camino', 'entregado', 'cancelado'],
  en_camino: ['entregado', 'cancelado'],
  entregado: ['pendiente'],
  cancelado: ['pendiente'],
};
const MOVE_LABEL: Record<DeliveryStatus, string> = {
  pendiente: 'Reabrir',
  en_camino: 'Marcar en camino',
  entregado: 'Marcar entregada',
  cancelado: 'Cancelar',
};

function deliveryItem(d: Delivery): Html {
  const what = d.description || d.request_title || d.offer_title || 'Entrega';
  return html`<li class="admin-item" data-id="${d.id}">
    <div class="top">
      <div style="min-width:0"><b class="num" style="letter-spacing:0.04em">${d.code}</b>
        <div class="row-title">${what}</div>
        <div class="row-sub">${[`Actualizada ${timeAgo(d.updated_at)}`, d.point_name, d.responsible ? `Responsable: ${d.responsible}` : '']
          .filter(Boolean)
          .join(' · ')}</div></div>
      ${deliveryStatusTag(d.status)}
    </div>
    ${d.request_title
      ? html`<div class="contact"><span><b>Pedido:</b> ${d.request_title}${d.request_zone ? ` (${d.request_zone})` : ''}</span>${phoneLinks(
          d.request_contact_name,
          d.request_contact_phone,
        )}</div>`
      : ''}
    ${d.offer_title ? html`<div class="contact"><span><b>Donación:</b> ${d.offer_title}</span>${phoneLinks(d.offer_donor_name, d.offer_donor_phone)}</div>` : ''}
    ${d.notes ? html`<p class="small muted">${d.notes}</p>` : ''}
    <input class="input" data-note maxlength="500" placeholder="Nota para el historial (opcional)" aria-label="Nota para el historial de ${d.code}" />
    <div class="btn-row">
      ${(NEXT[d.status] ?? []).map(
        (s) =>
          html`<button class="btn ${s === 'cancelado' ? 'btn-danger' : s === 'entregado' ? 'btn-primary' : 'btn-secondary'} btn-sm" type="button" data-move="${s}">${MOVE_LABEL[s]}</button>`,
      )}
      <a class="btn btn-ghost btn-sm" href="${
        d.request_contact_phone ? whatsappTo(d.request_contact_phone, trackText(d.code)) : whatsappUrl(trackText(d.code))
      }" target="_blank" rel="noopener">${icon('share')} Enviar código</a>
      <a class="btn btn-ghost btn-sm" href="#/seguimiento/${d.code}">Ver seguimiento</a>
    </div>
  </li>`;
}

const deliveriesTab: Tab = ({ box, preset }) => {
  let status = '';
  let items: Delivery[] = [];
  const hasPreset = Boolean(preset.request_id || preset.offer_id);

  mount(
    box,
    html`<details class="card" data-new ${hasPreset ? 'open' : ''}>
        <summary>Registrar una entrega ${icon('plus', 'chev')}</summary>
        <div data-new-body>${skeletonRows(2)}</div>
      </details>
      <div class="filters"><select class="select" data-filter aria-label="Estado de la entrega">
        <option value="">Todas las entregas</option>${DELIVERY_STATUSES.map((s) => html`<option value="${s}">${DELIVERY_STATUS_LABELS[s]}</option>`)}
      </select></div>
      <div class="card flush"><div data-list>${skeletonRows(3)}</div></div>`,
  );

  const formBody = () => $('[data-new-body]', box)!;

  const loadForm = async () => {
    mount(formBody(), skeletonRows(2));
    try {
      const [reqs, offers, pts] = await Promise.all([
        api.get<{ items: HelpRequest[] }>('/requests?all=1'),
        api.get<{ items: Offer[] }>('/offers?all=1'),
        api.get<{ items: Point[] }>('/points'),
      ]);
      const urg = (u: string) => (u === 'critica' || u === 'alta' ? ` · urgencia ${URGENCY_LABELS[u as Urgency].toLowerCase()}` : '');
      // Si la donación ya se ofreció para ese pedido (o al revés), se preselecciona la pareja.
      const reqId =
        preset.request_id ?? offers.items.find((o) => o.id === preset.offer_id)?.request_id ?? undefined;
      const offId =
        preset.offer_id ?? offers.items.find((o) => reqId && o.request_id === reqId && o.status === 'disponible')?.id;
      mount(
        formBody(),
        html`<form class="form" data-new-form novalidate>
          <p class="hint">Une un pedido con una donación, o registra solo uno de los dos. Se genera un código para que la familia y el donante sigan la entrega.</p>
          <div class="field"><label for="d-req">Pedido de ayuda</label>
            <select class="select" id="d-req" name="request_id"><option value="">Sin pedido</option>${reqs.items.map(
              (r) => html`<option value="${r.id}" ${r.id === reqId ? 'selected' : ''}>${r.title} · ${r.zone}${urg(r.urgency)}</option>`,
            )}</select></div>
          <div class="field"><label for="d-off">Donación</label>
            <select class="select" id="d-off" name="offer_id"><option value="">Sin donación registrada</option>${offers.items.map(
              (o) => html`<option value="${o.id}" ${o.id === offId ? 'selected' : ''}>${o.title}${o.quantity ? ` (${o.quantity})` : ''} · ${o.zone}</option>`,
            )}</select></div>
          <div class="field"><label for="d-pt">Punto de acopio o reparto (opcional)</label>
            <select class="select" id="d-pt" name="point_id"><option value="">Ninguno</option>${pts.items.map(
              (p) => html`<option value="${p.id}">${p.name}</option>`,
            )}</select></div>
          <div class="field"><label for="d-desc">Qué se entrega</label>
            <input class="input" id="d-desc" name="description" maxlength="500" placeholder="Ej.: 10 bidones de agua y 5 kits de higiene" /></div>
          <div class="two">
            <div class="field"><label for="d-resp">Responsable</label><input class="input" id="d-resp" name="responsible" maxlength="120" placeholder="Ej.: Brigada barrial, María P." /></div>
            <div class="field"><label for="d-notes">Notas internas</label><input class="input" id="d-notes" name="notes" maxlength="1000" /></div>
          </div>
          <button class="btn btn-primary" type="submit">Registrar entrega</button>
        </form>`,
      );
    } catch (err) {
      mount(formBody(), errorBox(errMsg(err)));
    }
  };

  const draw = () => {
    const list = $('[data-list]', box)!;
    mount(
      list,
      items.length
        ? html`<ul class="rows">${items.map(deliveryItem)}</ul>`
        : emptyState('truck', 'Sin entregas', 'Registra una entrega para unir un pedido con una donación.'),
    );
  };

  const load = async () => {
    mount($('[data-list]', box)!, skeletonRows(3));
    try {
      items = (await api.get<{ items: Delivery[] }>(`/deliveries${status ? `?status=${status}` : ''}`)).items;
      draw();
    } catch (err) {
      mount($('[data-list]', box)!, html`<div class="pad" style="padding-top:16px">${errorBox(errMsg(err))}</div>`);
    }
  };

  void loadForm();
  void load();

  const offs = [
    on(box, 'submit', '[data-new-form]', async (e, el) => {
      e.preventDefault();
      const form = el as HTMLFormElement;
      const v = readForm(form);
      if (!v.request_id && !v.offer_id && !v.description) return showFormError(form, 'Elige un pedido, una donación o describe qué se entrega.');
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      showFormError(form, null);
      try {
        const d = await api.post<Delivery>('/deliveries', {
          request_id: v.request_id || null,
          offer_id: v.offer_id || null,
          point_id: v.point_id || null,
          description: v.description,
          responsible: v.responsible,
          notes: v.notes,
        });
        invalidate('stats');
        mount(
          formBody(),
          html`<div class="success" role="status" style="padding:8px 0">
            <span class="ok-mark">${icon('check')}</span>
            <h2>Entrega registrada</h2>
            <p>Comparte este código con la familia y con quien dona para que sigan la entrega:</p>
            <span class="code-big">${d.code}</span>
            <div class="btn-row" style="justify-content:center">
              ${d.request_contact_phone
                ? html`<a class="btn btn-wa btn-sm" href="${whatsappTo(d.request_contact_phone, trackText(d.code))}" target="_blank" rel="noopener">Enviar a la familia</a>`
                : ''}
              ${d.offer_donor_phone
                ? html`<a class="btn btn-wa btn-sm" href="${whatsappTo(d.offer_donor_phone, trackText(d.code))}" target="_blank" rel="noopener">Enviar al donante</a>`
                : ''}
              <button class="btn btn-secondary btn-sm" type="button" data-copy="${d.code}">Copiar enlace</button>
              <button class="btn btn-ghost btn-sm" type="button" data-another>Registrar otra</button>
            </div>
          </div>`,
        );
        void load();
      } catch (err) {
        showFormError(form, errMsg(err));
        busy(btn, false);
      }
    }),
    on(box, 'click', '[data-copy]', async (_e, el) => {
      try {
        await navigator.clipboard.writeText(trackText(el.dataset.copy!));
        toast('Enlace copiado.');
      } catch {
        toast('No se pudo copiar. Mantén presionado el código para copiarlo.', 'error');
      }
    }),
    on(box, 'click', '[data-another]', () => void loadForm()),
    on(box, 'change', '[data-filter]', (_e, el) => {
      status = (el as HTMLSelectElement).value;
      void load();
    }),
    on(box, 'click', '[data-move]', async (_e, el) => {
      const li = el.closest<HTMLElement>('[data-id]')!;
      const next = el.dataset.move as DeliveryStatus;
      if (next === 'cancelado' && !confirm('¿Cancelar esta entrega? El pedido y la donación vuelven a quedar disponibles.')) return;
      const note = $<HTMLInputElement>('[data-note]', li)!.value.trim();
      busy(el as HTMLButtonElement);
      try {
        const d = await api.patch<Delivery>(`/deliveries/${li.dataset.id}`, { status: next, note: note || undefined });
        items = items.map((i) => (i.id === d.id ? d : i));
        draw();
        invalidate('stats');
        toast(`Entrega ${d.code}: ${DELIVERY_STATUS_LABELS[d.status as DeliveryStatus].toLowerCase()}.`);
      } catch (err) {
        toast(errMsg(err), 'error');
        busy(el as HTMLButtonElement, false);
      }
    }),
    on(box, 'click', '[data-retry]', () => void load()),
  ];
  return () => offs.forEach((off) => off());
};

// ---------- Estructura del panel ----------
const TABS: Record<TabName, Tab> = {
  verificar: verifyTab,
  entregas: deliveriesTab,
  puntos: pointsTab,
  alertas: alertsTab,
  usuarios: usersTab,
};

function shellView(root: HTMLElement, initial: TabName) {
  const user = state.user!;
  const tabs: [TabName, string][] = [
    ['verificar', 'Verificar'],
    ['entregas', 'Entregas'],
    ['puntos', 'Puntos'],
    ['alertas', 'Alertas'],
  ];
  if (user.role === 'admin') tabs.push(['usuarios', 'Usuarios']);

  mount(
    root,
    html`<div class="page-head">
        <div><h1>Panel de coordinación</h1><p>${user.name} · ${ROLE_LABELS[user.role]}</p></div>
        <button class="btn btn-secondary btn-sm" type="button" data-logout>${icon('logout')} Salir</button>
      </div>
      <div class="tabs" role="tablist" aria-label="Secciones del panel">${tabs.map(
        ([k, l]) => html`<button role="tab" type="button" id="tab-${k}" aria-controls="tabpanel" aria-selected="false" data-tab="${k}">${l}</button>`,
      )}</div>
      <div id="tabpanel" role="tabpanel" class="view" data-panel></div>`,
  );

  let cleanupTab: (() => void) | void;
  const go = (tab: TabName, preset: Record<string, string> = {}) => {
    const name = tabs.some(([k]) => k === tab) ? tab : 'verificar';
    cleanupTab?.();
    for (const b of $$('[data-tab]', root)) b.setAttribute('aria-selected', String(b.dataset.tab === name));
    history.replaceState(null, '', `#/panel?tab=${name}`);
    const box = $('[data-panel]', root)!;
    box.setAttribute('aria-labelledby', `tab-${name}`);
    box.replaceChildren();
    cleanupTab = TABS[name]({ box, go, preset });
    if (Object.keys(preset).length) box.scrollIntoView({ block: 'start' });
  };
  go(initial);

  const offs = [
    on(root, 'click', '[data-tab]', (_e, el) => go(el.dataset.tab as TabName)),
    on(root, 'click', '[data-logout]', async () => {
      try {
        await api.post('/auth/logout', {});
      } catch {
        /* la cookie caduca sola */
      }
      setUser(null);
      navigate('/');
    }),
  ];
  return () => {
    cleanupTab?.();
    offs.forEach((off) => off());
  };
}

export const panelView: View = async ({ root, query }) => {
  if (!state.user) {
    mount(root, skeletonRows(1));
    try {
      const r = await api.get<{ user: SessionUser | null }>('/auth/me');
      if (r.user) setUser(r.user);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
    }
  }
  if (!state.user) return loginView(root);
  return shellView(root, (query.get('tab') as TabName) || 'verificar');
};
