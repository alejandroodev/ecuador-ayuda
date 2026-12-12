// Ficha pública de una necesidad o una donación: productos con su avance, coincidencias y acciones.
import { $, busy, fmtDate, fmtNum, html, mount, on, timeAgo, toast, untilText, type Html } from '../dom';
import { icon } from '../icons';
import { api, type Match, type PubDetail } from '../api';
import {
  backLink,
  beneficiaryLabel,
  bindCopy,
  bindReport,
  bindVerify,
  deliveryModeLabel,
  distanceText,
  emptyState,
  itemProgress,
  loadInto,
  photoGallery,
  placeOf,
  pubStatusTag,
  publisherText,
  qtyText,
  reportButton,
  shareRow,
  staleTag,
  urgencyTag,
  verificationTag,
  verifyPanel,
} from '../components';
import { placeLabel } from '../../../src/shared/territory';
import { state } from '../state';
import { navigate, type ViewContext } from '../router';

export const necesidadView = (ctx: ViewContext) => fichaView(ctx, 'need');
export const donacionView = (ctx: ViewContext) => fichaView(ctx, 'donation');

function fichaView({ root, params }: ViewContext, kind: 'need' | 'donation') {
  const isNeed = kind === 'need';
  const path = isNeed ? 'necesidad' : 'donacion';
  const id = params.id;
  let offs: (() => void)[] = [];

  const draw = (p: PubDetail) => {
    document.title = `${p.title} · Ecuador Ayuda`;
    const open = isNeed ? ['abierta', 'parcialmente_cubierta'].includes(p.status) : ['disponible', 'parcialmente_comprometida'].includes(p.status);
    const url = `${location.origin}/#/${path}/${p.id}`;
    const facts = isNeed
      ? [
          ['Para', beneficiaryLabel(p.beneficiary_type ?? '')],
          p.people_count ? ['Personas', fmtNum(p.people_count)] : null,
          p.needed_by ? ['Se necesita', untilText(p.needed_by)] : null,
        ]
      : [
          ['Entrega', deliveryModeLabel(p.delivery_mode ?? '')],
          p.point_name ? ['Centro de acopio', p.point_name] : null,
          p.available_from ? ['Disponible desde', fmtDate(p.available_from)] : null,
          p.available_until ? ['Disponible hasta', fmtDate(p.available_until)] : null,
        ];
    const cta = p.viewer.owner
      ? html`<a class="btn btn-primary btn-block" href="#/gestionar/${path}/${p.id}">${icon('edit')} Gestionar mi publicación</a>`
      : !open
        ? html`<p class="muted">${isNeed ? 'Esta necesidad ya no recibe ofrecimientos.' : 'Esta donación ya no está disponible.'}</p>`
        : isNeed
          ? html`<a class="btn btn-primary btn-block" href="#/ofrecer/${p.id}">${icon('heart')} Quiero ayudar</a>
              <p class="hint">Eliges qué y cuánto das. Quien publicó acepta lo que le sirve y coordinan la entrega.</p>
              <a class="btn btn-ghost btn-sm" href="#/zona/${p.province_code}/${p.canton_code}">${icon('pin')} Ayudar también a otras en ${placeLabel(p.province_code, p.canton_code).split(',')[0]}</a>`
          : html`<a class="btn btn-primary btn-block" href="#/pedir/${p.id}">${icon('hand')} Pedir para mi necesidad</a>
              <p class="hint">${p.inventory
                ? 'Es lo que este centro de acopio tiene para dar. Con tu necesidad publicada ves cuánto hay y puedes pedirlo.'
                : 'Necesitas tener publicada una necesidad (con cuenta o con su enlace de gestión).'}</p>
              ${p.inventory && p.point_id ? html`<a class="btn btn-ghost btn-sm" href="#/centro/${p.point_id}">${icon('pin')} Ver el centro</a>` : ''}`;

    mount(
      root,
      html`${backLink(`#/${isNeed ? 'necesidades' : 'donaciones'}`, isNeed ? 'Necesidades' : 'Donaciones')}
        <header class="detail-head">
          <div class="row-tags">${isNeed ? urgencyTag(p.urgency) : ''}${pubStatusTag(kind, p.status)}${verificationTag(p.verification_status)}${p.stale ? staleTag() : ''}</div>
          <h1>${p.title}</h1>
          <p class="muted">${icon('pin', 'inline-ico')} ${placeOf(p)} · Publicada ${timeAgo(p.created_at)} por ${publisherText(p.publisher)}</p>
        </header>
        <div class="cols">
          <div class="stack">
            <section class="card" aria-labelledby="h-items">
              <h2 class="sec-title" id="h-items">${isNeed ? 'Lo que se necesita' : 'Lo que se dona'}</h2>
              <div class="items">${p.items.map((it) => itemProgress(kind, it))}</div>
            </section>
            ${p.description || facts.some(Boolean)
              ? html`<section class="card" aria-labelledby="h-desc">
                  <h2 class="sec-title" id="h-desc">Detalles</h2>
                  ${p.description ? html`<p class="prose pre">${p.description}</p>` : ''}
                  <dl class="facts">${facts.filter((f): f is string[] => Boolean(f && f[1])).map((f) => html`<div><dt>${f[0]}</dt><dd>${f[1]}</dd></div>`)}</dl>
                </section>`
              : ''}
            ${p.photos.length ? html`<section class="card" aria-label="Fotos">${photoGallery(p.photos)}</section>` : ''}
            <section class="card flush" aria-labelledby="h-match">
              <h2 class="sec-title" id="h-match">${isNeed ? 'Donaciones compatibles' : 'Necesidades compatibles'}</h2>
              <div data-matches></div>
            </section>
          </div>
          <div class="stack">
            <section class="card cta-card">${cta}
              ${!p.viewer.owner ? html`<button class="btn btn-secondary btn-block" type="button" data-ask>${icon('chat')} Hacer una pregunta</button>` : ''}
            </section>
            <section class="card" aria-labelledby="h-act">
              <h2 class="sec-title" id="h-act">Actividad</h2>
              <ul class="facts-list">
                <li class="fact-row">${icon('handshake')}<span>Ofrecimientos por responder</span><b class="num">${fmtNum(p.activity.proposed)}</b></li>
                <li class="fact-row">${icon('check')}<span>Compromisos aceptados</span><b class="num">${fmtNum(p.activity.accepted)}</b></li>
                <li class="fact-row">${icon('truck')}<span>Entregas</span><b class="num">${fmtNum(p.activity.deliveries)}</b></li>
                <li class="fact-row">${icon('box')}<span>Entregas recibidas</span><b class="num">${fmtNum(p.activity.received)}</b></li>
              </ul>
              <p class="hint">Confirmada por quien publicó ${timeAgo(p.confirmed_at)}.</p>
            </section>
            <section class="card" aria-labelledby="h-share">
              <h2 class="sec-title" id="h-share">Compartir</h2>
              ${shareRow(url, isNeed ? `Ayuda necesaria: ${p.title} (${placeOf(p)})` : `Donación disponible: ${p.title} (${placeOf(p)})`)}
            </section>
            ${verifyPanel(kind, p.id, p.verification_status)}
            <div>${reportButton(kind, p.id, 'Denunciar esta publicación')}</div>
          </div>
        </div>`,
    );

    const box = $('[data-matches]', root)!;
    loadInto(
      box,
      () => api.get<{ items: Match[] }>(`/${isNeed ? 'needs' : 'donations'}/${id}/matches`),
      (r) =>
        mount(
          box,
          r.items.length
            ? html`<ul class="rows">${r.items.slice(0, 6).map((m) => matchRow(m))}</ul>`
            : emptyState('search', 'Sin coincidencias por ahora', isNeed ? 'Aún no hay donaciones con estos productos.' : 'Aún no hay necesidades con estos productos.'),
        ),
      2,
    );

    offs.forEach((o) => o());
    offs = [
      bindCopy(root),
      bindReport(root),
      bindVerify(root, () => void load()),
      on(root, 'click', '[data-ask]', async (_e, btn) => {
        if (!state.user) {
          navigate(`/entrar?next=${encodeURIComponent(`/${path}/${id}`)}`);
          toast('Para hacer preguntas necesitas una cuenta (así te pueden responder).');
          return;
        }
        busy(btn as HTMLButtonElement);
        try {
          const r = await api.post<{ id: string }>('/conversations', isNeed ? { need_id: id } : { donation_id: id });
          navigate(`/mensajes/${r.id}`);
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
    ];
  };

  const load = () => loadInto(root, () => api.get<PubDetail>(`/${isNeed ? 'needs' : 'donations'}/${id}`), draw, 6);
  void load();
  return () => offs.forEach((o) => o());
}

export function matchRow(m: Match): Html {
  const href = m.pub.kind === 'need' ? `#/necesidad/${m.pub.id}` : `#/donacion/${m.pub.id}`;
  const lines = m.lines
    .filter((l) => l.same_unit && l.qty_suggested > 0)
    .map((l) => `${l.other_label}: ${qtyText(l.qty_suggested, l.unit)}`)
    .slice(0, 3);
  return html`<li><a class="row-link" href="${href}">
    <span class="ico">${icon(m.pub.kind === 'need' ? 'hand' : 'heart')}</span>
    <span class="row-main">
      <span class="row-title">${m.pub.title}</span>
      <span class="row-sub">${lines.length ? lines.join(' · ') : m.lines.map((l) => l.other_label).join(', ')}</span>
      <span class="row-sub">${placeOf(m.pub)}</span>
      <span class="row-tags">${m.pub.urgency ? urgencyTag(m.pub.urgency) : ''}${m.pub.verification_status === 'verificada' ? verificationTag('verificada') : ''}</span>
    </span>
    ${m.pub.distance_km !== null ? html`<span class="row-end num">${distanceText(m.pub.distance_km)}</span>` : ''}
    ${icon('chevron', 'chev')}
  </a></li>`;
}
