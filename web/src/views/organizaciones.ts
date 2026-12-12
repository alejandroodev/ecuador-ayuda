// Organizaciones: lista, ficha con estadísticas institucionales, registro, edición y equipo.
import { ORG_KINDS, ORG_KIND_LABELS } from '../../../src/shared/constants';
import { placeLabel } from '../../../src/shared/territory';
import { $, busy, fmtNum, html, listen, mount, on, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type Me, type Org, type OrgDetail, type Pub } from '../api';
import {
  askDialog,
  backLink,
  bindReport,
  bindVerify,
  catLabel,
  emptyState,
  errorBox,
  loadInto,
  orgKindLabel,
  pageHead,
  pointStatusLabel,
  pointTypeLabel,
  pubRow,
  reportButton,
  skeletonRows,
  unitLabel,
  verificationTag,
  verifyPanel,
} from '../components';
import { bindPlace, placeFields, provinceOptions, readForm, selectOptions, showFormError } from '../forms';
import { setSession, state, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

export function organizacionesView({ root, query }: ViewContext) {
  const q = (k: string) => query.get(k) ?? '';
  mount(
    root,
    html`${pageHead(
        'Organizaciones',
        'ONG, fundaciones, municipios y grupos comunitarios que coordinan ayuda. Las verificadas fueron revisadas por el equipo.',
        html`<a class="btn btn-secondary" href="#/organizaciones/nueva">${icon('plus')} Registrar organización</a>`,
      )}
      <form class="card filters-card" data-ofilters role="search">
        <div class="field search-field"><label class="sr" for="o-q">Buscar</label>${icon('search')}
          <input class="input" id="o-q" name="q" type="search" placeholder="Buscar por nombre" value="${q('q')}" /></div>
        <div class="filter-grid">
          <label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions(q('province'), 'Todo el país')}</select></label>
          <label class="field"><span class="label">Tipo</span><select class="select" name="kind">${selectOptions(
            ORG_KINDS.map((k) => ({ value: k, label: ORG_KIND_LABELS[k] })),
            q('kind'),
            'Todos',
          )}</select></label>
        </div>
        <label class="check"><input type="checkbox" name="verified" value="1" ${q('verified') === '1' ? 'checked' : ''} /> Solo verificadas</label>
      </form>
      <section data-orgs aria-live="polite"></section>`,
  );
  const form = $<HTMLFormElement>('[data-ofilters]', root)!;
  const box = $('[data-orgs]', root)!;
  let seq = 0;
  const load = () => {
    const id = ++seq;
    const p = new URLSearchParams();
    new FormData(form).forEach((v, k) => String(v).trim() && p.set(k, String(v).trim()));
    history.replaceState(null, '', `#/organizaciones${p.toString() ? `?${p}` : ''}`);
    void loadInto(
      box,
      () => api.get<{ items: Org[] }>(`/organizations?${p}`),
      (r) => {
        if (id !== seq) return;
        mount(
          box,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(orgRow)}</ul></div>`
            : emptyState('building', 'No encontramos organizaciones', 'Prueba con otra provincia o registra la tuya.', html`<a class="btn btn-secondary btn-sm" href="#/organizaciones/nueva">Registrar organización</a>`),
        );
      },
      4,
    );
  };
  let timer = 0;
  const offs = [
    listen(form, 'change', load),
    listen(form, 'submit', (e) => {
      e.preventDefault();
      load();
    }),
    listen($('input[name=q]', form)!, 'input', () => {
      clearTimeout(timer);
      timer = window.setTimeout(load, 400);
    }),
  ];
  load();
  return () => {
    clearTimeout(timer);
    offs.forEach((o) => o());
  };
}

function orgRow(o: Org) {
  return html`<li><a class="row-link" href="#/organizacion/${o.id}">
    <span class="ico">${icon('building')}</span>
    <span class="row-main"><span class="row-title">${o.name}</span>
      <span class="row-sub">${orgKindLabel(o.kind)}${o.province_code ? ` · ${placeLabel(o.province_code, o.canton_code)}` : ''}</span>
      <span class="row-tags">${o.verification_status === 'verificada' ? verificationTag('verificada') : ''}
        ${o.open_needs ? html`<span class="tag">${o.open_needs} ${o.open_needs === 1 ? 'necesidad abierta' : 'necesidades abiertas'}</span>` : ''}
        ${o.open_donations ? html`<span class="tag blue">${o.open_donations} ${o.open_donations === 1 ? 'donación' : 'donaciones'}</span>` : ''}</span></span>
    ${icon('chevron', 'chev')}</a></li>`;
}

export function organizacionView({ root, params }: ViewContext) {
  const id = params.id;
  let offs: (() => void)[] = [];
  const draw = (o: OrgDetail) => {
    offs.forEach((f) => f());
    document.title = `${o.name} · Ecuador Ayuda`;
    const isAdmin = o.viewer.role === 'admin';
    const s = o.stats;
    mount(
      root,
      html`${backLink('#/organizaciones', 'Organizaciones')}
        <header class="detail-head">
          <div class="row-tags">${verificationTag(o.verification_status)}<span class="tag">${orgKindLabel(o.kind)}</span>${o.viewer.role ? html`<span class="tag blue">Eres ${o.viewer.role === 'admin' ? 'administrador' : 'miembro'}</span>` : ''}</div>
          <h1>${o.name}</h1>
          ${o.province_code ? html`<p class="muted">${icon('pin', 'inline-ico')} ${placeLabel(o.province_code, o.canton_code)}</p>` : ''}
        </header>
        <div class="cols">
          <div class="stack">
            ${o.description ? html`<section class="card"><p class="prose pre">${o.description}</p></section>` : ''}
            <section class="card" aria-labelledby="h-st"><h2 class="sec-title" id="h-st">Lo que ha movido</h2>
              <div class="stat-grid">
                <div class="stat"><b class="num">${fmtNum(s.needs)}</b><span>necesidades publicadas</span></div>
                <div class="stat"><b class="num">${fmtNum(s.needs_covered)}</b><span>necesidades cubiertas</span></div>
                <div class="stat"><b class="num">${fmtNum(s.donations)}</b><span>donaciones publicadas</span></div>
                <div class="stat"><b class="num">${fmtNum(s.deliveries_completed)}</b><span>entregas recibidas</span></div>
              </div>
              ${s.by_category.length
                ? html`<div class="table-wrap"><table class="table"><caption class="sr">Cantidades entregadas o recibidas por categoría</caption>
                    <thead><tr><th scope="col">Categoría</th><th scope="col" class="num">Cantidad</th></tr></thead>
                    <tbody>${s.by_category.map((r) => html`<tr><th scope="row">${catLabel(r.category)}</th><td class="num">${fmtNum(r.qty)} ${unitLabel(r.unit)}</td></tr>`)}</tbody></table></div>`
                : html`<p class="small muted">Aún no hay entregas confirmadas.</p>`}
              <p class="hint">Solo cuenta lo que se confirmó como recibido o entregado.</p>
            </section>
            <section class="card flush" aria-labelledby="h-n"><h2 class="sec-title" id="h-n">Necesidades abiertas</h2><div data-org-needs></div></section>
            <section class="card flush" aria-labelledby="h-d"><h2 class="sec-title" id="h-d">Donaciones disponibles</h2><div data-org-dons></div></section>
          </div>
          <div class="stack">
            <section class="card" aria-labelledby="h-c"><h2 class="sec-title" id="h-c">Contacto</h2>
              <dl class="facts">
                ${o.phone ? html`<div><dt>Teléfono</dt><dd><a href="tel:${o.phone}">${o.phone}</a></dd></div>` : ''}
                ${o.email ? html`<div><dt>Correo</dt><dd><a href="mailto:${o.email}">${o.email}</a></dd></div>` : ''}
                ${o.website ? html`<div><dt>Web</dt><dd><a href="${o.website}" target="_blank" rel="noopener nofollow">${o.website.replace(/^https?:\/\//, '')}</a></dd></div>` : ''}
                ${o.ruc ? html`<div><dt>RUC</dt><dd class="num">${o.ruc}</dd></div>` : ''}
              </dl>
              ${!o.phone && !o.email && !o.website ? html`<p class="small muted">Sin datos de contacto públicos.</p>` : ''}
            </section>
            <section class="card flush" aria-labelledby="h-p"><h2 class="sec-title" id="h-p">Centros</h2>
              ${o.points.length
                ? html`<ul class="rows">${o.points.map(
                    (p) => html`<li><a class="row-link compact" href="#/centro/${p.id}"><span class="ico">${icon('box')}</span>
                      <span class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${pointTypeLabel(p.type)} · ${pointStatusLabel(p.status)}</span></span>${icon('chevron', 'chev')}</a></li>`,
                  )}</ul>`
                : html`<p class="pad muted small">Sin centros registrados.</p>`}
              ${o.viewer.role || o.viewer.staff ? html`<div class="pad"><a class="btn btn-secondary btn-sm" href="#/centro/nuevo?org=${o.id}">${icon('plus')} Agregar centro</a></div>` : ''}
            </section>
            ${o.viewer.role
              ? html`<section class="card" aria-labelledby="h-team"><h2 class="sec-title" id="h-team">Equipo</h2><div data-members></div>
                  ${isAdmin
                    ? html`<form class="inline-form" data-add-member><label class="sr" for="m-email">Correo de la persona</label>
                        <input class="input" id="m-email" name="email" type="email" required placeholder="correo@ejemplo.com" />
                        <button class="btn btn-secondary btn-sm" type="submit">Agregar</button></form>
                        <p class="hint">La persona tiene que haberse registrado antes.</p>`
                    : ''}
                  <div class="btn-row">${isAdmin ? html`<a class="btn btn-secondary btn-sm" href="#/organizacion/${o.id}/editar">${icon('edit')} Editar datos</a>` : ''}
                    <a class="btn btn-secondary btn-sm" href="#/publicar/necesidad">Publicar a nombre de la organización</a></div>
                </section>`
              : ''}
            ${verifyPanel('organization', o.id, o.verification_status)}
            <div>${reportButton('organization', o.id, 'Denunciar esta organización')}</div>
          </div>
        </div>`,
    );

    const nbox = $('[data-org-needs]', root)!;
    loadInto(nbox, () => api.get<{ items: Pub[] }>(`/needs?org=${o.id}&limit=10`), (r) =>
      mount(nbox, r.items.length ? html`<ul class="rows">${r.items.map(pubRow)}</ul>` : html`<p class="pad muted small">No tiene necesidades abiertas.</p>`),
    2);
    const dbox = $('[data-org-dons]', root)!;
    loadInto(dbox, () => api.get<{ items: Pub[] }>(`/donations?org=${o.id}&limit=10`), (r) =>
      mount(dbox, r.items.length ? html`<ul class="rows">${r.items.map(pubRow)}</ul>` : html`<p class="pad muted small">No tiene donaciones disponibles.</p>`),
    2);
    const mbox = $('[data-members]', root);
    const loadMembers = () =>
      mbox &&
      loadInto(
        mbox,
        () => api.get<{ items: { id: string; name: string; email: string; role: string }[] }>(`/organizations/${o.id}/members`),
        (r) =>
          mount(
            mbox,
            html`<ul class="plain member-list">${r.items.map(
              (m) => html`<li><span><b>${m.name}</b> <span class="muted small">${m.email}</span></span>
                <span class="tag ${m.role === 'admin' ? 'blue' : ''}">${m.role === 'admin' ? 'Administrador' : 'Miembro'}</span>
                ${isAdmin && m.id !== state.user?.id
                  ? html`<button class="btn btn-ghost btn-sm" type="button" data-role="${m.id}:${m.role === 'admin' ? 'miembro' : 'admin'}">${m.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>
                    <button class="btn btn-ghost btn-sm" type="button" data-remove="${m.id}">Quitar</button>`
                  : ''}
                ${m.id === state.user?.id ? html`<button class="btn btn-ghost btn-sm" type="button" data-remove="${m.id}">Salir</button>` : ''}
              </li>`,
            )}</ul>`,
          ),
        2,
      );
    loadMembers();

    offs = [
      bindReport(root),
      bindVerify(root, () => void load()),
      on<SubmitEvent>(root, 'submit', '[data-add-member]', async (e, form) => {
        e.preventDefault();
        const btn = $<HTMLButtonElement>('button', form);
        busy(btn);
        try {
          await api.post(`/organizations/${o.id}/members`, { email: readForm(form as HTMLFormElement).email });
          (form as HTMLFormElement).reset();
          toast('Persona agregada.');
          loadMembers();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
        } finally {
          busy(btn, false);
        }
      }),
      on(root, 'click', '[data-role]', async (_e, btn) => {
        const [uid, role] = (btn.dataset.role ?? '').split(':');
        busy(btn as HTMLButtonElement);
        try {
          await api.patch(`/organizations/${o.id}/members/${uid}`, { role });
          loadMembers();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-remove]', async (_e, btn) => {
        const uid = btn.dataset.remove!;
        const self = uid === state.user?.id;
        const ok = await askDialog({ title: self ? 'Salir de la organización' : 'Quitar del equipo', confirm: self ? 'Salir' : 'Quitar', danger: true });
        if (ok === null) return;
        try {
          await api.del(`/organizations/${o.id}/members/${uid}`);
          if (self) {
            toast('Saliste de la organización.');
            void load();
          } else loadMembers();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
        }
      }),
    ];
  };
  const load = () => loadInto(root, () => api.get<OrgDetail>(`/organizations/${id}`), draw, 6);
  void load();
  return () => offs.forEach((f) => f());
}

export async function organizacionFormView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(4));
  await whenSessionLoaded();
  if (!state.user) {
    navigate(`/entrar?next=${encodeURIComponent(id ? `/organizacion/${id}/editar` : '/organizaciones/nueva')}`);
    toast('Para registrar una organización necesitas una cuenta.');
    return;
  }
  let o: OrgDetail | null = null;
  if (id) {
    try {
      o = await api.get<OrgDetail>(`/organizations/${id}`);
    } catch (err) {
      mount(root, errorBox(err));
      return;
    }
  }
  mount(
    root,
    html`${backLink(id ? `#/organizacion/${id}` : '#/organizaciones', 'Volver')}
      ${pageHead(id ? 'Editar organización' : 'Registrar una organización', id ? undefined : 'Quedarás como administrador. El equipo de verificación revisará los datos antes de marcarla como verificada.')}
      <form class="card form" data-org-form novalidate>
        <div class="field"><label for="og-name">Nombre</label><input class="input" id="og-name" name="name" required minlength="3" maxlength="120" value="${o?.name ?? ''}" /></div>
        <div class="field"><label for="og-kind">Tipo</label><select class="select" id="og-kind" name="kind" required>${selectOptions(
          ORG_KINDS.map((k) => ({ value: k, label: ORG_KIND_LABELS[k] })),
          o?.kind ?? null,
          'Elige el tipo',
        )}</select></div>
        <div class="field"><label for="og-ruc">RUC <span class="hint">(opcional, ayuda a verificarla; no es público)</span></label>
          <input class="input num" id="og-ruc" name="ruc" inputmode="numeric" maxlength="13" pattern="\\d{10}|\\d{13}" value="${o?.ruc ?? ''}" /></div>
        ${placeFields({ province: o?.province_code || null, canton: o?.canton_code || null, required: false, id: 'og' })}
        <div class="field"><label for="og-desc">Qué hace <span class="hint">(opcional)</span></label><textarea class="textarea" id="og-desc" name="description" maxlength="1500">${o?.description ?? ''}</textarea></div>
        <div class="two">
          <div class="field"><label for="og-phone">Teléfono público <span class="hint">(opcional)</span></label><input class="input" id="og-phone" name="phone" inputmode="tel" maxlength="24" value="${o?.phone ?? ''}" /></div>
          <div class="field"><label for="og-mail">Correo público <span class="hint">(opcional)</span></label><input class="input" id="og-mail" name="email" type="email" maxlength="160" value="${o?.email ?? ''}" /></div>
        </div>
        <div class="field"><label for="og-web">Página web <span class="hint">(opcional)</span></label><input class="input" id="og-web" name="website" type="url" maxlength="200" placeholder="https://" value="${o?.website ?? ''}" /></div>
        ${id && o?.verification_status === 'verificada' ? html`<p class="notice">${icon('info')}<span>Si cambias el nombre o el RUC, la organización vuelve a revisión.</span></p>` : ''}
        <div class="btn-row"><button class="btn btn-primary" type="submit">${id ? 'Guardar cambios' : 'Registrar'}</button></div>
      </form>`,
  );
  const form = $<HTMLFormElement>('[data-org-form]', root)!;
  const offs = [
    bindPlace(root),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const v = readForm(form);
      const body: Record<string, string | undefined> = {
        name: v.name,
        kind: v.kind,
        ruc: v.ruc,
        province_code: v.province_code || undefined,
        canton_code: v.canton_code || undefined,
        description: v.description,
        phone: v.phone,
        email: v.email,
        website: v.website,
      };
      if (o) {
        if (body.name === o.name) delete body.name;
        if (body.ruc === (o.ruc ?? '')) delete body.ruc;
      }
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        if (id) {
          await api.patch(`/organizations/${id}`, body);
          toast('Datos guardados.');
          navigate(`/organizacion/${id}`);
        } else {
          const r = await api.post<{ id: string }>('/organizations', body);
          const me = await api.get<Me>('/auth/me').catch(() => null);
          if (me) setSession(me);
          toast('Organización registrada. El equipo la revisará.');
          navigate(`/organizacion/${r.id}`);
        }
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo guardar.');
      }
    }),
  ];
  return () => offs.forEach((f) => f());
}
