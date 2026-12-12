// Gestionar una publicación (con cuenta o con el enlace de gestión): responder ofrecimientos,
// coordinar con la otra parte, programar y seguir entregas, editar cantidades y datos, fotos e historial.
import {
  BENEFICIARY_LABELS,
  BENEFICIARY_TYPES,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  MAX_PHOTOS,
  URGENCIES,
  URGENCY_LABELS,
  VERIFICATION_LABELS,
  needsPhoto,
} from '../../../src/shared/constants';
import { placeLabel } from '../../../src/shared/territory';
import {
  $,
  $$,
  busy,
  directionsUrl,
  fmtDateTime,
  fmtNum,
  html,
  isoToDate,
  localToIso,
  mount,
  on,
  timeAgo,
  toast,
  whatsappTo,
  whatsappUrl,
  type Html,
} from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type Commitment, type Manage, type Match, type PrivatePub } from '../api';
import {
  askDialog,
  bindCopy,
  commitmentTag,
  deliveryStatusTag,
  emptyState,
  errorBox,
  invalidate,
  itemProgress,
  loadCatalog,
  loadInto,
  placeOf,
  pubStatusTag,
  qtyText,
  skeletonRows,
  staleTag,
  todoCard,
  transportLabel,
  unitLabel,
  urgencyTag,
  verificationTag,
  type Todo,
} from '../components';
import { choiceGroup, itemsEditor, optInt, photoPicker, readForm, selectOptions, showFormError, uploadPicked } from '../forms';
import { links, manageUrl, pathKind, saveLink, type PubKind } from '../links';
import { state } from '../state';
import { navigate, type ViewContext } from '../router';

const MOVEMENT_LABELS: Record<string, string> = {
  publicacion: 'Publicado',
  ajuste: 'Cantidad ajustada',
  compromiso: 'Comprometido',
  liberacion: 'Liberado',
  despacho: 'Despachado',
  recepcion: 'Recibido',
};

