// Panel del equipo: verificación, denuncias, moderación, entregas, voluntariado y centros.
// Administración (solo admin): cuentas, catálogo e historial de acciones.
import { CATEGORIES, CATEGORY_LABELS, REPORT_REASON_LABELS, ROLES, UNITS, UNIT_LABELS, type ReportReason } from '../../../src/shared/constants';
import { placeLabel } from '../../../src/shared/territory';
import { $, busy, fmtDateTime, fmtNum, html, listen, mount, on, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { api, type DeliveryListRow, type Point, type Pub } from '../api';
import {
  askDialog,
  catLabel,
  deliveryStatusTag,
  emptyState,
  loadInto,
  orgKindLabel,
  pageHead,
  pointStatusLabel,
  pointTypeLabel,
  pubStatusTag,
  skeletonRows,
  unitLabel,
  urgencyTag,
  verificationTag,
} from '../components';
import { provinceOptions, readForm, selectOptions } from '../forms';
import { isAdmin, isStaff, state, whenSessionLoaded } from '../state';
import type { ViewContext } from '../router';

const ROLE_LABELS: Record<string, string> = { ciudadano: 'Persona', verificador: 'Verificación', admin: 'Administración' };

interface Tab {
  key: string;
  label: string;
  admin?: boolean;
  draw: (box: HTMLElement) => (() => void) | void;
}

interface Summary {
  verification: { needs: number; donations: number; organizations: number };
  reports: number;
  users: number;
  staff: number;
  hidden: number;
  incidents: number;
}

interface QueueRow {
  id: string;
  title: string;
  province_code: string;
  canton_code: string;
  urgency?: string;
  kind?: string;
  ruc?: string;
  verification_status: string;
  created_at: string;
}

interface ReportRow {
  id: string;
  entity_type: string;
  entity_id: string;
  entity_title: string | null;
  reason: string;
  details: string;
  created_at: string;
  status: string;
  resolution: string;
}

const ENTITY_LINK: Record<string, (id: string) => string> = {
  need: (id) => `#/necesidad/${id}`,
  donation: (id) => `#/donacion/${id}`,
  organization: (id) => `#/organizacion/${id}`,
  point: (id) => `#/centro/${id}`,
  mark: (id) => `#/marca/${id}`,
  call: (id) => `#/llamado/${id}`,
};
const ENTITY_LABEL: Record<string, string> = { need: 'Necesidad', donation: 'Donación', organization: 'Organización', point: 'Centro', message: 'Mensaje', user: 'Cuenta', mark: 'Entrega marcada', call: 'Llamado' };

export async function coordinacionView({ root, query }: ViewContext) {
  mount(root, skeletonRows(4));
  await whenSessionLoaded();
  if (!isStaff()) {
    mount(
      root,
      html`${pageHead('Coordinación')}${emptyState(
        'lock',
        'Solo para el equipo de verificación',
        state.user ? 'Tu cuenta no tiene este permiso. Un administrador puede dártelo.' : 'Entra con tu cuenta del equipo.',
        state.user ? undefined : html`<a class="btn btn-primary btn-sm" href="#/entrar?next=${encodeURIComponent('/coordinacion')}">Entrar</a>`,
      )}`,
    );
    return;
  }

  const tabs: Tab[] = [
    { key: 'resumen', label: 'Resumen', draw: drawSummary },
    { key: 'verificacion', label: 'Verificación', draw: drawQueue },
    { key: 'denuncias', label: 'Denuncias', draw: drawReports },
    { key: 'publicaciones', label: 'Publicaciones', draw: drawPublications },
    { key: 'entregas', label: 'Entregas', draw: drawDeliveries },
    { key: 'voluntarios', label: 'Voluntariado', draw: drawVolunteers },
    { key: 'centros', label: 'Centros', draw: drawPoints },
    { key: 'usuarios', label: 'Cuentas', admin: true, draw: drawUsers },
    { key: 'catalogo', label: 'Catálogo', admin: true, draw: drawCatalog },
    { key: 'historial', label: 'Historial', admin: true, draw: drawAudit },
  ].filter((t) => !t.admin || isAdmin());
  const current = tabs.find((t) => t.key === query.get('tab')) ?? tabs[0];

  mount(
    root,
    html`${pageHead('Coordinación', 'Revisa, verifica y modera. Cada acción queda registrada con tu nombre.')}
      <nav class="tabs" aria-label="Secciones de coordinación">${tabs.map(
        (t) => html`<a class="tab" href="#/coordinacion?tab=${t.key}" ${t.key === current.key ? html`aria-current="page"` : ''}>${t.label}</a>`,
      )}</nav>
      <div data-tab-box></div>`,
  );
  return current.draw($('[data-tab-box]', root)!) ?? undefined;
}

function drawSummary(box: HTMLElement) {
  loadInto(
    box,
    () => api.get<Summary>('/admin/summary'),
    (s) => {
      const pend = s.verification.needs + s.verification.donations + s.verification.organizations;
      const tile = (n: number, label: string, href: string, warn = false) =>
        html`<a class="stat-tile link ${warn && n ? 'warn' : ''}" href="${href}"><b class="num">${fmtNum(n)}</b><span>${label}</span></a>`;
      mount(
        box,
        html`<section class="stat-tiles">
            ${tile(pend, 'por verificar', '#/coordinacion?tab=verificacion', true)}
            ${tile(s.reports, 'denuncias abiertas', '#/coordinacion?tab=denuncias', true)}
            ${tile(s.incidents, 'entregas con incidencia', '#/coordinacion?tab=entregas', true)}
            ${tile(s.hidden, 'publicaciones ocultas', '#/coordinacion?tab=publicaciones')}
            ${tile(s.users, 'cuentas activas', isAdmin() ? '#/coordinacion?tab=usuarios' : '#/coordinacion')}
            ${tile(s.staff, 'personas del equipo', isAdmin() ? '#/coordinacion?tab=usuarios' : '#/coordinacion')}
          </section>
          <section class="card"><h2 class="sec-title">Cómo trabajar</h2>
            <ul class="small stack-tight">
              <li>Verifica primero las necesidades críticas: llama o confirma con alguien de la zona antes de marcarla como verificada.</li>
              <li>Si falta información, usa «Pedir más información»: la persona recibe el motivo.</li>
              <li>No verifiques lo que publicaste tú o tu organización; el sistema no te deja.</li>
              <li>Ante datos personales expuestos, oculta primero y luego investiga.</li>
            </ul></section>`,
      );
    },
    2,
  );
}

function drawQueue(box: HTMLElement) {
  const load = () =>
    loadInto(
      box,
      () => api.get<{ needs: QueueRow[]; donations: QueueRow[]; organizations: QueueRow[] }>('/verifications/queue'),
      (r) => {
        const section = (title: string, rows: QueueRow[], entity: 'need' | 'donation' | 'organization') =>
          html`<section class="card flush"><h2 class="sec-title">${title} <span class="muted num">${rows.length}</span></h2>
            ${rows.length
              ? html`<ul class="rows">${rows.map(
                  (x) => html`<li class="queue-row">
                    <div class="row-main"><a class="row-title" href="${ENTITY_LINK[entity](x.id)}">${x.title}</a>
                      <span class="row-sub">${x.province_code ? placeLabel(x.province_code, x.canton_code) : 'Sin provincia'} · ${timeAgo(x.created_at)}${x.kind ? ` · ${orgKindLabel(x.kind)}` : ''}${x.ruc ? ` · RUC ${x.ruc}` : ''}</span>
                      <span class="row-tags">${x.urgency ? urgencyTag(x.urgency) : ''}${verificationTag(x.verification_status)}</span></div>
                    <div class="btn-row">
                      <button class="btn btn-primary btn-sm" type="button" data-v="${entity}:${x.id}:verificada">${icon('check')} Verificar</button>
                      <button class="btn btn-secondary btn-sm" type="button" data-v="${entity}:${x.id}:en_revision">Pedir información</button>
                      <button class="btn btn-ghost btn-sm" type="button" data-v="${entity}:${x.id}:rechazada">Rechazar</button>
                    </div></li>`,
                )}</ul>`
              : html`<p class="pad muted small">Nada pendiente.</p>`}</section>`;
        mount(
          box,
          html`<p class="hint">Abre cada una para revisar los detalles antes de decidir.</p>
            ${section('Necesidades', r.needs, 'need')}${section('Organizaciones', r.organizations, 'organization')}${section('Donaciones', r.donations, 'donation')}`,
        );
      },
      4,
    );
  load();
  return on(box, 'click', '[data-v]', async (_e, btn) => {
    const [entity_type, entity_id, status] = (btn.dataset.v ?? '').split(':');
    let reason = '';
    if (status !== 'verificada') {
      const r = await askDialog({
        title: status === 'rechazada' ? 'Rechazar' : 'Pedir más información',
        text: 'La persona recibirá este mensaje.',
        field: status === 'rechazada' ? 'Motivo del rechazo' : 'Qué información falta',
        required: true,
        confirm: status === 'rechazada' ? 'Rechazar' : 'Enviar',
        danger: status === 'rechazada',
      });
      if (!r) return;
      reason = r;
    }
    busy(btn as HTMLButtonElement);
    try {
      await api.post('/verifications', { entity_type, entity_id, status, reason: reason || undefined });
      toast('Revisión guardada.');
      load();
    } catch (err) {
      toast((err as Error).message, 'error', 7000);
      busy(btn as HTMLButtonElement, false);
    }
  });
}

function drawReports(box: HTMLElement) {
  mount(
    box,
    html`<form class="inline-form" data-rfilter><label class="field"><span class="label">Estado</span><select class="select" name="status">${selectOptions(
        [
          { value: 'abierta', label: 'Abiertas' },
          { value: 'resuelta', label: 'Resueltas' },
          { value: 'descartada', label: 'Descartadas' },
        ],
        'abierta',
      )}</select></label></form><div data-rlist></div>`,
  );
  const list = $('[data-rlist]', box)!;
  const form = $<HTMLFormElement>('[data-rfilter]', box)!;
  const load = () =>
    loadInto(
      list,
      () => api.get<{ items: ReportRow[] }>(`/reports?status=${readForm(form).status}`),
      (r) =>
        mount(
          list,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(
                (x) => html`<li class="queue-row">
                  <div class="row-main"><span class="row-sub">${ENTITY_LABEL[x.entity_type] ?? x.entity_type} · ${timeAgo(x.created_at)}</span>
                    ${ENTITY_LINK[x.entity_type] ? html`<a class="row-title" href="${ENTITY_LINK[x.entity_type](x.entity_id)}">${x.entity_title ?? '(sin título)'}</a>` : html`<span class="row-title">${(x.entity_title ?? '').slice(0, 140)}</span>`}
                    <span class="row-tags"><span class="tag bad">${REPORT_REASON_LABELS[x.reason as ReportReason] ?? x.reason}</span></span>
                    ${x.details ? html`<p class="quote">${x.details}</p>` : ''}
                    ${x.resolution ? html`<p class="small muted">Resolución: ${x.resolution}</p>` : ''}</div>
                  ${x.status === 'abierta'
                    ? html`<div class="btn-row">
                        <button class="btn btn-danger btn-sm" type="button" data-r="${x.id}:resuelta:hide">${icon('eyeOff')} Ocultar y resolver</button>
                        <button class="btn btn-secondary btn-sm" type="button" data-r="${x.id}:resuelta:">Resolver</button>
                        <button class="btn btn-ghost btn-sm" type="button" data-r="${x.id}:descartada:">Descartar</button></div>`
                    : ''}</li>`,
              )}</ul></div>`
            : emptyState('flag', 'No hay denuncias aquí', 'Cuando alguien denuncie algo, aparecerá en esta lista.'),
        ),
      3,
    );
  load();
  const offs = [
    listen(form, 'change', load),
    on(box, 'click', '[data-r]', async (_e, btn) => {
      const [id, status, hide] = (btn.dataset.r ?? '').split(':');
      const resolution = await askDialog({
        title: hide ? 'Ocultar el contenido' : status === 'resuelta' ? 'Resolver la denuncia' : 'Descartar la denuncia',
        field: 'Nota (queda en el historial)',
        confirm: 'Confirmar',
        danger: Boolean(hide),
      });
      if (resolution === null) return;
      busy(btn as HTMLButtonElement);
      try {
        await api.patch(`/reports/${id}`, { status, resolution: resolution || undefined, hide: Boolean(hide) });
        toast('Listo.');
        load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
        busy(btn as HTMLButtonElement, false);
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}

function drawPublications(box: HTMLElement) {
  mount(
    box,
    html`<form class="card filters-card" data-pfilter>
        <div class="filter-grid">
          <label class="field"><span class="label">Tipo</span><select class="select" name="kind">${selectOptions(
            [
              { value: 'need', label: 'Necesidades' },
              { value: 'donation', label: 'Donaciones' },
            ],
            'need',
          )}</select></label>
          <label class="field"><span class="label">Buscar</span><input class="input" name="q" type="search" placeholder="Título" /></label>
        </div>
        <label class="check"><input type="checkbox" name="hidden" value="1" /> Solo ocultas</label>
      </form><div data-plist></div>`,
  );
  const form = $<HTMLFormElement>('[data-pfilter]', box)!;
  const list = $('[data-plist]', box)!;
  const load = () => {
    const v = readForm(form);
    const p = new URLSearchParams({ kind: v.kind, ...(v.q ? { q: v.q } : {}), ...(v.hidden ? { hidden: '1' } : {}) });
    loadInto(
      list,
      () => api.get<{ items: (Pub & { hidden: boolean })[] }>(`/admin/publications?${p}`),
      (r) =>
        mount(
          list,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(
                (x) => html`<li class="queue-row"><div class="row-main">
                    <a class="row-title" href="#/${x.kind === 'need' ? 'necesidad' : 'donacion'}/${x.id}">${x.title}</a>
                    <span class="row-sub">${placeLabel(x.province_code, x.canton_code)} · ${timeAgo(x.updated_at)}</span>
                    <span class="row-tags">${pubStatusTag(x.kind, x.status)}${verificationTag(x.verification_status)}${x.hidden ? html`<span class="tag bad">Oculta</span>` : ''}</span></div>
                  <div class="btn-row"><button class="btn ${x.hidden ? 'btn-secondary' : 'btn-ghost'} btn-sm" type="button" data-hide="${x.kind}:${x.id}:${x.hidden ? '0' : '1'}">${icon(x.hidden ? 'eye' : 'eyeOff')} ${x.hidden ? 'Mostrar' : 'Ocultar'}</button></div></li>`,
              )}</ul></div>`
            : emptyState('search', 'Sin resultados', 'Prueba con otro filtro.'),
        ),
      4,
    );
  };
  load();
  let t = 0;
  const offs = [
    listen(form, 'change', load),
    listen(form, 'input', () => {
      clearTimeout(t);
      t = window.setTimeout(load, 400);
    }),
    on(box, 'click', '[data-hide]', async (_e, btn) => {
      const [entity_type, id, h] = (btn.dataset.hide ?? '').split(':');
      const reason = await askDialog({ title: h === '1' ? 'Ocultar publicación' : 'Mostrar de nuevo', field: 'Motivo (queda en el historial)', confirm: 'Confirmar', danger: h === '1' });
      if (reason === null) return;
      busy(btn as HTMLButtonElement);
      try {
        await api.post('/admin/hide', { entity_type, id, hidden: h === '1', reason: reason || undefined });
        load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
        busy(btn as HTMLButtonElement, false);
      }
    }),
  ];
  return () => {
    clearTimeout(t);
    offs.forEach((o) => o());
  };
}

