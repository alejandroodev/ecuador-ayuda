// Voluntariado: perfil (zona, vehículo, disponibilidad), traslados que buscan voluntario y mis traslados.
import { $, busy, fmtDateTime, html, listen, mount, on, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type DeliveryListRow, type VolunteerProfile, type VolunteerTask } from '../api';
import { deliveryStatusTag, emptyState, loadInto, pageHead, qtyText, skeletonRows } from '../components';
import { bindPlace, optInt, placeFields, readForm, showFormError } from '../forms';
import { setSession, state, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';
import type { Me } from '../api';

export async function voluntariadoView({ root }: ViewContext) {
  mount(root, skeletonRows(4));
  await whenSessionLoaded();
  if (!state.user) {
    mount(
      root,
      html`${pageHead('Voluntariado', 'Pon tus manos o tu vehículo donde hacen falta.')}
        <section class="card stack-tight" aria-labelledby="h-v-calls">
          <h2 class="sec-title" id="h-v-calls">Ir a una minga o un reparto</h2>
          <p>Limpiezas, manos que hacen falta y repartos de ayuda, con lugar y hora. Elige uno y di «Voy»: no necesitas cuenta ni dar tu nombre.</p>
          <div class="btn-row"><a class="btn btn-primary" href="#/llamados">${icon('broom')} Ver llamados</a></div>
        </section>
        <section class="card stack-tight" aria-labelledby="h-v-moves">
          <h2 class="sec-title" id="h-v-moves">Llevar ayuda de un lugar a otro</h2>
          <p>Si tienes vehículo o tiempo para mover donaciones, crea tu perfil de voluntariado. Verás los traslados que buscan a alguien en tu zona y podrás tomarlos.</p>
          <p class="small muted">Para tomar traslados necesitas una cuenta: así las partes saben quién lleva su ayuda.</p>
          <div class="btn-row"><a class="btn btn-secondary" href="#/entrar?next=${encodeURIComponent('/voluntariado')}">Entrar o crear cuenta</a></div>
        </section>`,
    );
    return;
  }
  let profile: VolunteerProfile | null = null;
  try {
    profile = (await api.get<{ profile: VolunteerProfile | null }>('/volunteers/me')).profile;
  } catch {
    profile = null;
  }
  const p = profile;
  mount(
    root,
    html`${pageHead('Voluntariado', 'Traslados que necesitan a alguien que lleve la ayuda.')}
      <div class="cols">
        <div class="stack">
          <section class="card flush" aria-labelledby="h-tasks">
            <h2 class="sec-title" id="h-tasks">Traslados disponibles${p?.province_code ? html` <span class="muted small">en tu provincia</span>` : ''}</h2>
            ${p ? html`<div data-tasks></div>` : html`<p class="pad muted">Completa tu perfil para ver los traslados.</p>`}
          </section>
          <section class="card flush" aria-labelledby="h-mine">
            <h2 class="sec-title" id="h-mine">Mis traslados</h2>
            <div data-mine></div>
          </section>
        </div>
        <div class="stack">
          <form class="card form" data-vprofile>
            <h2 class="sec-title">${p ? 'Mi perfil de voluntariado' : 'Crear mi perfil de voluntariado'}</h2>
            ${placeFields({ province: p?.province_code || null, canton: p?.canton_code || null, required: false, id: 'v' })}
            <div class="field"><label for="v-av">Cuándo puedes <span class="hint">(opcional)</span></label>
              <input class="input" id="v-av" name="availability" maxlength="200" placeholder="Ej.: fines de semana, tardes" value="${p?.availability ?? ''}" /></div>
            <div class="field"><label for="v-sk">Qué sabes hacer <span class="hint">(opcional)</span></label>
              <input class="input" id="v-sk" name="skills" maxlength="300" placeholder="Ej.: primeros auxilios, cocina, carga" value="${p?.skills ?? ''}" /></div>
            <label class="check"><input type="checkbox" name="has_vehicle" ${p?.has_vehicle ? 'checked' : ''} /> <span>Tengo vehículo</span></label>
            <div class="two">
              <div class="field"><label for="v-vt">Tipo de vehículo</label><input class="input" id="v-vt" name="vehicle_type" maxlength="80" placeholder="Camioneta, moto…" value="${p?.vehicle_type ?? ''}" /></div>
              <div class="field"><label for="v-cap">Carga (kg aprox.)</label><input class="input num" id="v-cap" name="capacity_kg" type="number" min="0" max="100000" value="${p?.capacity_kg ?? ''}" /></div>
            </div>
            ${p ? html`<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} /> <span>Estoy disponible ahora</span></label>` : ''}
            <p class="privacy">${icon('lock')}<span>Tu teléfono y correo solo los ve el equipo de coordinación para organizar traslados.</span></p>
            <div><button class="btn btn-primary" type="submit">${p ? 'Guardar' : 'Crear perfil'}</button></div>
          </form>
        </div>
      </div>`,
  );

  const tasks = $('[data-tasks]', root);
  const loadTasks = () =>
    tasks &&
    loadInto(
      tasks,
      () => api.get<{ items: VolunteerTask[] }>(`/deliveries?scope=tasks${p?.province_code ? `&province=${p.province_code}` : ''}`),
      (r) =>
        mount(
          tasks,
          r.items.length
            ? html`<ul class="rows">${r.items.map(
                (t) => html`<li class="task">
                  <div class="task-main"><b>${t.from} → ${t.to}</b>
                    <span class="row-sub">${t.lines.map((l) => `${l.label}: ${qtyText(l.qty, l.unit)}`).join(' · ')}</span>
                    <span class="row-sub">${t.planned_at ? `Previsto: ${fmtDateTime(t.planned_at)}` : 'Fecha por acordar'} · <span class="num">${t.code}</span></span></div>
                  <button class="btn btn-primary btn-sm" type="button" data-take="${t.id}">${icon('truck')} Yo lo llevo</button>
                </li>`,
              )}</ul>`
            : emptyState('truck', 'No hay traslados pendientes', p?.province_code ? 'Por ahora nadie en tu provincia busca transporte. Te avisaremos.' : 'Por ahora nadie busca transporte.'),
        ),
      3,
    );
  const mine = $('[data-mine]', root)!;
  const loadMine = () =>
    loadInto(
      mine,
      () => api.get<{ items: DeliveryListRow[] }>('/deliveries?scope=mine'),
      (r) => {
        const items = r.items.filter((d) => d.transporter_user_id === state.user?.id);
        mount(
          mine,
          items.length
            ? html`<ul class="rows">${items.map(
                (d) => html`<li><a class="row-link compact" href="#/entrega/${d.id}"><span class="ico">${icon('truck')}</span>
                  <span class="row-main"><span class="row-title num">${d.code}</span><span class="row-sub">${d.donation_title} → ${d.need_title}</span>
                  <span class="row-sub">Actualizada ${timeAgo(d.updated_at)}</span><span class="row-tags">${deliveryStatusTag(d.status)}</span></span>${icon('chevron', 'chev')}</a></li>`,
              )}</ul>`
            : html`<p class="pad muted small">Aún no tomaste traslados.</p>`,
        );
      },
      2,
    );
  loadTasks();
  loadMine();

  const form = $<HTMLFormElement>('[data-vprofile]', root)!;
  const offs = [
    bindPlace(root),
    on(root, 'click', '[data-take]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await api.post(`/deliveries/${btn.dataset.take}/take`);
        toast('¡Gracias! Ahora coordina con las partes.');
        navigate(`/entrega/${btn.dataset.take}`);
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        busy(btn as HTMLButtonElement, false);
        loadTasks();
      }
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      const v = readForm(form);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        await api.put('/volunteers/me', {
          province_code: v.province_code ?? '',
          canton_code: v.canton_code ?? '',
          availability: v.availability,
          skills: v.skills,
          has_vehicle: v.has_vehicle === 'on',
          vehicle_type: v.vehicle_type,
          capacity_kg: optInt(v.capacity_kg),
          active: p ? v.active === 'on' : true,
        });
        const me = await api.get<Me>('/auth/me').catch(() => null);
        if (me) setSession(me);
        toast('Perfil guardado.');
        navigate('/voluntariado');
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo guardar.');
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}
