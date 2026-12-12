// Panel: puntos de acopio, alertas y avisos, y cuentas de coordinadores.
import { POINT_TYPES, POINT_TYPE_LABELS, ROLES, ROLE_LABELS } from '../../../src/shared/constants';
import { LEVEL_INFO, RAIN_LEVELS } from '../../../src/shared/alertLevels';
import { html, mount, on, $, busy, toast, fmtDateTime, isoToLocal, localToIso, type Html } from '../dom';
import { icon, POINT_ICON } from '../icons';
import { api, type AlertItem, type Point, type UserItem } from '../api';
import { state } from '../state';
import { emptyState, errorBox, invalidate, levelChip, pointLabel, skeletonRows } from '../components';
import { choiceGroup, locationField, optNumber, readForm, showFormError } from '../forms';
import type { Tab } from './panel';

const errMsg = (err: unknown) => (err instanceof Error ? err.message : 'Algo salió mal. Inténtalo de nuevo.');
const activeTag = (on: boolean, yes = 'Visible', no = 'Oculto') =>
  on ? html`<span class="tag ok">${yes}</span>` : html`<span class="tag">${no}</span>`;

/** Lista + formulario de alta/edición, compartido por puntos y alertas. */
function crud<T extends { id: string; active: boolean }>(opts: {
  box: HTMLElement;
  path: string;
  listTitle: string;
  load: () => Promise<T[]>;
  item: (x: T) => Html;
  empty: Html;
  form: (x: T | null) => Html;
  mountExtras?: (formBox: HTMLElement, x: T | null) => () => void;
  toBody: (v: Record<string, string>, form: HTMLFormElement) => Record<string, unknown> | string;
  confirmDelete: (x: T) => string;
  afterChange?: () => void;
}) {
  const { box } = opts;
  let items: T[] = [];
  let editing: T | null = null;
  let destroyExtras: () => void = () => {};

  mount(
    box,
    html`<div class="cols">
      <section class="card" data-form-box></section>
      <section class="card flush"><h2 class="sec-title">${opts.listTitle}</h2><div data-list>${skeletonRows(3)}</div></section>
    </div>`,
  );
  const formBox = $('[data-form-box]', box)!;

  const drawForm = () => {
    destroyExtras();
    mount(formBox, opts.form(editing));
    destroyExtras = opts.mountExtras?.(formBox, editing) ?? (() => {});
  };

  const draw = () => {
    mount(
      $('[data-list]', box)!,
      items.length
        ? html`<ul class="rows">${items.map(
            (x) => html`<li class="admin-item" data-id="${x.id}">${opts.item(x)}
              <div class="btn-row">
                <button class="btn btn-secondary btn-sm" type="button" data-edit>${icon('edit')} Editar</button>
                <button class="btn btn-ghost btn-sm" type="button" data-toggle>${x.active ? html`${icon('eyeOff')} Ocultar` : html`${icon('eye')} Mostrar`}</button>
                <button class="btn btn-ghost btn-sm" type="button" data-delete style="color:var(--danger)">${icon('trash')} Eliminar</button>
              </div></li>`,
          )}</ul>`
        : opts.empty,
    );
  };

  const load = async () => {
    try {
      items = await opts.load();
      draw();
    } catch (err) {
      mount($('[data-list]', box)!, html`<div class="pad" style="padding-top:12px">${errorBox(errMsg(err))}</div>`);
    }
  };

  const changed = () => {
    opts.afterChange?.();
    void load();
  };

  drawForm();
  void load();

  const offs = [
    on(box, 'submit', '[data-crud-form]', async (e, el) => {
      e.preventDefault();
      const form = el as HTMLFormElement;
      if (!form.reportValidity()) return;
      const body = opts.toBody(readForm(form), form);
      if (typeof body === 'string') return showFormError(form, body);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      showFormError(form, null);
      try {
        if (editing) await api.patch(`${opts.path}/${editing.id}`, body);
        else await api.post(opts.path, body);
        toast(editing ? 'Cambios guardados.' : 'Creado.');
        editing = null;
        drawForm();
        changed();
      } catch (err) {
        showFormError(form, errMsg(err));
        busy(btn, false);
      }
    }),
    on(box, 'click', '[data-cancel]', () => {
      editing = null;
      drawForm();
    }),
    on(box, 'click', '[data-edit]', (_e, el) => {
      editing = items.find((x) => x.id === el.closest<HTMLElement>('[data-id]')!.dataset.id) ?? null;
      drawForm();
      formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
    on(box, 'click', '[data-toggle]', async (_e, el) => {
      const x = items.find((i) => i.id === el.closest<HTMLElement>('[data-id]')!.dataset.id);
      if (!x) return;
      busy(el as HTMLButtonElement);
      try {
        await api.patch(`${opts.path}/${x.id}`, { active: !x.active });
        changed();
      } catch (err) {
        toast(errMsg(err), 'error');
        busy(el as HTMLButtonElement, false);
      }
    }),
    on(box, 'click', '[data-delete]', async (_e, el) => {
      const x = items.find((i) => i.id === el.closest<HTMLElement>('[data-id]')!.dataset.id);
      if (!x || !confirm(opts.confirmDelete(x))) return;
      busy(el as HTMLButtonElement);
      try {
        await api.del(`${opts.path}/${x.id}`);
        if (editing?.id === x.id) {
          editing = null;
          drawForm();
        }
        toast('Eliminado.');
        changed();
      } catch (err) {
        toast(errMsg(err), 'error');
        busy(el as HTMLButtonElement, false);
      }
    }),
    on(box, 'click', '[data-retry]', () => void load()),
  ];
  return () => {
    offs.forEach((off) => off());
    destroyExtras();
  };
}

const formButtons = (editing: boolean, createLabel: string) =>
  html`<div class="btn-row"><button class="btn btn-primary" type="submit">${editing ? 'Guardar cambios' : createLabel}</button>${
    editing ? html`<button class="btn btn-secondary" type="button" data-cancel>Cancelar</button>` : ''
  }</div>`;

// ---------- Puntos ----------
export const pointsTab: Tab = ({ box }) =>
  crud<Point>({
    box,
    path: '/points',
    listTitle: 'Puntos registrados',
    load: async () => (await api.get<{ items: Point[] }>('/points?all=1')).items,
    empty: emptyState('map', 'Aún no hay puntos', 'Registra centros de acopio, albergues, puntos de reparto o de salud para que aparezcan en el mapa.'),
    item: (p) => html`<div class="top"><div class="who"><span class="ico">${icon(POINT_ICON[p.type] ?? 'pin')}</span>
        <div style="min-width:0"><div class="row-title">${p.name}</div>
          <div class="row-sub">${[pointLabel(p.type), p.address || p.zone, p.schedule].filter(Boolean).join(' · ')}</div></div></div>
        ${activeTag(p.active)}</div>
      ${p.needs ? html`<p class="small muted">Necesitan: ${p.needs}</p>` : ''}`,
    form: (p) => html`<h2 class="sec-title">${p ? 'Editar punto' : 'Nuevo punto'}</h2>
      <form class="form" data-crud-form novalidate>
        <div class="field"><label for="p-name">Nombre</label>
          <input class="input" id="p-name" name="name" required minlength="2" maxlength="120" value="${p?.name ?? ''}" placeholder="Ej.: Centro de acopio Casa Comunal La Florida" /></div>
        <div class="field"><label for="p-type">Tipo</label>
          <select class="select" id="p-type" name="type">${POINT_TYPES.map(
            (t) => html`<option value="${t}" ${p?.type === t ? 'selected' : ''}>${POINT_TYPE_LABELS[t]}</option>`,
          )}</select></div>
        <div class="two">
          <div class="field"><label for="p-addr">Dirección</label><input class="input" id="p-addr" name="address" maxlength="200" value="${p?.address ?? ''}" /></div>
          <div class="field"><label for="p-zone">Barrio o sector</label><input class="input" id="p-zone" name="zone" maxlength="120" value="${p?.zone ?? ''}" /></div>
        </div>
        <div data-loc></div>
        <div class="two">
          <div class="field"><label for="p-sched">Horario</label><input class="input" id="p-sched" name="schedule" maxlength="160" value="${p?.schedule ?? ''}" placeholder="Ej.: Lun a sáb, 08:00 a 18:00" /></div>
          <div class="field"><label for="p-contact">Contacto público</label><input class="input" id="p-contact" name="contact" maxlength="160" value="${p?.contact ?? ''}" placeholder="Ej.: 0991234567 (Rosa)" />
            <span class="hint">Lo ve todo el mundo.</span></div>
        </div>
        <div class="field"><label for="p-needs">Qué necesitan</label>
          <textarea class="textarea" id="p-needs" name="needs" maxlength="500" placeholder="Ej.: Agua, pañales, leche en polvo">${p?.needs ?? ''}</textarea></div>
        <label class="check"><input type="checkbox" name="active" ${!p || p.active ? 'checked' : ''} /> Visible en el mapa</label>
        ${formButtons(Boolean(p), 'Crear punto')}
      </form>`,
    mountExtras: (formBox, p) =>
      locationField($('[data-loc]', formBox)!, {
        label: 'Ubicación en el mapa',
        hint: 'Obligatoria: es donde aparecerá el punto. Toca el mapa o arrastra el marcador.',
        initial: p ? { lat: p.lat, lng: p.lng } : null,
      }),
    toBody: (v) => {
      const lat = optNumber(v.lat);
      const lng = optNumber(v.lng);
      if (lat === null || lng === null) return 'Marca la ubicación del punto en el mapa o usa tu ubicación.';
      return {
        name: v.name,
        type: v.type,
        address: v.address,
        zone: v.zone,
        lat,
        lng,
        schedule: v.schedule,
        contact: v.contact,
        needs: v.needs,
        active: v.active === 'on',
      };
    },
    confirmDelete: (p) => `¿Eliminar "${p.name}"? Si solo cerró por un tiempo, mejor ocúltalo. Esto no se puede deshacer.`,
    afterChange: () => invalidate('points', 'stats'),
  });

// ---------- Alertas y avisos ----------
export const alertsTab: Tab = ({ box }) => {
  const cleanup = crud<AlertItem>({
    box,
    path: '/alerts',
    listTitle: 'Alertas y avisos',
    load: async () => (await api.get<{ items: AlertItem[] }>('/alerts?all=1')).items,
    empty: emptyState('bell', 'Sin alertas', 'Publica una alerta de lluvia para una zona o un aviso de ayuda (por ejemplo, un reparto o un albergue abierto).'),
    item: (a) => {
      const expired = a.expires_at && new Date(a.expires_at) < new Date();
      return html`<div class="top"><div style="min-width:0">
          <div class="tags" style="margin-bottom:6px">${a.kind === 'lluvia' ? levelChip(a.level) : html`<span class="chip lv-info">Aviso de ayuda</span>`}
            ${expired ? html`<span class="tag">Vencida</span>` : activeTag(a.active, 'Publicada', 'Oculta')}</div>
          <div class="row-title">${a.title}</div>
          <div class="row-sub">${[
            a.zone,
            a.lat !== null ? `Radio ${a.radius_km ?? 15} km` : 'Para todos',
            a.expires_at ? `Hasta ${fmtDateTime(a.expires_at)}` : 'Sin fecha de fin',
          ]
            .filter(Boolean)
            .join(' · ')}</div></div></div>`;
    },
    form: (a) => html`<h2 class="sec-title">${a ? 'Editar alerta' : 'Nueva alerta o aviso'}</h2>
      <form class="form" data-crud-form novalidate>
        ${choiceGroup(
          'kind',
          'Tipo',
          [
            { value: 'lluvia', label: 'Alerta de lluvia', icon: icon('alert') },
            { value: 'ayuda', label: 'Aviso de ayuda', icon: icon('bell') },
          ],
          a?.kind ?? 'lluvia',
        )}
        <div class="field" data-level-field ${a?.kind === 'ayuda' ? 'hidden' : ''}><label for="a-level">Nivel</label>
          <select class="select" id="a-level" name="level">${RAIN_LEVELS.map(
            (l) => html`<option value="${l}" ${(a?.level ?? 'amarillo') === l ? 'selected' : ''}>Alerta ${LEVEL_INFO[l].label.toLowerCase()}</option>`,
          )}</select>
          <span class="hint">Si es más grave que el pronóstico, es el nivel que verán las personas de la zona.</span></div>
        <div class="field"><label for="a-title">Título</label>
          <input class="input" id="a-title" name="title" required minlength="3" maxlength="140" value="${a?.title ?? ''}" placeholder="Ej.: Crecida del río en la parroquia El Triunfo" /></div>
        <div class="field"><label for="a-msg">Mensaje</label>
          <textarea class="textarea" id="a-msg" name="message" maxlength="2000" placeholder="Qué pasa, qué hacer y a dónde ir.">${a?.message ?? ''}</textarea></div>
        <div class="field"><label for="a-zone">Zona</label><input class="input" id="a-zone" name="zone" maxlength="120" value="${a?.zone ?? ''}" placeholder="Ej.: Sur de Guayaquil" /></div>
        <div data-loc></div>
        <div class="field"><label for="a-radius">Radio en km</label>
          <input class="input num" id="a-radius" name="radius_km" type="number" inputmode="decimal" min="0.5" max="2000" step="0.5" value="${a?.radius_km ?? ''}" placeholder="15" />
          <span class="hint">Sin ubicación, la alerta la ven todas las personas.</span></div>
        <div class="two">
          <div class="field"><label for="a-start">Desde (opcional)</label><input class="input num" id="a-start" name="starts_at" type="datetime-local" value="${isoToLocal(a?.starts_at)}" /></div>
          <div class="field"><label for="a-end">Hasta (opcional)</label><input class="input num" id="a-end" name="expires_at" type="datetime-local" value="${isoToLocal(a?.expires_at)}" /></div>
        </div>
        <label class="check"><input type="checkbox" name="active" ${!a || a.active ? 'checked' : ''} /> Publicada</label>
        ${formButtons(Boolean(a), 'Publicar')}
      </form>`,
    mountExtras: (formBox, a) =>
      locationField($('[data-loc]', formBox)!, {
        label: 'Centro de la zona (opcional)',
        hint: 'Solo verán la alerta quienes estén dentro del radio.',
        initial: a && a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null,
      }),
    toBody: (v) => {
      const lat = optNumber(v.lat);
      const lng = optNumber(v.lng);
      const starts = localToIso(v.starts_at);
      const expires = localToIso(v.expires_at);
      if (starts && expires && expires <= starts) return 'La fecha de fin debe ser posterior a la de inicio.';
      return {
        kind: v.kind,
        level: v.kind === 'ayuda' ? 'info' : v.level,
        title: v.title,
        message: v.message,
        zone: v.zone,
        lat,
        lng,
        radius_km: lat !== null ? optNumber(v.radius_km) : null,
        starts_at: starts,
        expires_at: expires,
        active: v.active === 'on',
      };
    },
    confirmDelete: (a) => `¿Eliminar "${a.title}"? Si solo dejó de aplicar, mejor ocúltala. Esto no se puede deshacer.`,
    afterChange: () => invalidate('alerts', 'stats'),
  });
  const off = on(box, 'change', 'input[name=kind]', (_e, el) => {
    const f = $('[data-level-field]', box);
    if (f) f.hidden = (el as HTMLInputElement).value === 'ayuda';
  });
  return () => {
    off();
    cleanup();
  };
};

// ---------- Usuarios (solo administración) ----------
export const usersTab: Tab = ({ box }) => {
  let items: UserItem[] = [];
  mount(
    box,
    html`<div class="cols">
      <section class="card">
        <h2 class="sec-title">Nueva cuenta</h2>
        <form class="form" data-user-form novalidate>
          <div class="field"><label for="u-name">Nombre</label><input class="input" id="u-name" name="name" required minlength="2" maxlength="80" autocomplete="off" /></div>
          <div class="field"><label for="u-email">Correo</label><input class="input" id="u-email" name="email" type="email" required maxlength="160" autocomplete="off" /></div>
          <div class="field"><label for="u-pass">Contraseña inicial</label><input class="input" id="u-pass" name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" />
            <span class="hint">Mínimo 8 caracteres. Compártela por un canal privado y pide que la cambie.</span></div>
          <div class="field"><label for="u-role">Rol</label><select class="select" id="u-role" name="role">${ROLES.map(
            (r) => html`<option value="${r}" ${r === 'coordinador' ? 'selected' : ''}>${ROLE_LABELS[r]}</option>`,
          )}</select><span class="hint">Coordinador: verifica, gestiona entregas, puntos y alertas. Administrador: además crea cuentas.</span></div>
          <button class="btn btn-primary" type="submit">Crear cuenta</button>
        </form>
      </section>
      <section class="card flush"><h2 class="sec-title">Cuentas</h2><div data-list>${skeletonRows(2)}</div></section>
    </div>`,
  );

  const draw = () => {
    const me = state.user?.id;
    mount(
      $('[data-list]', box)!,
      html`<ul class="rows">${items.map(
        (u) => html`<li class="admin-item" data-id="${u.id}">
          <div class="top"><div style="min-width:0"><div class="row-title">${u.name}${u.id === me ? ' (tú)' : ''}</div><div class="row-sub">${u.email}</div></div>
            <div class="tags"><span class="tag blue">${ROLE_LABELS[u.role]}</span>${activeTag(u.active, 'Activa', 'Desactivada')}</div></div>
          ${u.id === me
            ? ''
            : html`<div class="btn-row">
                <button class="btn btn-secondary btn-sm" type="button" data-role="${u.role === 'admin' ? 'coordinador' : 'admin'}">${
                  u.role === 'admin' ? 'Hacer coordinador' : 'Hacer administrador'
                }</button>
                <button class="btn btn-ghost btn-sm" type="button" data-active="${u.active ? '0' : '1'}">${u.active ? 'Desactivar' : 'Activar'}</button>
              </div>`}
          <details><summary class="small" style="cursor:pointer;color:var(--accent-text);font-weight:600">Cambiar contraseña</summary>
            <form class="btn-row" style="margin-top:8px" data-pass-form>
              <input class="input" style="flex:1;min-width:180px" name="password" type="password" minlength="8" required autocomplete="new-password" aria-label="Nueva contraseña para ${u.name}" placeholder="Nueva contraseña" />
              <button class="btn btn-secondary btn-sm" type="submit">Guardar</button>
            </form></details>
        </li>`,
      )}</ul>`,
    );
  };

  const load = async () => {
    try {
      items = (await api.get<{ items: UserItem[] }>('/users')).items;
      draw();
    } catch (err) {
      mount($('[data-list]', box)!, html`<div class="pad" style="padding-top:12px">${errorBox(errMsg(err))}</div>`);
    }
  };
  void load();

  const patch = async (el: HTMLElement, body: Record<string, unknown>, done = 'Cambios guardados.') => {
    const id = el.closest<HTMLElement>('[data-id]')!.dataset.id!;
    const btn = (el.tagName === 'FORM' ? $('button', el) : el) as HTMLButtonElement;
    busy(btn);
    try {
      const u = await api.patch<UserItem>(`/users/${id}`, body);
      items = items.map((i) => (i.id === id ? u : i));
      draw();
      toast(done);
    } catch (err) {
      toast(errMsg(err), 'error');
      busy(btn, false);
    }
  };

  const offs = [
    on(box, 'submit', '[data-user-form]', async (e, el) => {
      e.preventDefault();
      const form = el as HTMLFormElement;
      if (!form.reportValidity()) return;
      const v = readForm(form);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      showFormError(form, null);
      try {
        await api.post('/users', { name: v.name, email: v.email, password: v.password, role: v.role });
        form.reset();
        toast('Cuenta creada.');
        void load();
      } catch (err) {
        showFormError(form, errMsg(err));
      } finally {
        busy(btn, false);
      }
    }),
    on(box, 'click', '[data-role]', (_e, el) => void patch(el, { role: el.dataset.role })),
    on(box, 'click', '[data-active]', (_e, el) => void patch(el, { active: el.dataset.active === '1' })),
    on(box, 'submit', '[data-pass-form]', (e, el) => {
      e.preventDefault();
      const form = el as HTMLFormElement;
      if (!form.reportValidity()) return;
      void patch(form, { password: readForm(form).password }, 'Contraseña actualizada.');
    }),
    on(box, 'click', '[data-retry]', () => void load()),
  ];
  return () => offs.forEach((off) => off());
};