function drawDeliveries(box: HTMLElement) {
  mount(
    box,
    html`<form class="inline-form" data-dfilter><label class="field"><span class="label">Estado</span><select class="select" name="status">${selectOptions(
        [
          { value: '', label: 'Todas (recientes)' },
          { value: 'con_incidencia', label: 'Con incidencia' },
          { value: 'pendiente_coordinacion', label: 'Pendientes de coordinación' },
          { value: 'en_transito', label: 'En tránsito' },
          { value: 'recibida_parcial', label: 'Recibidas en parte' },
        ],
        '',
      )}</select></label></form><div data-dlist></div>`,
  );
  const form = $<HTMLFormElement>('[data-dfilter]', box)!;
  const list = $('[data-dlist]', box)!;
  const load = () =>
    loadInto(
      list,
      () => api.get<{ items: DeliveryListRow[] }>(`/deliveries?scope=all${readForm(form).status ? `&status=${readForm(form).status}` : ''}`),
      (r) =>
        mount(
          list,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(
                (d) => html`<li><a class="row-link compact" href="#/entrega/${d.id}"><span class="ico">${icon('truck')}</span>
                  <span class="row-main"><span class="row-title num">${d.code}</span>
                    <span class="row-sub">${d.donation_title} (${placeLabel(d.donation_province, d.donation_canton)}) → ${d.need_title} (${placeLabel(d.need_province, d.need_canton)})</span>
                    <span class="row-sub">${timeAgo(d.updated_at)}${d.needs_volunteer && !d.transporter_user_id ? ' · busca voluntario' : ''}</span>
                    <span class="row-tags">${deliveryStatusTag(d.status)}</span></span>
                  ${icon('chevron', 'chev')}</a></li>`,
              )}</ul></div>`
            : emptyState('truck', 'Sin entregas', 'No hay entregas con ese estado.'),
        ),
      4,
    );
  load();
  return listen(form, 'change', load);
}

function drawVolunteers(box: HTMLElement) {
  mount(
    box,
    html`<form class="inline-form" data-vfilter><label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions('', 'Todas')}</select></label></form><div data-vlist></div>`,
  );
  const form = $<HTMLFormElement>('[data-vfilter]', box)!;
  const list = $('[data-vlist]', box)!;
  type Vol = { user_id: string; name: string; phone: string; email: string; province_code: string; canton_code: string; availability: string; skills: string; has_vehicle: boolean; vehicle_type: string; capacity_kg: number | null };
  const load = () =>
    loadInto(
      list,
      () => api.get<{ items: Vol[] }>(`/volunteers${readForm(form).province ? `?province=${readForm(form).province}` : ''}`),
      (r) =>
        mount(
          list,
          r.items.length
            ? html`<div class="card flush"><div class="table-wrap"><table class="table">
                <thead><tr><th scope="col">Persona</th><th scope="col">Zona</th><th scope="col">Vehículo</th><th scope="col">Disponibilidad</th><th scope="col">Contacto</th></tr></thead>
                <tbody>${r.items.map(
                  (v) => html`<tr><th scope="row">${v.name}${v.skills ? html`<br /><span class="small muted">${v.skills}</span>` : ''}</th>
                    <td>${v.province_code ? placeLabel(v.province_code, v.canton_code) : '—'}</td>
                    <td>${v.has_vehicle ? `${v.vehicle_type || 'Sí'}${v.capacity_kg ? ` · ${v.capacity_kg} kg` : ''}` : 'No'}</td>
                    <td>${v.availability || '—'}</td>
                    <td>${v.phone ? html`<a href="tel:${v.phone}">${v.phone}</a><br />` : ''}<span class="small">${v.email}</span></td></tr>`,
                )}</tbody></table></div></div>
              <p class="hint">${icon('lock', 'inline-ico')} Datos privados: úsalos solo para coordinar traslados.</p>`
            : emptyState('users', 'Sin personas voluntarias', 'Aún nadie creó su perfil en esta zona.'),
        ),
      4,
    );
  load();
  return listen(form, 'change', load);
}

function drawPoints(box: HTMLElement) {
  mount(
    box,
    html`<div class="btn-row"><a class="btn btn-primary btn-sm" href="#/centro/nuevo">${icon('plus')} Agregar centro</a></div>
      <form class="inline-form" data-cfilter><label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions('', 'Todas')}</select></label></form>
      <div data-clist></div>`,
  );
  const form = $<HTMLFormElement>('[data-cfilter]', box)!;
  const list = $('[data-clist]', box)!;
  const load = () =>
    loadInto(
      list,
      () => api.get<{ items: Point[] }>(`/points${readForm(form).province ? `?province=${readForm(form).province}` : ''}`),
      (r) =>
        mount(
          list,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(
                (p) => html`<li><a class="row-link compact" href="#/centro/${p.id}"><span class="ico">${icon('box')}</span>
                  <span class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${pointTypeLabel(p.type)} · ${placeLabel(p.province_code, p.canton_code)}${p.org_name ? ` · ${p.org_name}` : ''}</span></span>
                  <span class="row-end"><span class="tag ${p.status === 'abierto' ? 'ok' : p.status === 'lleno' ? 'warn' : 'bad'}">${pointStatusLabel(p.status)}</span></span>${icon('chevron', 'chev')}</a></li>`,
              )}</ul></div>`
            : emptyState('box', 'Sin centros', 'Agrega el primero.'),
        ),
      4,
    );
  load();
  return listen(form, 'change', load);
}

