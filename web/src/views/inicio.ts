// Inicio: en los primeros segundos, cada quien se encuentra a sí mismo en uno de dos lados
// («Necesito ayuda» o «Quiero ayudar») con lo que puede hacer; después, cómo funciona, lo más urgente
// y una lista corta de lo que pasa ahora, donde cada cifra lleva a su página.
import { $, fmtNum, html, mount, whenVisible, type Html } from '../dom';
import { icon } from '../icons';
import { api, type Pub } from '../api';
import { links } from '../links';
import { loadInto, loadStats, processSteps, pubRow, skeletonRows } from '../components';
import { state, subscribe } from '../state';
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
      </div>
      <section class="card how" aria-labelledby="h-how">
        <h2 class="sec-title" id="h-how">Así funciona</h2>
        ${processSteps('any')}
      </section>
      <div class="now-grid" data-now-grid>
        <section class="card flush" aria-labelledby="h-urg" data-urg-card hidden>
          <h2 class="sec-title" id="h-urg"><span data-urg-title>Lo más urgente</span><a href="#/necesidades?sort=urgencia">Ver todas</a></h2>
          <div data-urg></div>
        </section>
        <section class="card flush" aria-labelledby="h-now">
          <h2 class="sec-title" id="h-now">Ahora en Ecuador</h2>
          <div data-now></div>
        </section>
      </div>`,
  );

  // «Lo tuyo» aparece en cuanto se sabe que hay sesión o algo publicado; el número de emergencias, cuando llega la configuración.
  const renderMine = () => mount($('[data-mine]', root)!, mineRow());
  const renderSos = () => mount($('[data-sos]', root)!, sosLink());
  window.addEventListener('ea:links', renderMine);
  const unsubs = [subscribe('user', renderMine), subscribe('config', renderSos)];

  // Lo de abajo se descarga cuando la persona llega ahí (con mala señal, lo primero carga antes).
  const later: (() => void)[] = [];
  const grid = $('[data-now-grid]', root)!;

  // Lo más urgente: tres necesidades (las cercanas, si el teléfono sabe dónde está). Sin necesidades, no se muestra.
  const urgCard = $('[data-urg-card]', root)!;
  const urgBox = $('[data-urg]', root)!;
  later.push(whenVisible(grid, () => {
    const loc = state.location;
    if (loc) $('[data-urg-title]', root)!.textContent = `Cerca de ${loc.name}`;
    const q = loc ? `sort=cerca&lat=${loc.lat}&lng=${loc.lng}` : 'sort=urgencia';
    api
      .get<{ items: Pub[]; total: number }>(`/needs?${q}&limit=3`)
      .then((r) => {
        if (!r.items.length) return;
        mount(urgBox, html`<ul class="rows">${r.items.map(pubRow)}</ul>`);
        urgCard.hidden = false;
        grid.classList.add('two');
      })
      .catch(() => undefined);
  }));

  // Ahora en Ecuador: cada fila es una cifra que lleva a su página (necesidades, zonas, llamados, donaciones…).
  const nowBox = $('[data-now]', root)!;
  const calls = html`<li>${doorLink('#/llamados', 'broom', 'Mingas y repartos', 'Llamados con lugar y hora: di «Voy»')}</li>`;
  const stat = (href: string, ico: string, title: string, sub: string, n?: number) =>
    html`<li>${doorLink(href, ico, title, sub, html`${n !== undefined ? html`<span class="row-end"><b class="num now-n">${fmtNum(n)}</b></span>` : ''}${icon('chevron', 'chev')}`)}</li>`;
  mount(nowBox, skeletonRows(4));
  later.push(whenVisible(nowBox, () => loadInto(
    nowBox,
    () => loadStats(),
    (s) => {
      // Al empezar todo está en cero: una frase dice más que una lista de ceros.
      const total =
        s.needs.open + s.needs.covered + s.donations.available + s.deliveries.completed + s.deliveries.active +
        s.organizations.verified + s.points + s.volunteers;
      if (!total) {
        mount(
          nowBox,
          html`<p class="home-empty muted">Todavía no hay actividad. Las cifras aparecen con la primera necesidad o donación publicada.</p>
            <ul class="rows">${calls}</ul>`,
        );
        return;
      }
      mount(
        nowBox,
        html`<ul class="rows">
          ${stat('#/necesidades?sort=urgencia', 'hand', 'Necesidades abiertas', s.needs.critical ? `${fmtNum(s.needs.critical)} críticas` : 'Ninguna crítica', s.needs.open)}
          ${s.needs.open ? stat('#/zonas', 'pin', 'Dónde falta más', 'Por cantón: ayuda a varias de una vez') : ''}
          ${calls}
          ${stat('#/donaciones', 'heart', 'Donaciones disponibles', 'Pide lo que te sirva', s.donations.available)}
          ${stat('#/estadisticas', 'truck', 'Entregas recibidas', s.deliveries.active ? `${fmtNum(s.deliveries.active)} en camino` : 'Lo entregado, por provincia', s.deliveries.completed)}
          ${stat('#/organizaciones', 'building', 'Organizaciones verificadas', s.points ? `${fmtNum(s.points)} centros de acopio` : 'Fundaciones, iglesias, juntas', s.organizations.verified)}
        </ul>`,
      );
    },
    4,
  )));

  return () => {
    later.forEach((o) => o());
    unsubs.forEach((o) => o());
    window.removeEventListener('ea:links', renderMine);
  };
}
