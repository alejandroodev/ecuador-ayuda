// Centros de acopio, albergues, puntos de reparto y de salud: ficha pública y formulario.
import { CATEGORIES, CATEGORY_LABELS, POINT_STATUSES, POINT_STATUS_LABELS, POINT_TYPES, POINT_TYPE_LABELS } from '../../../src/shared/constants';
import { getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, directionsUrl, html, listen, mount, on, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type Point, type PubDetail } from '../api';
import {
  askDialog,
  backLink,
  bindReport,
  catIcon,
  catLabel,
  errorBox,
  loadInto,
  pageHead,
  pointStatusLabel,
  pointTypeLabel,
  qtyText,
  reportButton,
  skeletonRows,
} from '../components';
import { bindPlace, locationField, placeFields, readForm, selectOptions, showFormError } from '../forms';
import { isStaff, state, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

/** Miembros de la organización del centro (o coordinación): llevan el inventario. */
const isMember = (p: { org_id: string | null }) => isStaff() || (p.org_id !== null && state.orgs.some((o) => o.id === p.org_id));
const canEdit = (p: { org_id: string | null }) => isStaff() || (p.org_id !== null && state.orgs.some((o) => o.id === p.org_id && o.role === 'admin'));

export function centroView({ root, params }: ViewContext) {
  const id = params.id;
  let offs: (() => void)[] = [];
  const draw = (p: Point) => {
    offs.forEach((o) => o());
    document.title = `${p.name} · Ecuador Ayuda`;
    mount(
      root,
      html`${backLink('#/mapa?capas=points', 'Mapa')}
        <header class="detail-head">
          <div class="row-tags"><span class="tag">${pointTypeLabel(p.type)}</span><span class="tag ${p.status === 'abierto' ? 'ok' : p.status === 'lleno' ? 'warn' : 'bad'}">${pointStatusLabel(p.status)}</span></div>
          <h1>${p.name}</h1>
          <p class="muted">${icon('pin', 'inline-ico')} ${p.address ? `${p.address} · ` : ''}${placeLabel(p.province_code, p.canton_code)}</p>
        </header>
        <div class="cols">
          <div class="stack">
            <section class="card"><dl class="facts">
              ${p.schedule ? html`<div><dt>Horario</dt><dd>${p.schedule}</dd></div>` : ''}
              ${p.responsible ? html`<div><dt>Responsable</dt><dd>${p.responsible}</dd></div>` : ''}
              ${p.contact ? html`<div><dt>Contacto</dt><dd>${p.contact}</dd></div>` : ''}
              ${p.org_name ? html`<div><dt>Organización</dt><dd><a href="#/organizacion/${p.org_id}">${p.org_name}</a></dd></div>` : ''}
              <div><dt>Actualizado</dt><dd>${timeAgo(p.updated_at)}</dd></div>
            </dl>
            <div class="btn-row"><a class="btn btn-primary btn-sm" href="${directionsUrl(p.lat, p.lng)}" target="_blank" rel="noopener">${icon('route')} Cómo llegar</a>
              <a class="btn btn-secondary btn-sm" href="#/mapa?capas=points&centro=${p.id}">${icon('map')} Ver en el mapa</a></div></section>
            ${p.accepts.length
              ? html`<section class="card"><h2 class="sec-title">Recibe</h2><ul class="plain chip-list">${p.accepts.map((c) => html`<li class="chip-static">${catIcon(c)}${catLabel(c)}</li>`)}</ul></section>`
              : ''}
            ${p.needs ? html`<section class="card"><h2 class="sec-title">Lo que más necesita</h2><p class="prose pre">${p.needs}</p></section>` : ''}
            ${p.inventory_donation_id
              ? html`<section class="card stack-tight" aria-labelledby="h-has">
                  <h2 class="sec-title" id="h-has">Tiene para dar</h2>
                  <div data-has><p class="muted small">Cargando…</p></div>
                  <div class="btn-row"><a class="btn btn-secondary btn-sm" href="#/pedir/${p.inventory_donation_id}">${icon('hand')} Pedir para mi necesidad</a></div>
                </section>`
              : ''}
          </div>
          <div class="stack">
            ${p.status === 'lleno' ? html`<p class="notice warn">${icon('alert')}<span>Está lleno: antes de llevar algo, consulta si están recibiendo.</span></p>` : ''}
            ${p.status === 'cerrado' ? html`<p class="notice">${icon('info')}<span>Este centro está cerrado por ahora.</span></p>` : ''}
            ${isMember(p)
              ? html`<section class="card stack-tight"><h2 class="sec-title">Inventario</h2>
                  <p class="small muted">${p.inventory_donation_id ? 'Registra lo que entra y sale, y da a las necesidades desde lo que tienes.' : 'Lleva aquí lo que dejan los vecinos y lo que sale del centro.'}</p>
                  <div><a class="btn btn-primary btn-sm" href="#/centro/${p.id}/inventario">${icon('box')} ${p.inventory_donation_id ? 'Abrir el inventario' : 'Activar el inventario'}</a></div></section>`
              : ''}
            ${canEdit(p)
              ? html`<section class="card"><h2 class="sec-title">Administrar</h2>
                  <div class="btn-row">${POINT_STATUSES.filter((s) => s !== p.status).map(
                    (s) => html`<button class="btn btn-secondary btn-sm" type="button" data-pstatus="${s}">Marcar ${POINT_STATUS_LABELS[s].toLowerCase()}</button>`,
                  )}</div>
                  <div class="btn-row"><a class="btn btn-secondary btn-sm" href="#/centro/${p.id}/editar">${icon('edit')} Editar</a>
                    <button class="btn btn-ghost btn-sm" type="button" data-pdelete>${icon('trash')} Quitar del mapa</button></div></section>`
              : ''}
            <div>${reportButton('point', p.id, 'Informar un dato incorrecto')}</div>
          </div>
        </div>`,
    );
    // Lo que el centro tiene en su inventario: qué hay (las cantidades, solo a quien puede pedirle).
    const hasBox = $('[data-has]', root);
    if (hasBox && p.inventory_donation_id) {
      api
        .get<PubDetail>(`/donations/${p.inventory_donation_id}`)
        .then((d) => {
          const items = d.items.filter((it) => it.qty_hidden || (it.qty_free ?? 0) > 0);
          mount(
            hasBox,
            items.length
              ? html`<ul class="plain chip-list">${items.map(
                  (it) => html`<li class="chip-static">${catIcon(it.category)}${it.label}${it.qty_hidden ? '' : html` <span class="muted num">· ${qtyText(it.qty_free ?? 0, it.unit)}</span>`}</li>`,
                )}</ul>`
              : html`<p class="muted small">Por ahora no tiene nada libre para dar.</p>`,
          );
        })
        .catch(() => mount(hasBox, html`<p class="muted small">No se pudo cargar lo que tiene.</p>`));
    }
    offs = [
      bindReport(root),
      on(root, 'click', '[data-pstatus]', async (_e, btn) => {
        busy(btn as HTMLButtonElement);
        try {
          await api.patch(`/points/${id}`, { status: btn.dataset.pstatus });
          toast('Estado actualizado.');
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-pdelete]', async () => {
        const ok = await askDialog({ title: 'Quitar el centro', text: 'Dejará de aparecer en el mapa.', confirm: 'Quitar', danger: true });
        if (ok === null) return;
        try {
          await api.del(`/points/${id}`);
          toast('Centro quitado.');
          navigate('/mapa');
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
        }
      }),
    ];
  };
  const load = () => loadInto(root, () => api.get<Point>(`/points/${id}`), draw, 4);
  void load();
  return () => offs.forEach((o) => o());
}

export async function centroFormView({ root, params, query }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(4));
  await whenSessionLoaded();
  if (!state.user) {
    navigate(`/entrar?next=${encodeURIComponent(location.hash.slice(1))}`);
    return;
  }
  let p: Point | null = null;
  if (id) {
    try {
      p = await api.get<Point>(`/points/${id}`);
    } catch (err) {
      mount(root, errorBox(err));
      return;
    }
  }
  const orgId = p?.org_id ?? query.get('org') ?? '';
  const myAdminOrgs = state.orgs.filter((o) => o.role === 'admin');
  if (!isStaff() && !myAdminOrgs.length) {
    mount(
      root,
      html`${pageHead('Agregar un centro')}<div class="card"><p>Los centros los registran las organizaciones (quien las administra) o el equipo de coordinación, para que el mapa sea confiable.</p>
        <div class="btn-row"><a class="btn btn-secondary" href="#/organizaciones/nueva">Registrar mi organización</a></div></div>`,
    );
    return;
  }
  const accepts = new Set(p?.accepts ?? []);
  mount(
    root,
    html`${backLink(id ? `#/centro/${id}` : orgId ? `#/organizacion/${orgId}` : '#/mapa', 'Volver')}
      ${pageHead(id ? 'Editar centro' : 'Agregar un centro')}
      <form class="card form" data-point-form novalidate>
        <div class="field"><label for="pt-name">Nombre</label><input class="input" id="pt-name" name="name" required minlength="3" maxlength="120" value="${p?.name ?? ''}" /></div>
        <div class="two">
          <div class="field"><label for="pt-type">Tipo</label><select class="select" id="pt-type" name="type" required>${selectOptions(
            POINT_TYPES.map((t) => ({ value: t, label: POINT_TYPE_LABELS[t] })),
            p?.type ?? 'acopio',
          )}</select></div>
          <div class="field"><label for="pt-st">Estado</label><select class="select" id="pt-st" name="status">${selectOptions(
            POINT_STATUSES.map((s) => ({ value: s, label: POINT_STATUS_LABELS[s] })),
            p?.status ?? 'abierto',
          )}</select></div>
        </div>
        ${placeFields({ province: p?.province_code ?? null, canton: p?.canton_code ?? null, id: 'pt' })}
        <div class="field"><label for="pt-addr">Dirección</label><input class="input" id="pt-addr" name="address" maxlength="200" value="${p?.address ?? ''}" /></div>
        <div data-pt-loc></div>
        <div class="field"><label for="pt-sch">Horario</label><input class="input" id="pt-sch" name="schedule" maxlength="120" placeholder="Lun a sáb, 8:00 a 17:00" value="${p?.schedule ?? ''}" /></div>
        <div class="two">
          <div class="field"><label for="pt-resp">Responsable</label><input class="input" id="pt-resp" name="responsible" maxlength="120" value="${p?.responsible ?? ''}" /></div>
          <div class="field"><label for="pt-contact">Contacto público</label><input class="input" id="pt-contact" name="contact" maxlength="120" placeholder="Teléfono o correo del centro" value="${p?.contact ?? ''}" /></div>
        </div>
        <fieldset><legend>Qué recibe</legend><div class="choices">${CATEGORIES.map(
          (c) => html`<label class="choice"><input type="checkbox" name="accepts" value="${c}" ${accepts.has(c) ? 'checked' : ''} /><span>${CATEGORY_LABELS[c]}</span></label>`,
        )}</div></fieldset>
        <div class="field"><label for="pt-needs">Lo que más necesita <span class="hint">(opcional)</span></label><textarea class="textarea" id="pt-needs" name="needs" maxlength="500">${p?.needs ?? ''}</textarea></div>
        ${!id && (isStaff() || myAdminOrgs.length)
          ? html`<div class="field"><label for="pt-org">Organización responsable</label><select class="select" id="pt-org" name="org_id" ${isStaff() ? '' : 'required'}>${selectOptions(
              myAdminOrgs.map((o) => ({ value: o.id, label: o.name })),
              orgId || (myAdminOrgs.length === 1 ? myAdminOrgs[0].id : null),
              isStaff() ? 'Ninguna (coordinación)' : 'Elige la organización',
            )}</select></div>`
          : ''}
        <p class="privacy">${icon('info')}<span>Todo lo de este formulario es público: no pongas teléfonos personales.</span></p>
        <div class="btn-row"><button class="btn btn-primary" type="submit">${id ? 'Guardar' : 'Agregar centro'}</button></div>
      </form>`,
  );
  const form = $<HTMLFormElement>('[data-point-form]', root)!;
  const locOff = locationField($('[data-pt-loc]', form)!, {
    label: 'Ubicación en el mapa',
    hint: 'Obligatoria: es lo que verán en el mapa.',
    initial: p ? { lat: p.lat, lng: p.lng } : null,
    required: true,
    center: () => {
      const pr = getProvince($<HTMLSelectElement>('select[name=province_code]', form)!.value);
      return pr ? { lat: pr.lat, lng: pr.lng, zoom: 12 } : null;
    },
  });
  const offs = [
    bindPlace(root),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const v = readForm(form);
      if (!v.lat || !v.lng) {
        showFormError(form, 'Marca la ubicación del centro en el mapa.');
        return;
      }
      const body: Record<string, unknown> = {
        name: v.name,
        type: v.type,
        status: v.status,
        province_code: v.province_code,
        canton_code: v.canton_code,
        address: v.address,
        lat: Number(v.lat),
        lng: Number(v.lng),
        schedule: v.schedule,
        responsible: v.responsible,
        contact: v.contact,
        accepts: $$<HTMLInputElement>('input[name=accepts]:checked', form).map((i) => i.value),
        needs: v.needs,
      };
      if (!id) body.org_id = v.org_id || null;
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        if (id) {
          await api.patch(`/points/${id}`, body);
          navigate(`/centro/${id}`);
        } else {
          const r = await api.post<{ id: string }>('/points', body);
          navigate(`/centro/${r.id}`);
        }
        toast('Centro guardado.');
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo guardar.');
      }
    }),
  ];
  return () => {
    offs.forEach((o) => o());
    locOff();
  };
}
