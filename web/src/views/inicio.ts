// Inicio: qué es, acciones principales, lo urgente (o lo cercano), llamados, donaciones, resumen y organizaciones.
import { provinceName } from '../../../src/shared/territory';
import { $, busy, fmtNum, html, mount, on, toast, whenVisible } from '../dom';
import { icon } from '../icons';
import { api, type Call, type Org, type Pub } from '../api';
import { callRow } from '../calls';
import { savedData } from '../remember';
import { emptyState, loadInto, loadStats, orgKindLabel, pubRow, skeletonRows, verificationTag } from '../components';
import { state } from '../state';
import { useGps } from '../location';
import type { ViewContext } from '../router';

export function inicioView({ root }: ViewContext) {
  mount(
    root,
    html`<div class="home-head">
        <h1>Ayuda que llega a quien la necesita</h1>
        <p>Publica lo que necesitas o lo que puedes dar. Conectamos necesidades y donaciones por zona y seguimos cada entrega hasta que llega.</p>
      </div>
      <nav class="actions" aria-label="Acciones principales">
        <a class="action primary" href="#/publicar/necesidad">${icon('hand')}<div><b>Necesito ayuda</b><span>Publica lo que falta</span></div></a>
        <a class="action" href="#/necesidades">${icon('heart')}<div><b>Quiero donar</b><span>Elige una necesidad y ofrece</span></div></a>
        <a class="action" href="#/publicar/donacion">${icon('box')}<div><b>Tengo para donar</b><span>Publícalo y que te lo pidan</span></div></a>
        <a class="action" href="#/marcar">${icon('pin')}<div><b>Ya entregué ayuda</b><span>Márcalo en el mapa</span></div></a>
      </nav>
      <div class="cols">
        <div class="stack">
          <section class="card flush" aria-labelledby="h-urg">
            <h2 class="sec-title" id="h-urg"><span data-urg-title></span><a href="#/necesidades?sort=urgencia">Ver todas</a></h2>
            <div class="pad-x" data-urg-tools></div>
            <div data-urg></div>
          </section>
          <section class="card flush" aria-labelledby="h-calls">
            <h2 class="sec-title" id="h-calls">Llamados: mingas y repartos<a href="#/llamados">Ver todos</a></h2>
            <div data-calls></div>
          </section>
          <section class="card flush" aria-labelledby="h-don">
            <h2 class="sec-title" id="h-don">Donaciones disponibles<a href="#/donaciones">Ver todas</a></h2>
            <div data-don></div>
          </section>
        </div>
        <div class="stack">
          <section class="card" aria-labelledby="h-now">
            <h2 class="sec-title" id="h-now">Ahora en Ecuador<a href="#/estadisticas">Estadísticas</a></h2>
            <div data-now></div>
          </section>
          <section class="card flush" aria-labelledby="h-prov">
            <h2 class="sec-title" id="h-prov">Dónde falta más<a href="#/zonas">Por zona</a></h2>
            <div data-prov></div>
          </section>
          <section class="card flush" aria-labelledby="h-org">
            <h2 class="sec-title" id="h-org">Organizaciones<a href="#/organizaciones">Ver todas</a></h2>
            <div data-org></div>
          </section>
          <form class="card track-form" data-track>
            <label class="sec-title" for="home-code">Seguir una entrega</label>
            <div class="inline-form">
              <input class="input code-input" id="home-code" name="code" placeholder="ENT-XXXXXX" maxlength="12" autocomplete="off" required />
              <button class="btn btn-primary" type="submit">Ver</button>
            </div>
          </form>
        </div>
      </div>`,
  );

  const urgBox = $('[data-urg]', root)!;
  const loadUrgent = () => {
    const loc = state.location;
    $('[data-urg-title]', root)!.textContent = loc ? `Necesidades cerca de ${loc.name}` : 'Necesidades urgentes';
    mount(
      $('[data-urg-tools]', root)!,
      loc ? html`` : html`<button class="btn btn-secondary btn-sm" type="button" data-near>${icon('locate')} Ver las de mi zona</button>`,
    );
    const q = loc ? `sort=cerca&lat=${loc.lat}&lng=${loc.lng}` : 'sort=urgencia';
    loadInto(
      urgBox,
      () => api.get<{ items: Pub[]; total: number }>(`/needs?${q}&limit=6`),
      (r) =>
        mount(
          urgBox,
          r.items.length
            ? html`<ul class="rows">${r.items.map(pubRow)}</ul>`
            : emptyState('check', 'No hay necesidades abiertas', 'Cuando alguien publique una necesidad aparecerá aquí.'),
        ),
      4,
    );
  };
  loadUrgent();

  // Lo que está más abajo se descarga cuando la persona llega ahí (con mala señal, lo primero carga antes).
  const later: (() => void)[] = [];
  const lazyLoad = (box: HTMLElement, rows: number, run: () => void) => {
    mount(box, skeletonRows(rows));
    later.push(whenVisible(box, run));
  };
  // Los próximos llamados: primero los de la provincia que este teléfono recuerda, si hay alguno.
  const callBox = $('[data-calls]', root)!;
  const myProv = savedData().province_code ?? '';
  lazyLoad(callBox, 2, () => loadInto(
    callBox,
    async () => {
      const near = myProv ? await api.get<{ items: Call[] }>(`/calls?limit=3&province=${myProv}`) : { items: [] as Call[] };
      return near.items.length ? near : api.get<{ items: Call[] }>('/calls?limit=3');
    },
    (r) =>
      mount(
        callBox,
        r.items.length
          ? html`<ul class="rows">${r.items.map(callRow)}</ul>`
          : html`<p class="pad muted small">No hay llamados por ahora. ¿Organizas una minga o un reparto? <a href="#/llamar">Haz un llamado</a>.</p>`,
      ),
    2,
  ));

  const donBox = $('[data-don]', root)!;
  lazyLoad(donBox, 3, () => loadInto(
    donBox,
    () => api.get<{ items: Pub[] }>('/donations?limit=4'),
    (r) =>
      mount(
        donBox,
        r.items.length
          ? html`<ul class="rows">${r.items.map(pubRow)}</ul>`
          : emptyState('box', 'Aún no hay donaciones publicadas', '¿Tienes algo para dar?', html`<a class="btn btn-primary btn-sm" href="#/publicar/donacion">Publicar una donación</a>`),
      ),
    3,
  ));

  const nowBox = $('[data-now]', root)!;
  const provBox = $('[data-prov]', root)!;
  lazyLoad(nowBox, 5, () => loadInto(
    nowBox,
    () => loadStats(),
    (s) => {
      const row = (ico: string, label: string, n: number, sub = '') =>
        html`<li class="fact-row">${icon(ico)}<span>${label}${sub ? html` <span class="muted">${sub}</span>` : ''}</span><b class="num">${fmtNum(n)}</b></li>`;
      mount(
        nowBox,
        html`<ul class="facts-list">
          ${row('hand', 'Necesidades abiertas', s.needs.open, s.needs.critical ? `· ${fmtNum(s.needs.critical)} críticas` : '')}
          ${row('check', 'Necesidades cubiertas', s.needs.covered)}
          ${row('heart', 'Donaciones disponibles', s.donations.available)}
          ${row('truck', 'Entregas recibidas', s.deliveries.completed, s.deliveries.active ? `· ${fmtNum(s.deliveries.active)} en curso` : '')}
          ${s.deliveries.distributed_at_points ? row('hand', 'Repartos en centros de acopio', s.deliveries.distributed_at_points) : ''}
          ${row('building', 'Organizaciones verificadas', s.organizations.verified)}
          ${row('box', 'Centros de acopio', s.points)}
          ${row('users', 'Voluntarios', s.volunteers)}
        </ul>`,
      );
    },
    5,
  ));
  // Dónde falta más, por cantón: cada zona lleva a ayudar a varias necesidades de una vez.
  lazyLoad(provBox, 3, () => loadInto(
    provBox,
    async () => {
      const m = await import('./zonas');
      return { rows: m.zoneRow, zones: (await m.loadZones()).items.slice(0, 4) };
    },
    ({ rows, zones }) =>
      mount(
        provBox,
        zones.length ? html`<ul class="rows">${zones.map(rows)}</ul>` : html`<p class="pad muted">Sin necesidades abiertas por ahora.</p>`,
      ),
    3,
  ));

  const orgBox = $('[data-org]', root)!;
  lazyLoad(orgBox, 3, () => loadInto(
    orgBox,
    () => api.get<{ items: Org[] }>('/organizations?limit=5'),
    (r) =>
      mount(
        orgBox,
        r.items.length
          ? html`<ul class="rows">${r.items.map(
              (o) => html`<li><a class="row-link compact" href="#/organizacion/${o.id}">
                <span class="ico">${icon('building')}</span>
                <span class="row-main"><span class="row-title">${o.name}</span>
                  <span class="row-sub">${orgKindLabel(o.kind)}${o.province_code ? ` · ${provinceName(o.province_code)}` : ''}</span>
                  ${o.verification_status === 'verificada' ? html`<span class="row-tags">${verificationTag('verificada')}</span>` : ''}</span>
                ${icon('chevron', 'chev')}</a></li>`,
            )}</ul>
            <div class="pad"><a class="btn btn-ghost btn-sm" href="#/organizaciones/nueva">${icon('plus')} Registrar tu organización</a></div>`
          : html`<div class="pad"><p class="muted">Aún no hay organizaciones registradas.</p>
              <a class="btn btn-secondary btn-sm" href="#/organizaciones/nueva">Registrar una organización</a></div>`,
      ),
    3,
  ));

  const offs = [
    on(root, 'click', '[data-near]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await useGps();
        loadUrgent();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
        busy(btn as HTMLButtonElement, false);
      }
    }),
    on<SubmitEvent>(root, 'submit', '[data-track]', (e, form) => {
      e.preventDefault();
      const code = ((form as HTMLFormElement).elements.namedItem('code') as HTMLInputElement).value.trim().toUpperCase();
      if (code) location.hash = `/seguimiento/${encodeURIComponent(code)}`;
    }),
  ];
  return () => {
    offs.forEach((o) => o());
    later.forEach((o) => o());
  };
}
