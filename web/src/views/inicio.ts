// Inicio: en los primeros segundos, cada quien se encuentra a sí mismo en uno de dos lados
// («Necesito ayuda» o «Quiero ayudar») con lo que puede hacer; después, cómo funciona y lo que pasa ahora.
import { provinceName } from '../../../src/shared/territory';
import { $, busy, fmtNum, html, mount, on, toast, whenVisible, type Html } from '../dom';
import { icon } from '../icons';
import { api, type Call, type Org, type Pub } from '../api';
import { callRow } from '../calls';
import { links } from '../links';
import { savedData } from '../remember';
import { loadInto, loadStats, orgKindLabel, processSteps, pubRow, skeletonRows, verificationTag } from '../components';
import { state, subscribe } from '../state';
import { useGps } from '../location';
import type { ViewContext } from '../router';

/** Una puerta: ícono, qué hacer y, debajo, una línea que dice qué pasa al tocarla. */
const doorLink = (href: string, ico: string, title: string, sub: string, end: Html = icon('chevron', 'chev')) =>
  html`<a class="row-link compact" href="${href}">
    <span class="ico">${icon(ico)}</span>
    <span class="row-main"><span class="row-title">${title}</span><span class="row-sub">${sub}</span></span>
    ${end}</a>`;
const door = (href: string, ico: string, title: string, sub: string) => html`<li>${doorLink(href, ico, title, sub)}</li>`;
/** Emergencias: una fila tranquila (nunca en rojo), con el número que da la configuración. */
const sosLink = () => {
  const n = state.config.emergencyPhone;
  return doorLink(`tel:${n}`, 'phone', `Llamar al ${n}`, 'Si hay riesgo para la vida', html``);
};

/** Quien ya publicó desde este teléfono (o tiene cuenta) ve primero en qué va lo suyo, para no volver a publicarlo. */
function mineRow(): Html {
  const mine = links().filter((l) => l.kind === 'need' || l.kind === 'donation');
  if (!mine.length && !state.user) return html``;
  const sub = mine.length
    ? `«${mine[0].title}»${mine.length > 1 ? ` y ${mine.length - 1} más` : ''}`
    : 'Tus publicaciones y entregas';
  return html`<ul class="card flush rows mine-card">${door('#/mi', 'clock', 'Ver en qué va lo tuyo', sub)}</ul>`;
}

export function inicioView({ root }: ViewContext) {
  mount(
    root,
    html`<div class="home-head">
        <h1>Pide ayuda o ayuda a quien la necesita</h1>
        <p>${icon('lock', 'inline-ico')} Pide o dona sin cuenta. Tu teléfono no se publica.</p>
      </div>
      <div data-mine>${mineRow()}</div>
      <div class="doors">
        <section class="door door-need" aria-labelledby="h-need">
          <h2 class="door-title" id="h-need">Necesito ayuda</h2>
          <div class="card flush door-card">
            <a class="need-cta" href="#/publicar/necesidad">
              <span class="need-cta-ico">${icon('hand')}</span>
              <span class="need-cta-text"><b>Pedir ayuda</b><span>Agua, comida, abrigo o medicinas</span></span>
              ${icon('chevron', 'chev')}
            </a>
            <ul class="rows">
              ${door('#/donaciones', 'heart', 'Ver lo que se está donando', 'Pide lo que te sirva')}
              ${door('#/mapa?capas=points', 'tent', 'Albergues y centros de acopio', 'Los que hay cerca, en el mapa')}
              <li data-sos>${sosLink()}</li>
            </ul>
          </div>
        </section>
        <section class="door door-help" aria-labelledby="h-help">
          <h2 class="door-title" id="h-help">Quiero ayudar</h2>
          <ul class="card flush rows door-card">
            ${door('#/necesidades?sort=urgencia', 'handshake', 'Donar lo que falta', 'Mira qué piden y ofrece lo tuyo')}
            ${door('#/publicar/donacion', 'box', 'Tengo algo para donar', 'Publícalo y que te lo pidan')}
            ${door('#/voluntariado', 'users', 'Ser voluntario', 'Mingas, repartos y traslados')}
            ${door('#/organizaciones', 'building', 'Soy una organización', 'Fundación, iglesia o centro de acopio')}
          </ul>
        </section>
        <section class="card door-track" aria-labelledby="h-track">
          <div class="door-track-text">
            <h2 class="sec-title" id="h-track">Seguir una entrega</h2>
            <p class="small muted" id="home-code-hint">Con el código que te compartieron.</p>
          </div>
          <form class="inline-form" data-track>
            <label class="sr" for="home-code">Código de la entrega</label>
            <input class="input code-input" id="home-code" name="code" placeholder="ENT-XXXXXX" maxlength="12" autocomplete="off" aria-describedby="home-code-hint" required />
            <button class="btn btn-primary" type="submit">Ver</button>
          </form>
        </section>
      </div>
      <section class="card how" aria-labelledby="h-how">
        <h2 class="sec-title" id="h-how">Así funciona</h2>
        ${processSteps('any')}
      </section>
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
          <section class="card flush" aria-labelledby="h-prov">
            <h2 class="sec-title" id="h-prov">Dónde falta más<a href="#/zonas">Por zona</a></h2>
            <div data-prov></div>
          </section>
          <section class="card" aria-labelledby="h-now">
            <h2 class="sec-title" id="h-now">Ahora en Ecuador<a href="#/estadisticas">Estadísticas</a></h2>
            <div data-now></div>
          </section>
          <section class="card flush" aria-labelledby="h-org">
            <h2 class="sec-title" id="h-org">Organizaciones<a href="#/organizaciones">Ver todas</a></h2>
            <div data-org></div>
          </section>
        </div>
      </div>`,
  );

  // «Lo tuyo» aparece en cuanto se sabe que hay sesión o algo publicado; el número de emergencias, cuando llega la configuración.
  const renderMine = () => mount($('[data-mine]', root)!, mineRow());
  const renderSos = () => mount($('[data-sos]', root)!, sosLink());
  window.addEventListener('ea:links', renderMine);
  const unsubs = [subscribe('user', renderMine), subscribe('config', renderSos)];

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
            : html`<p class="home-empty muted">No hay necesidades abiertas por ahora. Cuando alguien publique una, aparecerá aquí.</p>`,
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
          : html`<p class="home-empty muted">No hay llamados por ahora. ¿Organizas una minga o un reparto? <a href="#/llamar">Haz un llamado</a>.</p>`,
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
          : html`<p class="home-empty muted">Aún no hay donaciones publicadas. ¿Tienes algo para dar? <a href="#/publicar/donacion">Publícalo</a>.</p>`,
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
      // Al empezar todo está en cero: una frase dice más que ocho ceros seguidos.
      const total =
        s.needs.open + s.needs.covered + s.donations.available + s.deliveries.completed + s.deliveries.active +
        s.organizations.verified + s.points + s.volunteers;
      if (!total) {
        mount(nowBox, html`<p class="muted">Todavía no hay actividad. Las cifras aparecen con la primera necesidad o donación publicada.</p>`);
        return;
      }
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
        zones.length ? html`<ul class="rows">${zones.map(rows)}</ul>` : html`<p class="home-empty muted">Sin necesidades abiertas por ahora.</p>`,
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
    unsubs.forEach((o) => o());
    window.removeEventListener('ea:links', renderMine);
  };
}