function drawUsers(box: HTMLElement) {
  type U = { id: string; name: string; email: string; role: string; active: boolean; phone: string; community_name: string; created_at: string };
  mount(
    box,
    html`<form class="card filters-card" data-ufilter><div class="filter-grid">
        <label class="field"><span class="label">Buscar</span><input class="input" name="q" type="search" placeholder="Nombre o correo" /></label>
        <label class="field"><span class="label">Rol</span><select class="select" name="role">${selectOptions(
          ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
          '',
          'Todos',
        )}</select></label></div></form><div data-ulist></div>`,
  );
  const form = $<HTMLFormElement>('[data-ufilter]', box)!;
  const list = $('[data-ulist]', box)!;
  const load = () => {
    const v = readForm(form);
    const p = new URLSearchParams({ ...(v.q ? { q: v.q } : {}), ...(v.role ? { role: v.role } : {}) });
    loadInto(
      list,
      () => api.get<{ items: U[] }>(`/admin/users?${p}`),
      (r) =>
        mount(
          list,
          html`<div class="card flush"><ul class="rows">${r.items.map(
            (u) => html`<li class="queue-row"><div class="row-main"><span class="row-title">${u.name}${u.id === state.user?.id ? ' (tú)' : ''}</span>
                <span class="row-sub">${u.email}${u.phone ? ` · ${u.phone}` : ''} · desde ${fmtDateTime(u.created_at)}</span>
                <span class="row-tags"><span class="tag ${u.role !== 'ciudadano' ? 'blue' : ''}">${ROLE_LABELS[u.role] ?? u.role}</span>${u.active ? '' : html`<span class="tag bad">Desactivada</span>`}${u.community_name ? html`<span class="tag">${u.community_name}</span>` : ''}</span></div>
              ${u.id !== state.user?.id
                ? html`<div class="btn-row">
                    <label class="sr" for="role-${u.id}">Rol de ${u.name}</label>
                    <select class="select select-sm" id="role-${u.id}" data-urole="${u.id}">${selectOptions(ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })), u.role)}</select>
                    <button class="btn btn-ghost btn-sm" type="button" data-uactive="${u.id}:${u.active ? '0' : '1'}">${u.active ? 'Desactivar' : 'Activar'}</button>
                    <button class="btn btn-ghost btn-sm" type="button" data-upass="${u.id}">Nueva contraseña</button></div>`
                : ''}</li>`,
          )}</ul></div>`,
        ),
      4,
    );
  };
  load();
  let t = 0;
  const offs = [
    listen(form, 'change', load),
    listen(form, 'input', () => {
      clearTimeout(t);
      t = window.setTimeout(load, 400);
    }),
    listen(box, 'change', async (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-urole]');
      if (!sel) return;
      try {
        await api.patch(`/admin/users/${sel.dataset.urole}`, { role: sel.value });
        toast('Rol actualizado.');
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
        load();
      }
    }),
    on(box, 'click', '[data-uactive]', async (_e, btn) => {
      const [id, a] = (btn.dataset.uactive ?? '').split(':');
      if (a === '0') {
        const ok = await askDialog({ title: 'Desactivar la cuenta', text: 'La persona no podrá entrar.', confirm: 'Desactivar', danger: true });
        if (ok === null) return;
      }
      try {
        await api.patch(`/admin/users/${id}`, { active: a === '1' });
        load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
      }
    }),
    on(box, 'click', '[data-upass]', async (_e, btn) => {
      const pw = await askDialog({
        title: 'Restablecer contraseña',
        text: 'Escribe una contraseña temporal (mínimo 8 caracteres) y comunícasela a la persona por un canal seguro. Pídele que la cambie al entrar.',
        field: 'Contraseña temporal',
        required: true,
        confirm: 'Guardar',
      });
      if (!pw) return;
      try {
        await api.post(`/admin/users/${btn.dataset.upass}/password`, { password: pw });
        toast('Contraseña restablecida.');
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
      }
    }),
  ];
  return () => {
    clearTimeout(t);
    offs.forEach((o) => o());
  };
}