export async function gestionarView({ root, params, query }: ViewContext) {
  const kind = pathKind(params.tipo);
  if (!kind) {
    navigate('/');
    return;
  }
  const isNeed = kind === 'need';
  const id = params.id;
  const path = isNeed ? 'necesidad' : 'donacion';
  const api0 = isNeed ? '/needs' : '/donations';
  const mySide = isNeed ? 'beneficiario' : 'donante';

  // El enlace secreto llega en ?t=: se guarda en el teléfono y se quita de la dirección.
  const t = query.get('t');
  if (t && /^[A-Za-z0-9_-]{20,64}$/.test(t)) {
    saveLink({ kind, id, token: t, title: links().find((l) => l.id === id)?.title ?? '' });
    history.replaceState(null, '', `#/gestionar/${path}/${id}`);
  }

  let offs: (() => void)[] = [];
  let editor: ReturnType<typeof itemsEditor> | null = null;
  let picker: ReturnType<typeof photoPicker> | null = null;
  const cleanupParts = () => {
    offs.forEach((o) => o());
    offs = [];
    editor?.destroy();
    editor = null;
    picker?.destroy();
    picker = null;
  };

  const load = async () => {
    mount(root, skeletonRows(6));
    try {
      const m = await api.get<Manage>(`${api0}/${id}/manage`);
      draw(m);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        mount(
          root,
          html`<div class="card login-needed">
            ${emptyState(
              'lock',
              'No tienes acceso a esta publicación',
              'Para gestionarla entra con la cuenta con la que publicaste, o abre el enlace de gestión que recibiste al publicar.',
              html`<div class="btn-row"><a class="btn btn-primary" href="#/entrar?next=${encodeURIComponent(`/gestionar/${path}/${id}`)}">Entrar</a>
                <a class="btn btn-secondary" href="#/${path}/${id}">Ver la publicación</a></div>`,
            )}</div>`,
        );
        return;
      }
      mount(root, errorBox(err));
      $('[data-retry]', root)?.addEventListener('click', () => void load(), { once: true });
    }
  };

  const draw = (m: Manage) => {
    cleanupParts();
    const p = m.pub;
    document.title = `Gestionar: ${p.title} · Ecuador Ayuda`;
    const owner = m.viewer.owner;
    const canRespond = owner || m.viewer.staff;
    const otherKind: PubKind = isNeed ? 'donation' : 'need';
    const otherPath = isNeed ? 'donacion' : 'necesidad';
    const otherOf = (c: Commitment) => (isNeed ? c.donation_id : c.need_id);
    const toRespond = m.commitments.filter((c) => c.status === 'propuesto' && c.proposed_by !== mySide);
    const coord = m.commitments.filter((c) => c.status === 'aceptado' || c.status === 'cumplido' || (c.status === 'propuesto' && c.proposed_by === mySide));
    const closed = m.commitments.filter((c) => c.status === 'rechazado' || c.status === 'cancelado');
    // Lo que propuso la otra parte, agrupado por publicación: se responde todo junto.
    const respondMap = new Map<string, Commitment[]>();
    for (const c of toRespond) {
      const k = otherOf(c);
      if (!respondMap.has(k)) respondMap.set(k, []);
      respondMap.get(k)!.push(c);
    }
    const respondGroups = [...respondMap.values()];
    const groups = new Map<string, Commitment[]>();
    for (const c of coord) {
      const k = otherOf(c);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(c);
    }
    const link = links().find((l) => l.id === id);
    const lastVerification = m.verifications[0];
    const open = isNeed ? ['abierta', 'parcialmente_cubierta'].includes(p.status) : ['disponible', 'parcialmente_comprometida'].includes(p.status);

    const cmText = (c: Commitment) => `${qtyText(c.qty, c.unit)} de ${(isNeed ? c.need_item_label : c.donation_item_label).toLowerCase()}`;
    // Donación de bienes sin foto (p. ej. la subida falló por la señal): se pide agregarla.
    const missingPhoto = owner && !isNeed && open && state.config.photos && !p.photos.length && needsPhoto(p.items);
    const askConfirm = owner && (p.stale || (open && Date.now() - Date.parse(p.confirmed_at) > 7 * 86_400_000));

    // ---- Lo que te toca ahora: una lista corta, cada cosa con su botón ----
    const todos: Todo[] = [];
    if (canRespond && toRespond.length) {
      const n = respondGroups.length;
      todos.push({
        ico: isNeed ? 'heart' : 'hand',
        title: isNeed
          ? n === 1 ? 'Un ofrecimiento espera tu respuesta' : `${n} ofrecimientos esperan tu respuesta`
          : n === 1 ? 'Un pedido espera tu respuesta' : `${n} pedidos esperan tu respuesta`,
        text: isNeed ? 'Acepta lo que te sirve. Puedes aceptar solo una parte.' : 'Acepta lo que puedas dar. Puedes aceptar solo una parte.',
        action: html`<button class="btn btn-primary btn-sm" type="button" data-jump="h-resp">Responder</button>`,
      });
    }
    const activeDel = m.deliveries.filter((d) => !['recibida', 'recibida_parcial', 'cancelada'].includes(d.status));
    for (const [otherId, list] of groups) {
      const pendingCm = list.some((c) => c.status === 'aceptado' && c.qty_delivered < c.qty);
      const hasActive = activeDel.some((d) => (isNeed ? d.donation_id : d.need_id) === otherId);
      if (canRespond && pendingCm && !hasActive) {
        todos.push({
          ico: 'truck',
          title: `Programa la entrega con «${list[0].other_title}»`,
          text: 'Pónganse de acuerdo (por mensajes o teléfono) y anota quién lo lleva, cuándo y dónde.',
          action: html`<a class="btn btn-primary btn-sm" href="#/entrega/nueva?need=${isNeed ? id : otherId}&donation=${isNeed ? otherId : id}">Programar entrega</a>`,
        });
      }
    }
    for (const d of activeDel) {
      const moving = d.status === 'despachada' || d.status === 'en_transito';
      const href = `#/entrega/${d.id}`;
      if (d.status === 'con_incidencia') {
        todos.push({ ico: 'alert', title: `La entrega ${d.code} tiene una incidencia`, text: 'Revisa qué pasó y acuerden cómo seguir.', action: html`<a class="btn btn-secondary btn-sm" href="${href}">Ver entrega</a>` });
      } else if (isNeed && moving) {
        todos.push({ ico: 'box', title: `¿Llegó la entrega ${d.code}?`, text: 'Confirma lo que recibiste. Si llegó menos, escribe lo que llegó de verdad.', action: html`<a class="btn btn-primary btn-sm" href="${href}">Confirmar lo que llegó</a>` });
      } else if (isNeed) {
        todos.push({ ico: 'truck', title: `La entrega ${d.code} está coordinada`, text: 'Te avisamos cuando salga. Si ya te la entregaron, confírmalo en la entrega.', action: html`<a class="btn btn-secondary btn-sm" href="${href}">Ver entrega</a>` });
      } else if (!moving) {
        todos.push({ ico: 'truck', title: `Avisa cuando salga la entrega ${d.code}`, text: 'Así quien recibe sabe que va en camino.', action: html`<a class="btn btn-primary btn-sm" href="${href}">Ver entrega</a>` });
      } else {
        todos.push({ ico: 'route', title: `La entrega ${d.code} va en camino`, text: 'Quien recibe confirmará lo que llegó.', action: html`<a class="btn btn-secondary btn-sm" href="${href}">Ver entrega</a>` });
      }
    }
    if (missingPhoto) {
      todos.push({ ico: 'camera', title: 'Falta la foto de tu donación', text: 'Ayuda a que confíen en tu donación y a ver en qué estado está.', action: html`<button class="btn btn-primary btn-sm" type="button" data-goto-photos>Agregar foto</button>` });
    }
    if (askConfirm) {
      todos.push({
        ico: 'clock',
        title: p.stale ? '¿Tu publicación sigue vigente?' : isNeed ? '¿Sigue haciendo falta?' : '¿Sigue disponible?',
        text: `Confirmada ${timeAgo(p.confirmed_at)}. Sin confirmar en 15 días se marca como «¿Sigue vigente?».`,
        action: html`<button class="btn ${p.stale ? 'btn-primary' : 'btn-secondary'} btn-sm" type="button" data-confirm>${icon('check')} Sí, sigue vigente</button>`,
      });
    }
    const pubUrl = `${location.origin}/#/${path}/${id}`;
    const idle = open
      ? isNeed
        ? {
            title: 'Esperando ofrecimientos',
            text: 'Te avisamos en la campana cuando alguien ofrezca ayuda. Compartir tu necesidad ayuda a que llegue antes.',
            action: html`<a class="btn btn-wa btn-sm" href="${whatsappUrl(`Ayuda necesaria: ${p.title} (${placeOf(p)})\n${pubUrl}`)}" target="_blank" rel="noopener">${icon('whatsapp')} Compartir</a>`,
          }
        : {
            title: 'Esperando pedidos',
            text: 'Te avisamos cuando alguien la pida. También puedes ofrecerla tú a una necesidad de la lista de abajo.',
            action: canRespond ? html`<button class="btn btn-secondary btn-sm" type="button" data-jump="h-match">Ver necesidades</button>` : undefined,
          }
      : { title: 'No hay nada pendiente', text: isNeed ? 'Esta necesidad ya no recibe ofrecimientos.' : 'Esta donación ya no recibe pedidos.' };
    // Fotos de lo ofrecido: una vez por publicación, en su primera fila.
    const photosShown = new Set<string>();
    const otherPhotos = (c: Commitment) => {
      const other = otherOf(c);
      if (!c.other_photos?.length || photosShown.has(other)) return '';
      photosShown.add(other);
      return html`<div class="photos cm-photos">${c.other_photos.slice(0, 4).map(
        (f, i) => html`<a href="/api/files/${f}" target="_blank" rel="noopener" aria-label="Ver la foto ${i + 1} de ${c.other_title} en grande"><img src="/api/files/${f}?min=1" alt="" width="72" height="72" loading="lazy" decoding="async" /></a>`,
      )}</div>`;
    };

    mount(
      root,
      html`<a class="btn btn-ghost btn-sm back" href="#/mi">${icon('back')} Mis publicaciones</a>
        <header class="detail-head">
          <div class="row-tags">${isNeed ? urgencyTag(p.urgency) : ''}${pubStatusTag(kind, p.status)}${verificationTag(p.verification_status)}${p.stale ? staleTag() : ''}${p.hidden ? html`<span class="tag bad">Oculta por moderación</span>` : ''}</div>
          <h1>${p.title}</h1>
          <p class="muted">${placeOf(p)} · Publicada ${timeAgo(p.created_at)} · <a href="#/${path}/${p.id}">Ver en público</a></p>
        </header>

        ${canRespond ? todoCard(todos, idle) : ''}
        ${lastVerification && (lastVerification.status === 'en_revision' || lastVerification.status === 'rechazada')
          ? html`<div class="card notice-card" role="status"><b>${lastVerification.status === 'rechazada' ? 'La verificación rechazó esta publicación' : 'El equipo de verificación pide más información'}</b>
              <p>${lastVerification.reason}</p>
              ${lastVerification.status === 'en_revision' && owner ? html`<p class="small muted">Agrega lo que falta en la descripción («Editar datos») o escríbele al equipo desde una denuncia o mensaje.</p>` : ''}</div>`
          : ''}
        ${link && !p.owned_by_account
          ? html`<details class="card manage-link">
              <summary>${icon('link')} Tu enlace de gestión</summary>
              <p class="small">Guárdalo: con él gestionas esta publicación desde cualquier teléfono. ${state.user ? html`<button class="btn btn-ghost btn-sm" type="button" data-claim>Vincular a mi cuenta</button>` : html`O <a href="#/entrar?next=${encodeURIComponent('/mi')}">crea una cuenta</a> y vincúlala.`}</p>
              <div class="btn-row">
                <button class="btn btn-secondary btn-sm" type="button" data-copy="${manageUrl(kind, id, link.token)}">${icon('copy')} Copiar enlace</button>
                <a class="btn btn-wa btn-sm" href="${whatsappUrl(`Mi enlace para gestionar «${p.title}» en Ecuador Ayuda (no lo compartas):\n${manageUrl(kind, id, link.token)}`)}" target="_blank" rel="noopener">${icon('whatsapp')} Enviármelo por WhatsApp</a>
              </div>
            </details>`
          : ''}

        <div class="cols">
          <div class="stack">
            <section class="card flush" aria-labelledby="h-resp">
              <h2 class="sec-title" id="h-resp" tabindex="-1">${isNeed ? 'Ofrecimientos por responder' : 'Pedidos por responder'}${respondGroups.length ? html`<span class="badge num">${respondGroups.length}</span>` : ''}</h2>
              ${toRespond.length
                ? html`<ul class="rows">${respondGroups.map((list) => {
                    const c0 = list[0];
                    const other = otherOf(c0);
                    const message = list.find((c) => c.message)?.message;
                    return html`<li class="cm-group">
                      <div class="cm-main">
                        <span class="row-sub">${isNeed ? 'De' : 'Para'} <a href="#/${otherPath}/${other}">${c0.other_title}</a> · ${placeLabel(c0.other_province, c0.other_canton)} · ${timeAgo(c0.created_at)}</span>
                        ${c0.other_verification === 'verificada' ? html`<span class="row-tags">${verificationTag('verificada')}</span>` : ''}
                        ${message ? html`<p class="quote">${message}</p>` : ''}
                        ${otherPhotos(c0)}
                      </div>
                      ${canRespond
                        ? html`<form class="cm-accept" data-accept-group="${other}">
                            ${list.map(
                              (c) => html`<label class="offer-line"><span><b>${isNeed ? c.need_item_label : c.donation_item_label}</b>
                                  <span class="row-sub">${isNeed ? 'Ofrece' : 'Pide'} ${qtyText(c.qty, c.unit)}</span></span>
                                <span class="qty-field"><input class="input num" type="number" inputmode="numeric" min="0" max="${c.qty}" step="1" value="${c.qty}" data-cm="${c.id}" aria-label="Cantidad que aceptas de ${isNeed ? c.need_item_label : c.donation_item_label}" /> <span>${unitLabel(c.unit)}</span></span></label>`,
                            )}
                            ${list.length > 1 || c0.qty > 1 ? html`<p class="hint">Si solo aceptas una parte, cambia la cantidad. Lo que dejes en 0 se rechaza.</p>` : ''}
                            <div class="btn-row">
                              <button class="btn btn-primary btn-sm" type="submit">${icon('check')} Aceptar</button>
                              <button class="btn btn-secondary btn-sm" type="button" data-reject-group="${other}">${list.length > 1 ? 'Rechazar todo' : 'Rechazar'}</button>
                            </div>
                          </form>`
                        : html`<ul class="plain cm-list">${list.map((c) => html`<li>${cmText(c)}</li>`)}</ul>`}
                    </li>`;
                  })}</ul>`
                : html`<p class="pad muted">${isNeed ? 'No hay ofrecimientos nuevos. Te avisaremos cuando alguien ofrezca ayuda.' : 'No hay pedidos nuevos.'}</p>`}
            </section>

            <section class="card flush" aria-labelledby="h-coord">
              <h2 class="sec-title" id="h-coord">Acuerdos</h2>
              ${groups.size ? html`<p class="pad-x small muted">Lo que ya aceptaron las dos partes. Desde aquí programan la entrega y se escriben.</p>` : ''}
              ${groups.size
                ? html`<div class="groups">${[...groups.entries()].map(([otherId, list]) => {
                    const first = list[0];
                    const pending = list.some((c) => c.status === 'aceptado' && c.qty_delivered < c.qty);
                    return html`<div class="group" data-group="${otherId}">
                      <div class="group-head">
                        <div><a class="group-title" href="#/${otherPath}/${otherId}">${first.other_title}</a>
                          <span class="row-sub">${placeLabel(first.other_province, first.other_canton)}</span></div>
                        ${first.other_verification === 'verificada' ? verificationTag('verificada') : ''}
                      </div>
                      <ul class="plain cm-list">${list.map(
                        (c) => html`<li>
                          <span>${cmText(c)}${c.qty_delivered ? html` <span class="muted">· ${fmtNum(c.qty_delivered)} entregados</span>` : ''}</span>
                          ${c.status === 'propuesto' ? html`<span class="tag">Esperando respuesta</span>` : commitmentTag(c.status)}
                          ${(c.status === 'propuesto' || (c.status === 'aceptado' && c.qty_delivered < c.qty)) && canRespond
                            ? html`<button class="btn btn-ghost btn-sm" type="button" data-cancel="${c.id}">Cancelar</button>`
                            : ''}
                        </li>`,
                      )}</ul>
                      <div class="btn-row">
                        ${pending ? html`<a class="btn btn-primary btn-sm" href="#/entrega/nueva?need=${isNeed ? id : otherId}&donation=${isNeed ? otherId : id}">${icon('truck')} Programar entrega</a>` : ''}
                        ${list.some((c) => c.status !== 'propuesto')
                          ? html`<button class="btn btn-secondary btn-sm" type="button" data-chat="${otherId}">${icon('chat')} Mensajes</button>
                            <button class="btn btn-secondary btn-sm" type="button" data-contact="${otherId}">${icon('phone')} Ver contacto</button>`
                          : ''}
                      </div>
                      <div data-contact-box="${otherId}"></div>
                    </div>`;
                  })}</div>`
                : html`<p class="pad muted">${isNeed ? 'Cuando aceptes un ofrecimiento aparecerá aquí.' : 'Cuando aceptes un pedido, o acepten lo que ofreciste, aparecerá aquí.'}</p>`}
              ${closed.length
                ? html`<details class="pad closed-list"><summary class="small">Rechazados o cancelados (${closed.length})</summary>
                    <ul class="plain small">${closed.map((c) => html`<li>${cmText(c)} · ${c.other_title} · ${commitmentTag(c.status)}${c.reason ? html` <span class="muted">— ${c.reason}</span>` : ''}</li>`)}</ul></details>`
                : ''}
            </section>

            <section class="card flush" aria-labelledby="h-del">
              <h2 class="sec-title" id="h-del">Entregas</h2>
              ${m.deliveries.length
                ? html`<ul class="rows">${m.deliveries.map(
                    (d) => html`<li><a class="row-link" href="#/entrega/${d.id}">
                      <span class="ico">${icon('truck')}</span>
                      <span class="row-main"><span class="row-title num">${d.code}</span>
                        <span class="row-sub">${isNeed ? 'De' : 'Para'} ${d.other_title ?? ''} · ${transportLabel(d.transport_mode)}</span>
                        <span class="row-sub">${d.received_at ? `Recibida ${timeAgo(d.received_at)}` : d.planned_at ? `Prevista: ${fmtDateTime(d.planned_at)}` : `Creada ${timeAgo(d.created_at)}`}</span>
                        <span class="row-tags">${deliveryStatusTag(d.status)}</span></span>
                      ${icon('chevron', 'chev')}</a></li>`,
                  )}</ul>`
                : html`<p class="pad muted">Aún no hay entregas. Cuando haya un acuerdo, prográmala desde «Acuerdos».</p>`}
            </section>

            <section class="card" aria-labelledby="h-items">
              <h2 class="sec-title" id="h-items">Productos</h2>
              <div class="items">${p.items.map(
                (it) => html`<div class="item-wrap">${itemProgress(kind, it)}
                  ${owner
                    ? html`<details class="item-tools"><summary class="small">Cambiar cantidad</summary>
                        <form class="inline-form" data-item-qty="${it.id}">
                          <label class="qty-field"><span class="sr">Nueva cantidad total de ${it.label}</span>
                            <input class="input num" name="qty" type="number" min="${Math.max(1, it.qty_committed + (isNeed ? (it.qty_received ?? 0) : (it.qty_delivered ?? 0)))}" max="1000000" step="1" value="${isNeed ? it.qty_requested : it.qty_available}" required /> <span>${unitLabel(it.unit)}</span></label>
                          <button class="btn btn-secondary btn-sm" type="submit">Guardar</button>
                          ${p.items.length > 1 && it.qty_committed === 0 && !(isNeed ? it.qty_received : it.qty_delivered)
                            ? html`<button class="btn btn-ghost btn-sm" type="button" data-item-del="${it.id}">${icon('trash')} Quitar producto</button>`
                            : ''}
                        </form></details>`
                    : ''}
                </div>`,
              )}</div>
              ${owner
                ? html`<details class="add-items"><summary class="btn btn-ghost btn-sm">${icon('plus')} Agregar producto</summary>
                    <form data-add-item class="form"><div data-add-editor></div><div><button class="btn btn-primary btn-sm" type="submit">Agregar</button></div></form></details>`
                : ''}
            </section>

            ${open && canRespond
              ? html`<section class="card flush" aria-labelledby="h-match">
                  <h2 class="sec-title" id="h-match" tabindex="-1">${isNeed ? 'Donaciones que te pueden servir' : 'Necesidades que puedes cubrir'}</h2>
                  <p class="pad-x small muted">${isNeed ? 'Pide lo que te sirva; quien dona decide si acepta.' : 'Ofrece lo que tengas; quien lo necesita decide si acepta.'}</p>
                  <div data-matches></div>
                </section>`
              : ''}
          </div>

          <div class="stack">
            ${owner ? statusCard(kind, p) : ''}
            ${owner ? editCard(kind, p) : contactCard(p)}
            ${state.config.photos && owner
              ? html`<section class="card" aria-labelledby="h-photos">
                  <h2 class="sec-title" id="h-photos">Fotos</h2>
                  ${missingPhoto ? html`<p class="hint">Obligatoria para donar productos: al menos una foto de lo que donas.</p>` : ''}
                  ${p.photos.length
                    ? html`<div class="photos">${p.photos.map(
                        (f, i) => html`<figure><img src="/api/files/${f}?min=1" alt="Foto ${i + 1}" width="132" height="132" loading="lazy" decoding="async" />
                          <button class="photo-x" type="button" data-photo-del="${f}" aria-label="Quitar la foto ${i + 1}">${icon('x')}</button></figure>`,
                      )}</div>`
                    : ''}
                  ${p.photos.length < MAX_PHOTOS ? html`<div data-photo-picker></div><button class="btn btn-secondary btn-sm" type="button" data-photo-upload>${icon('camera')} Subir fotos elegidas</button>` : ''}
                </section>`
              : ''}
            <section class="card flush" aria-labelledby="h-msg">
              <h2 class="sec-title" id="h-msg">Mensajes</h2>
              ${m.conversations.length
                ? html`<ul class="rows">${m.conversations.map(
                    (cv) => html`<li><a class="row-link compact" href="#/mensajes/${cv.id}">
                      <span class="ico">${icon('chat')}</span>
                      <span class="row-main"><span class="row-title">${cv.other_title ?? (cv.user_id ? 'Consulta de una persona' : 'Conversación')}</span>
                        <span class="row-sub">${timeAgo(cv.last_message_at)}</span></span>${icon('chevron', 'chev')}</a></li>`,
                  )}</ul>`
                : html`<p class="pad muted small">Las conversaciones con la otra parte y las preguntas aparecerán aquí.</p>`}
            </section>
            <details class="card history">
              <summary>${icon('clock')} Historial de cantidades y revisiones</summary>
              <ul class="plain small history-list">${m.movements.map(
                (mv) => html`<li><span class="num">${mv.qty > 0 ? '+' : ''}${fmtNum(mv.qty)} ${unitLabel(mv.unit ?? '')}</span>
                  <span>${MOVEMENT_LABELS[mv.kind] ?? mv.kind} · ${mv.item_label ?? ''}</span>
                  <span class="muted">${mv.actor} · ${fmtDateTime(mv.created_at)}${mv.note ? ` · ${mv.note}` : ''}</span></li>`,
              )}</ul>
              ${m.verifications.length
                ? html`<h3 class="small">Verificación</h3><ul class="plain small">${m.verifications.map(
                    (v) => html`<li>${VERIFICATION_LABELS[v.status as keyof typeof VERIFICATION_LABELS] ?? v.status} · ${fmtDateTime(v.created_at)}${v.reason ? html` — ${v.reason}` : ''}</li>`,
                  )}</ul>`
                : ''}
            </details>
          </div>
        </div>`,
    );

    // Coincidencias con formulario para proponer.
    const mbox = $('[data-matches]', root);
    if (mbox) {
      loadInto(
        mbox,
        () => api.get<{ items: Match[] }>(`${api0}/${id}/matches`),
        (r) =>
          mount(
            mbox,
            r.items.length
              ? html`<ul class="rows">${r.items.map((mt) => matchForm(mt, isNeed))}</ul>`
              : emptyState('search', 'Sin coincidencias por ahora', 'Vuelve más tarde: aparecen cuando alguien publica productos parecidos.'),
          ),
        2,
      );
    }

    if (owner && $('[data-add-editor]', root)) {
      void loadCatalog().then((cat) => {
        const box = $('[data-add-editor]', root);
        if (box) editor = itemsEditor(box, cat, kind);
      });
    }
    const pbox = $('[data-photo-picker]', root);
    if (pbox) picker = photoPicker(pbox, MAX_PHOTOS - p.photos.length, 'Elegir fotos');

    const act = async (btn: HTMLElement | null, fn: () => Promise<unknown>, okMsg: string) => {
      busy(btn as HTMLButtonElement);
      try {
        await fn();
        toast(okMsg);
        invalidate('stats:');
        await load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
        busy(btn as HTMLButtonElement, false);
      }
    };

    offs = [
      bindCopy(root),
      on(root, 'click', '[data-confirm]', (_e, btn) => void act(btn, () => api.post(`${api0}/${id}/confirm`), 'Gracias por confirmar.')),
      on(root, 'click', '[data-claim]', (_e, btn) => void act(btn, () => api.post('/auth/claim'), 'Publicación vinculada a tu cuenta.')),
      on<SubmitEvent>(root, 'submit', '[data-accept-group]', (e, form) => {
        e.preventDefault();
        const lines = $$<HTMLInputElement>('input[data-cm]', form).map((i) => ({ id: i.dataset.cm!, qty: Math.floor(Number(i.value)), max: Number(i.max) }));
        const bad = lines.find((l) => !Number.isFinite(l.qty) || l.qty < 0 || l.qty > l.max);
        if (bad) {
          toast(`Escribe una cantidad entre 0 y ${bad.max}.`, 'error');
          return;
        }
        if (!lines.some((l) => l.qty > 0)) {
          toast('Para no aceptar nada, toca «Rechazar».', 'error');
          return;
        }
        const btn = $<HTMLButtonElement>('button[type=submit]', form);
        busy(btn);
        void (async () => {
          const rejected = lines.filter((l) => l.qty === 0).length;
          try {
            // Una por una: si falla la señal a la mitad, lo ya respondido queda hecho y el resto sigue pendiente.
            for (const l of lines) {
              if (l.qty > 0) await api.post(`/commitments/${l.id}/accept`, { qty: l.qty }, { key: sendKey(form as HTMLElement, l.id) });
              else await api.post(`/commitments/${l.id}/reject`, {}, { key: sendKey(form as HTMLElement, l.id) });
            }
            toast(rejected ? `Aceptaste ${lines.length - rejected} y rechazaste ${rejected}. Ahora programen la entrega.` : 'Aceptado. Ahora programen la entrega.');
            invalidate('stats:');
          } catch (err) {
            toast(`${(err as Error).message} Lo que ya se respondió quedó guardado; revisa lo que falta.`, 'error', 7000);
          } finally {
            // Se recarga siempre: así solo quedan a la vista las líneas que siguen sin responder.
            await load();
          }
        })();
      }),
      on(root, 'click', '[data-reject-group]', async (_e, btn) => {
        const ids = $$<HTMLInputElement>('input[data-cm]', btn.closest('form')!).map((i) => i.dataset.cm!);
        const reason = await askDialog({ title: ids.length > 1 ? 'Rechazar todo' : 'Rechazar', text: 'Le avisaremos a la otra parte.', field: 'Motivo (opcional)', confirm: 'Rechazar' });
        if (reason === null) return;
        void act(
          btn,
          async () => {
            const form = btn.closest('form')!;
            for (const id of ids) await api.post(`/commitments/${id}/reject`, { reason: reason || undefined }, { key: sendKey(form, id) });
          },
          'Rechazado.',
        );
      }),
      on(root, 'click', '[data-cancel]', async (_e, btn) => {
        const reason = await askDialog({
          title: 'Cancelar compromiso',
          text: 'Lo que no se entregó vuelve a quedar disponible. Le avisaremos a la otra parte.',
          field: 'Motivo',
          confirm: 'Cancelar compromiso',
          danger: true,
        });
        if (reason === null) return;
        void act(btn, () => api.post(`/commitments/${btn.dataset.cancel}/cancel`, { reason: reason || undefined }), 'Compromiso cancelado.');
      }),
      on(root, 'click', '[data-chat]', async (_e, btn) => {
        const other = btn.dataset.chat!;
        busy(btn as HTMLButtonElement);
        try {
          const r = await api.post<{ id: string }>('/conversations', isNeed ? { need_id: id, donation_id: other } : { need_id: other, donation_id: id });
          navigate(`/mensajes/${r.id}`);
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-contact]', async (_e, btn) => {
        const other = btn.dataset.contact!;
        const box = $(`[data-contact-box="${other}"]`, root)!;
        busy(btn as HTMLButtonElement);
        try {
          const c = await api.get<{ contact_name: string; contact_phone: string; address: string; lat: number | null; lng: number | null }>(
            `/${otherKind === 'need' ? 'needs' : 'donations'}/${other}/contact`,
          );
          mount(box, contactBox(c));
          btn.hidden = true;
        } catch (err) {
          mount(box, html`<p class="small muted">${(err as Error).message}</p>`);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on<SubmitEvent>(root, 'submit', '[data-item-qty]', (e, form) => {
        e.preventDefault();
        const qty = Number(readForm(form as HTMLFormElement).qty);
        void act($('button[type=submit]', form), () => api.patch(`${api0}/${id}/items/${form.dataset.itemQty}`, { qty }), 'Cantidad actualizada.');
      }),
      on(root, 'click', '[data-item-del]', async (_e, btn) => {
        const ok = await askDialog({ title: 'Quitar producto', text: 'Se quitará de la publicación.', confirm: 'Quitar', danger: true });
        if (ok === null) return;
        void act(btn, () => api.del(`${api0}/${id}/items/${btn.dataset.itemDel}`), 'Producto quitado.');
      }),
      on<SubmitEvent>(root, 'submit', '[data-add-item]', (e, form) => {
        e.preventDefault();
        const items = editor?.read();
        if (!items || typeof items === 'string') {
          showFormError(form, typeof items === 'string' ? items : 'Cargando el catálogo…');
          return;
        }
        void act(
          $('button[type=submit]', form),
          async () => {
            for (const [n, it] of items.entries()) {
              await api.post(`${api0}/${id}/items`, {
                product_id: it.product_id ?? null,
                ...(it.product_id ? {} : { category: it.category, label: it.label }),
                unit: it.unit,
                qty: it.qty,
                ...(isNeed ? {} : { expires_at: it.expires_at ?? null }),
              }, { key: sendKey(form as HTMLElement, String(n)) });
            }
          },
          items.length === 1 ? 'Producto agregado.' : 'Productos agregados.',
        );
      }),
      on<SubmitEvent>(root, 'submit', '[data-propose]', (e, form) => {
        e.preventDefault();
        const otherId = form.dataset.propose!;
        const lines = $$<HTMLInputElement>('input[data-line]', form)
          .map((inp) => {
            const [mine, theirs] = (inp.dataset.line ?? '').split('|');
            const qty = Number(inp.value);
            return isNeed ? { need_item_id: mine, donation_item_id: theirs, qty } : { need_item_id: theirs, donation_item_id: mine, qty };
          })
          .filter((l) => Number.isInteger(l.qty) && l.qty > 0);
        if (!lines.length) {
          toast('Escribe al menos una cantidad.', 'error');
          return;
        }
        const message = readForm(form as HTMLFormElement).message || undefined;
        void act(
          $('button[type=submit]', form),
          () => api.post('/commitments', { need_id: isNeed ? id : otherId, donation_id: isNeed ? otherId : id, lines, message }, { key: sendKey(form as HTMLElement) }),
          isNeed ? 'Pedido enviado. Te avisaremos cuando respondan.' : 'Ofrecimiento enviado. Te avisaremos cuando respondan.',
        );
      }),
      on<SubmitEvent>(root, 'submit', '[data-edit]', (e, form) => {
        e.preventDefault();
        const v = readForm(form as HTMLFormElement);
        const body: Record<string, unknown> = {
          title: v.title,
          description: v.description,
          locality: v.locality,
          address: v.address,
          contact_name: v.contact_name,
          contact_phone: v.contact_phone,
          share_contact: v.share_contact === 'on',
        };
        if (isNeed) {
          Object.assign(body, {
            urgency: v.urgency,
            beneficiary_type: v.beneficiary_type,
            people_count: optInt(v.people_count),
            needed_by: v.needed_by ? localToIso(v.needed_by) : null,
          });
        } else {
          Object.assign(body, {
            delivery_mode: v.delivery_mode,
            available_until: v.available_until ? localToIso(v.available_until) : null,
          });
        }
        void act($('button[type=submit]', form), () => api.patch(`${api0}/${id}`, body), 'Datos guardados.');
      }),
      on(root, 'click', '[data-status]', async (_e, btn) => {
        const target = btn.dataset.status!;
        const closing = target === 'cerrada' || target === 'cancelada';
        const ok = await askDialog(
          closing
            ? {
                title: isNeed ? 'Cerrar la necesidad' : 'Retirar la donación',
                text: 'Dejará de recibir ofrecimientos y se cancelarán las propuestas sin responder. Lo aceptado tiene que entregarse o cancelarse antes.',
                confirm: isNeed ? 'Cerrar' : 'Retirar',
                danger: true,
              }
            : { title: 'Reabrir', text: 'Volverá a aparecer como abierta.', confirm: 'Reabrir' },
        );
        if (ok === null) return;
        void act(btn, () => api.patch(`${api0}/${id}`, { status: target }), closing ? 'Listo.' : 'Reabierta.');
      }),
      on(root, 'click', '[data-photo-del]', async (_e, btn) => {
        const ok = await askDialog({ title: 'Quitar foto', confirm: 'Quitar', danger: true });
        if (ok === null) return;
        void act(btn, () => api.del(`/files/${btn.dataset.photoDel}`), 'Foto quitada.');
      }),
      on(root, 'click', '[data-goto-photos]', () => picker?.focus()),
      on(root, 'click', '[data-jump]', (_e, btn) => {
        const target = document.getElementById(btn.dataset.jump!);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target?.focus({ preventScroll: true });
      }),
      on(root, 'click', '[data-photo-upload]', async (_e, btn) => {
        if (!picker || !(await uploadPicked(picker, kind, id, btn as HTMLButtonElement))) return;
        toast('Fotos subidas.');
        await load();
      }),
    ];
  };

  await load();
  return () => cleanupParts();
}

function matchForm(mt: Match, isNeed: boolean): Html {
  const usable = mt.lines.filter((l) => l.same_unit && l.qty_suggested > 0);
  const href = mt.pub.kind === 'need' ? `#/necesidad/${mt.pub.id}` : `#/donacion/${mt.pub.id}`;
  return html`<li class="match">
    <div class="match-head"><a class="row-title" href="${href}">${mt.pub.title}</a>
      <span class="row-sub">${placeOf(mt.pub)}${mt.pub.distance_km !== null ? ` · ${mt.pub.distance_km} km` : ''}</span>
      <span class="row-tags">${mt.pub.urgency ? urgencyTag(mt.pub.urgency) : ''}${mt.pub.verification_status === 'verificada' ? verificationTag('verificada') : ''}</span></div>
    ${usable.length
      ? html`<form class="form match-form" data-propose="${mt.pub.id}">
          ${usable.map(
            (l) => html`<label class="match-line"><span>${l.other_label}${l.same_product ? '' : html` <span class="muted">(por ${l.my_label.toLowerCase()})</span>`}</span>
              <span class="qty-field"><input class="input num" type="number" min="0" max="${l.qty_suggested}" step="1" value="${l.qty_suggested}" data-line="${l.my_item_id}|${l.other_item_id}" aria-label="Cantidad de ${l.other_label}" /> <span>${unitLabel(l.unit)}</span></span></label>`,
          )}
          <input class="input" name="message" maxlength="500" placeholder="Mensaje (opcional)" aria-label="Mensaje" />
          <div><button class="btn btn-primary btn-sm" type="submit">${isNeed ? 'Pedir' : 'Ofrecer'}</button></div>
        </form>`
      : html`<p class="small muted">Tienen productos parecidos pero en otra unidad (${mt.lines.map((l) => `${l.other_label}: ${unitLabel(l.other_unit)}`).join(', ')}). Escríbanse para coordinar.</p>`}
  </li>`;
}

function contactBox(c: { contact_name: string; contact_phone: string; address: string; lat: number | null; lng: number | null }): Html {
  return html`<div class="contact-box">
    <b>${c.contact_name}</b>
    ${c.address ? html`<span>${c.address}</span>` : ''}
    <div class="btn-row">
      <a class="btn btn-secondary btn-sm" href="tel:${c.contact_phone.replace(/[^\d+]/g, '')}">${icon('phone')} ${c.contact_phone}</a>
      <a class="btn btn-wa btn-sm" href="${whatsappTo(c.contact_phone)}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>
      ${c.lat !== null && c.lng !== null ? html`<a class="btn btn-secondary btn-sm" href="${directionsUrl(c.lat, c.lng)}" target="_blank" rel="noopener">${icon('route')} Cómo llegar</a>` : ''}
    </div>
    <p class="hint">Úsalo solo para coordinar esta entrega.</p>
  </div>`;
}

function statusCard(kind: PubKind, p: PrivatePub): Html {
  const isNeed = kind === 'need';
  const closable = isNeed
    ? ['abierta', 'parcialmente_cubierta', 'cubierta'].includes(p.status)
    : ['disponible', 'parcialmente_comprometida', 'totalmente_comprometida', 'parcialmente_entregada'].includes(p.status);
  const reopenable = isNeed ? ['cerrada', 'expirada'].includes(p.status) : p.status === 'caducada';
  return html`<section class="card" aria-labelledby="h-status">
    <h2 class="sec-title" id="h-status">Estado</h2>
    <p>${pubStatusTag(kind, p.status)} ${verificationTag(p.verification_status)}</p>
    <div class="btn-row">
      ${closable ? html`<button class="btn btn-danger btn-sm" type="button" data-status="${isNeed ? 'cerrada' : 'cancelada'}">${isNeed ? 'Cerrar necesidad' : 'Retirar donación'}</button>` : ''}
      ${reopenable ? html`<button class="btn btn-secondary btn-sm" type="button" data-status="${isNeed ? 'abierta' : 'disponible'}">Reabrir</button>` : ''}
    </div>
    ${reopenable ? html`<p class="hint">Si tenía fecha límite vencida, actualízala antes en «Editar datos».</p>` : ''}
  </section>`;
}

function contactCard(p: PrivatePub): Html {
  return html`<section class="card" aria-labelledby="h-contact">
    <h2 class="sec-title" id="h-contact">Contacto (privado)</h2>
    <dl class="facts"><div><dt>Nombre</dt><dd>${p.contact_name}</dd></div><div><dt>Teléfono</dt><dd>${p.contact_phone}</dd></div>
      ${p.address ? html`<div><dt>Dirección</dt><dd>${p.address}</dd></div>` : ''}</dl>
  </section>`;
}

function editCard(kind: PubKind, p: PrivatePub): Html {
  const isNeed = kind === 'need';
  return html`<details class="card" aria-labelledby="h-edit">
    <summary id="h-edit">${icon('edit')} Editar datos y contacto</summary>
    <form class="form" data-edit>
      <div class="field"><label for="e-title">Título</label><input class="input" id="e-title" name="title" required minlength="3" maxlength="120" value="${p.title}" /></div>
      <div class="field"><label for="e-desc">Descripción</label><textarea class="textarea" id="e-desc" name="description" maxlength="1500">${p.description}</textarea></div>
      ${isNeed
        ? html`${choiceGroup('urgency', 'Urgencia', [...URGENCIES].reverse().map((u) => ({ value: u, label: URGENCY_LABELS[u] })), p.urgency)}
            <div class="field"><label for="e-ben">Para quién</label><select class="select" id="e-ben" name="beneficiary_type">${selectOptions(
              BENEFICIARY_TYPES.map((b) => ({ value: b, label: BENEFICIARY_LABELS[b] })),
              p.beneficiary_type,
            )}</select></div>
            <div class="two">
              <div class="field"><label for="e-people">Personas</label><input class="input num" id="e-people" name="people_count" type="number" min="1" value="${p.people_count ?? ''}" /></div>
              <div class="field"><label for="e-by">Se necesita antes de</label><input class="input" id="e-by" name="needed_by" type="date" value="${isoToDate(p.needed_by)}" /></div>
            </div>`
        : html`<div class="field"><label for="e-mode">Cómo se entrega</label><select class="select" id="e-mode" name="delivery_mode">${selectOptions(
              DELIVERY_MODES.map((d) => ({ value: d, label: DELIVERY_MODE_LABELS[d] })),
              p.delivery_mode,
            )}</select></div>
            <div class="field"><label for="e-until">Disponible hasta</label><input class="input" id="e-until" name="available_until" type="date" value="${isoToDate(p.available_until)}" /></div>`}
      <div class="field"><label for="e-loc">Parroquia, barrio o comunidad</label><input class="input" id="e-loc" name="locality" maxlength="120" value="${p.locality}" /></div>
      <div class="field"><label for="e-addr">Dirección o referencia (privada)</label><input class="input" id="e-addr" name="address" maxlength="200" value="${p.address}" /></div>
      <div class="two">
        <div class="field"><label for="e-cn">Nombre de contacto</label><input class="input" id="e-cn" name="contact_name" required minlength="2" maxlength="80" value="${p.contact_name}" /></div>
        <div class="field"><label for="e-cp">Teléfono</label><input class="input" id="e-cp" name="contact_phone" required inputmode="tel" maxlength="24" value="${p.contact_phone}" /></div>
      </div>
      <label class="check"><input type="checkbox" name="share_contact" ${p.share_contact ? 'checked' : ''} /> Compartir mi teléfono y dirección con quien acepte coordinar conmigo</label>
      <div><button class="btn btn-primary btn-sm" type="submit">Guardar cambios</button></div>
    </form>
  </details>`;
}