function drawCatalog(box: HTMLElement) {
  type P = { id: string; category: string; name: string; default_unit: string; active: boolean };
  mount(
    box,
    html`<form class="card form" data-cadd><h2 class="sec-title">Agregar producto</h2>
        <div class="filter-grid">
          <label class="field"><span class="label">Categoría</span><select class="select" name="category" required>${selectOptions(CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })), 'alimentacion')}</select></label>
          <label class="field"><span class="label">Nombre</span><input class="input" name="name" required minlength="2" maxlength="80" /></label>
          <label class="field"><span class="label">Unidad habitual</span><select class="select" name="default_unit">${selectOptions(UNITS.map((u) => ({ value: u, label: UNIT_LABELS[u] })), 'unidades')}</select></label>
        </div>
        <div><button class="btn btn-primary btn-sm" type="submit">Agregar</button></div></form>
      <div data-clist></div>`,
  );
  const list = $('[data-clist]', box)!;
  const load = () =>
    loadInto(
      list,
      () => api.get<{ items: P[] }>('/admin/catalog'),
      (r) => {
        const groups = CATEGORIES.map((c) => ({ c, items: r.items.filter((p) => p.category === c) })).filter((g) => g.items.length);
        mount(
          list,
          html`${groups.map(
            (g) => html`<section class="card flush"><h2 class="sec-title">${catLabel(g.c)}</h2><ul class="rows">${g.items.map(
              (p) => html`<li class="queue-row"><div class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${unitLabel(p.default_unit)}${p.active ? '' : ' · inactivo'}</span></div>
                <div class="btn-row"><button class="btn btn-ghost btn-sm" type="button" data-cact="${p.id}:${p.active ? '0' : '1'}">${p.active ? 'Desactivar' : 'Activar'}</button></div></li>`,
            )}</ul></section>`,
          )}`,
        );
      },
      4,
    );
  load();
  const form = $<HTMLFormElement>('[data-cadd]', box)!;
  const offs = [
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const btn = $<HTMLButtonElement>('button', form);
      busy(btn);
      try {
        await api.post('/admin/catalog', readForm(form));
        form.reset();
        toast('Producto agregado.');
        load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
      } finally {
        busy(btn, false);
      }
    }),
    on(box, 'click', '[data-cact]', async (_e, btn) => {
      const [id, a] = (btn.dataset.cact ?? '').split(':');
      try {
        await api.patch(`/admin/catalog/${id}`, { active: a === '1' });
        load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}

function drawAudit(box: HTMLElement) {
  type A = { actor_label: string; action: string; entity_type: string; entity_id: string; details: string; created_at: string };
  loadInto(
    box,
    () => api.get<{ items: A[] }>('/admin/audit?limit=200'),
    (r) =>
      mount(
        box,
        r.items.length
          ? html`<div class="card flush"><div class="table-wrap"><table class="table">
              <thead><tr><th scope="col">Cuándo</th><th scope="col">Quién</th><th scope="col">Qué</th><th scope="col">Sobre</th></tr></thead>
              <tbody>${r.items.map(
                (a) => html`<tr><td class="num small">${fmtDateTime(a.created_at)}</td><td>${a.actor_label}</td>
                  <td>${a.action}${a.details ? html`<br /><span class="small muted">${a.details.slice(0, 160)}</span>` : ''}</td>
                  <td>${ENTITY_LINK[a.entity_type] ? html`<a href="${ENTITY_LINK[a.entity_type](a.entity_id)}">${ENTITY_LABEL[a.entity_type] ?? a.entity_type}</a>` : (ENTITY_LABEL[a.entity_type] ?? a.entity_type)}</td></tr>`,
              )}</tbody></table></div></div>`
          : emptyState('clock', 'Sin acciones registradas', ''),
      ),
    6,
  );
}
