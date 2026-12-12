// Entregas: programar una (desde compromisos aceptados) y seguirla con su línea de tiempo,
// despacho, recepción (parcial o total), incidencias y evidencias.
import { DELIVERY_STATUS_LABELS, TRANSPORT_MODES, TRANSPORT_LABELS, type DeliveryStatus } from '../../../src/shared/constants';
import { placeLabel } from '../../../src/shared/territory';
import {
  $,
  $$,
  busy,
  directionsUrl,
  fmtDateTime,
  fmtNum,
  html,
  isoToLocal,
  listen,
  localToIso,
  mount,
  on,
  raw,
  timeAgo,
  toast,
  whatsappTo,
  type Html,
} from '../dom';
import { icon } from '../icons';
import { api, ApiError, privateImageUrl, sendKey, type Commitment, type Contact, type DeliveryDetail, type Manage, type Point } from '../api';
import {
  askDialog,
  backLink,
  bindCopy,
  deliveryStatusTag,
  emptyState,
  errorBox,
  invalidate,
  loadInto,
  pageHead,
  shareRow,
  skeletonRows,
  transportLabel,
  unitLabel,
} from '../components';
import { choiceGroup, photoPicker, readForm, selectOptions, showFormError, uploadPicked } from '../forms';
import { state } from '../state';
import { dataSaver } from '../saver';
import { navigate, type ViewContext } from '../router';

/** Camino normal de una entrega (las incidencias y cancelaciones se muestran aparte). */
const PATH: DeliveryStatus[] = ['pendiente_coordinacion', 'coordinada', 'en_preparacion', 'despachada', 'en_transito', 'recibida'];
const PRE_DISPATCH = ['pendiente_coordinacion', 'coordinada', 'en_preparacion', 'con_incidencia'];

// ---------- Programar una entrega ----------
export async function nuevaEntregaView({ root, query }: ViewContext) {
  const needId = query.get('need') ?? '';
  const donationId = query.get('donation') ?? '';
  mount(root, skeletonRows(5));
  let m: Manage | null = null;
  let side: 'need' | 'donation' = 'need';
  for (const [k, path] of [
    ['need', `/needs/${needId}/manage`],
    ['donation', `/donations/${donationId}/manage`],
  ] as const) {
    try {
      m = await api.get<Manage>(path);
      side = k;
      break;
    } catch (err) {
      if (!(err instanceof ApiError) || (err.status !== 403 && err.status !== 404)) {
        mount(root, errorBox(err));
        return;
      }
    }
  }
  if (!m) {
    mount(root, errorBox(new ApiError('Solo las partes pueden programar esta entrega.', 403)));
    return;
  }
  const cms = m.commitments.filter((c) => c.need_id === needId && c.donation_id === donationId && c.status === 'aceptado' && c.qty_delivered < c.qty);
  const back = `#/gestionar/${side === 'need' ? 'necesidad' : 'donacion'}/${side === 'need' ? needId : donationId}`;
  if (!cms.length) {
    mount(
      root,
      html`${backLink(back, 'Volver')}${emptyState('truck', 'No hay nada por entregar', 'Primero tiene que haber compromisos aceptados entre esta necesidad y esta donación.')}`,
    );
    return;
  }
  const needProv = side === 'need' ? m.pub.province_code : cms[0].other_province;
  const donProv = side === 'donation' ? m.pub.province_code : cms[0].other_province;
  const needTitle = side === 'need' ? m.pub.title : cms[0].other_title;
  const donTitle = side === 'donation' ? m.pub.title : cms[0].other_title;
  const label = (c: Commitment) => c.need_item_label;

  const remaining = (c: Commitment) => c.qty - c.qty_delivered;
  mount(
    root,
    html`${backLink(back, 'Volver')}
      ${pageHead('Programar la entrega', html`De «${donTitle}» para «${needTitle}»`)}
      <form class="card form form-page" data-new-delivery novalidate>
        <p class="muted">Anota lo que acordaron con la otra parte (por mensajes o por teléfono). Las dos partes verán la entrega con un código y la seguirán hasta que llegue.</p>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Qué va en este viaje?</legend>
          <p class="hint">Si no va todo junto, programa otra entrega para el resto.</p>
          ${cms.map(
            (c) => html`<label class="offer-line"><span><b>${label(c)}</b><span class="row-sub">Por entregar: ${remaining(c)} ${unitLabel(c.unit)}</span></span>
              <span class="qty-field"><input class="input num" type="number" inputmode="numeric" min="0" max="${remaining(c)}" step="1" value="${remaining(c)}" data-cm="${c.id}" aria-label="Cantidad de ${label(c)}" /> <span>${unitLabel(c.unit)}</span></span></label>`,
          )}
        </fieldset>
        ${choiceGroup(
          'transport_mode',
          '¿Quién lo lleva?',
          TRANSPORT_MODES.map((t) => ({ value: t, label: TRANSPORT_LABELS[t] })),
          side === 'need' ? 'beneficiario' : 'donante',
          true,
          'group-title',
        )}
        <div class="stack-tight" data-transporter hidden>
          <label class="check" data-volunteer-check><input type="checkbox" name="needs_volunteer" /> <span>Todavía no hay quien lo lleve: buscar una persona voluntaria con vehículo (aparecerá en «Voluntariado»)</span></label>
          <div class="two">
            <div class="field"><label for="d-tn">Quién lo transporta <span class="hint">(opcional)</span></label><input class="input" id="d-tn" name="transporter_name" maxlength="80" /></div>
            <div class="field"><label for="d-tp">Su teléfono <span class="hint">(opcional)</span></label><input class="input" id="d-tp" name="transporter_phone" inputmode="tel" maxlength="24" /></div>
          </div>
        </div>
        <div class="field"><label for="d-when">¿Cuándo? <span class="hint">(opcional)</span></label><input class="input" id="d-when" name="planned_at" type="datetime-local" />
          <span class="hint">Si aún no lo saben, déjalo vacío y cámbialo después.</span></div>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Dónde?</legend>
          <div class="two">
            <div class="field"><label for="d-pp">Se recoge en</label>
              <select class="select" id="d-pp" name="pickup_point_id" data-points="${donProv}"><option value="">Donde indique quien dona</option></select>
              <input class="input" name="pickup_place" maxlength="200" placeholder="O escribe el lugar o una referencia" aria-label="Lugar de recogida" /></div>
            <div class="field"><label for="d-dp">Se entrega en</label>
              <select class="select" id="d-dp" name="dropoff_point_id" data-points="${needProv}"><option value="">Donde indique quien recibe</option></select>
              <input class="input" name="dropoff_place" maxlength="200" placeholder="O escribe el lugar o una referencia" aria-label="Lugar de entrega" /></div>
          </div>
        </fieldset>
        <details class="more">
          <summary>Agregar indicaciones <span class="hint">(opcional)</span></summary>
          <div class="field"><label for="d-notes">Indicaciones</label><textarea class="textarea" id="d-notes" name="notes" maxlength="1000" placeholder="Ej.: llamar al llegar; la entrada es por la calle de atrás."></textarea></div>
        </details>
        <p class="privacy">${icon('lock')}<span>Los lugares y teléfonos de la entrega solo los ven las partes. En público solo se ve el código, el estado y la provincia.</span></p>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('truck')} Programar entrega</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-new-delivery]', root)!;
  for (const sel of $$<HTMLSelectElement>('select[data-points]', form)) {
    const prov = sel.dataset.points;
    if (!prov) continue;
    void api
      .get<{ items: Point[] }>(`/points?province=${prov}`)
      .then((r) => {
        if (r.items.length) sel.insertAdjacentHTML('beforeend', selectOptions(r.items.filter((p) => p.status !== 'cerrado').map((p) => ({ value: p.id, label: p.name }))).__html);
      })
      .catch(() => undefined);
  }
  // Los datos de quien transporta solo hacen falta si no lo lleva una de las partes.
  const syncTransport = () => {
    const mode = (form.elements.namedItem('transport_mode') as RadioNodeList).value;
    const third = mode === 'voluntario' || mode === 'organizacion' || mode === 'otro';
    $('[data-transporter]', form)!.hidden = !third;
    $('[data-volunteer-check]', form)!.hidden = mode !== 'voluntario';
    if (mode !== 'voluntario') $<HTMLInputElement>('input[name=needs_volunteer]', form)!.checked = false;
  };
  syncTransport();
  const offChange = listen(form, 'change', (e) => {
    if ((e.target as HTMLInputElement).name === 'transport_mode') syncTransport();
  });
  const offSubmit = listen<SubmitEvent>(form, 'submit', async (e) => {
    e.preventDefault();
    showFormError(form, null);
    const lines = $$<HTMLInputElement>('input[data-cm]', form)
      .map((i) => ({ commitment_id: i.dataset.cm!, qty: Number(i.value) }))
      .filter((l) => Number.isInteger(l.qty) && l.qty > 0);
    if (!lines.length) {
      showFormError(form, 'Indica cuánto va en este viaje.');
      return;
    }
    const v = readForm(form);
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    try {
      const r = await api.post<{ id: string; code: string }>('/deliveries', {
        need_id: needId,
        donation_id: donationId,
        lines,
        transport_mode: v.transport_mode,
        needs_volunteer: v.needs_volunteer === 'on',
        transporter_name: v.transporter_name || undefined,
        transporter_phone: v.transporter_phone || undefined,
        pickup_place: v.pickup_place || undefined,
        pickup_point_id: v.pickup_point_id || null,
        dropoff_place: v.dropoff_place || undefined,
        dropoff_point_id: v.dropoff_point_id || null,
        planned_at: v.planned_at ? localToIso(v.planned_at) : null,
        notes: v.notes || undefined,
      }, { key: sendKey(form) });
      toast(`Entrega ${r.code} programada. Avisamos a la otra parte.`);
      navigate(`/entrega/${r.id}`);
    } catch (err) {
      busy(btn, false);
      showFormError(form, (err as Error).message);
    }
  });
  return () => {
    offChange();
    offSubmit();
  };
}

// ---------- Detalle de una entrega ----------
export function entregaView({ root, params }: ViewContext) {
  const id = params.id;
  let offs: (() => void)[] = [];
  let picker: ReturnType<typeof photoPicker> | null = null;
  const blobUrls: string[] = [];
  const cleanup = () => {
    offs.forEach((o) => o());
    offs = [];
    picker?.destroy();
    picker = null;
  };

  const draw = (d: DeliveryDetail) => {
    cleanup();
    document.title = `Entrega ${d.code} · Ecuador Ayuda`;
    const v = d.viewer;
    const incident = d.status === 'con_incidencia';
    const canDispatch = v.can_update && (v.donation_side || v.transporter || v.staff) && PRE_DISPATCH.includes(d.status) && !incident;
    const canReceive = v.can_receive && d.status !== 'cancelada' && d.lines.some((l) => l.qty_received < l.qty_planned);
    const trackUrl = `${location.origin}/#/seguimiento/${d.code}`;
    const from = placeLabel(d.donation.province_code, d.donation.canton_code, d.donation.locality);
    const to = placeLabel(d.need.province_code, d.need.canton_code, d.need.locality);
    const manual: DeliveryStatus[] = (['coordinada', 'en_preparacion', 'en_transito', 'con_incidencia', 'cancelada'] as DeliveryStatus[]).filter((s) => s !== d.status);
    const moving = d.status === 'despachada' || d.status === 'en_transito';
    const pendingLines = d.lines.filter((l) => l.qty_received < l.qty_planned);

    // ---- Lo que le toca a quien mira: una sola pregunta con su botón ----
    const receiveForm = html`<form class="form" data-receive>
        ${pendingLines.map((l) => {
          // Lo que se espera: lo que salió (si ya se avisó la salida) menos lo ya recibido.
          const expected = Math.max(0, Math.min(l.qty_planned, l.qty_dispatched || l.qty_planned) - l.qty_received);
          return html`<label class="offer-line"><span><b>${l.label}</b><span class="row-sub">${l.qty_received ? 'Faltan' : 'Vienen'} ${expected} ${unitLabel(l.unit)}</span></span>
            <span class="qty-field"><input class="input num" type="number" inputmode="numeric" min="0" max="${l.qty_planned - l.qty_received}" step="1" value="${expected}" data-line="${l.id}" aria-label="Llegó de ${l.label}" /> <span>${unitLabel(l.unit)}</span></span></label>`;
        })}
        <div class="field"><label for="rc-note">Nota <span class="hint">(opcional)</span></label><input class="input" id="rc-note" name="note" maxlength="500" placeholder="Ej.: llegaron 2 cajas mojadas" /></div>
        <div><button class="btn btn-primary btn-block-sm" type="submit">${icon('check')} Confirmar lo que llegó</button></div>
      </form>`;
    const receiveCard = moving
      ? html`<section class="card act-card" aria-labelledby="h-act">
          <h2 class="sec-title" id="h-act">¿Ya llegó?</h2>
          <p class="muted">Cuenta lo que llegó de verdad. Si llegó menos, escribe la cantidad real: lo que falta queda pendiente.</p>
          ${receiveForm}
        </section>`
      : html`<section class="card act-card" aria-labelledby="h-act">
          <h2 class="sec-title" id="h-act">Esperando a que salga</h2>
          <p class="muted">Quien dona avisará cuando lo envíe y te avisamos en la campana.</p>
          <details class="more"><summary>¿Ya te lo entregaron? Confirma lo que llegó</summary>${receiveForm}</details>
        </section>`;
    const dispatchCard = html`<section class="card act-card" aria-labelledby="h-disp">
        <h2 class="sec-title" id="h-disp">¿Ya salió?</h2>
        <p class="muted">Cuando el envío salga, avísalo aquí: quien recibe verá que va en camino. Si sale menos de lo previsto, corrige la cantidad.</p>
        <form class="form" data-dispatch>
          ${d.lines.map(
            (l) => html`<label class="offer-line"><span><b>${l.label}</b><span class="row-sub">Previsto: ${l.qty_planned} ${unitLabel(l.unit)}</span></span>
              <span class="qty-field"><input class="input num" type="number" inputmode="numeric" min="0" max="${l.qty_planned}" step="1" value="${l.qty_planned}" data-line="${l.id}" aria-label="Sale de ${l.label}" /> <span>${unitLabel(l.unit)}</span></span></label>`,
          )}
          <div class="field"><label for="dp-note">Nota <span class="hint">(opcional)</span></label><input class="input" id="dp-note" name="note" maxlength="500" placeholder="Ej.: sale en la camioneta blanca" /></div>
          <div><button class="btn btn-primary btn-block-sm" type="submit">${icon('truck')} Sí, ya salió</button></div>
        </form>
      </section>`;
    const received = d.status === 'recibida' || d.status === 'recibida_parcial';
    const saving = dataSaver();
    let actionCard: Html | '' = '';
    if (incident) {
      const ev = [...d.events].reverse().find((e) => e.status === 'con_incidencia');
      actionCard = html`<section class="card act-card is-alert" aria-labelledby="h-act"><h2 class="sec-title" id="h-act">${icon('alert')} La entrega tiene una incidencia</h2>
        ${ev?.note ? html`<p class="quote">${ev.note}</p>` : ''}
        <p class="muted">Pónganse de acuerdo por mensajes o por teléfono (abajo, en «Quién dona» y «Quién recibe»). Cuando se resuelva, cambia el estado en «Cambiar fecha, transporte o estado».</p>
        ${canReceive ? html`<details class="more"><summary>¿Llegó algo? Confirma lo que llegó</summary>${receiveForm}</details>` : ''}
      </section>`;
    } else if (received) {
      actionCard = html`<section class="card act-card is-done" aria-labelledby="h-act"><h2 class="sec-title" id="h-act">${icon('check')} ${d.status === 'recibida' ? 'Entrega recibida' : 'Entrega recibida en parte'}</h2>
        <p class="muted">${d.received_at ? `Confirmada ${timeAgo(d.received_at)}. ` : ''}${d.status === 'recibida' ? '¡Gracias! La ayuda llegó.' : 'Lo que no llegó sigue pendiente en la necesidad.'}</p>
        ${canReceive ? html`<details class="more"><summary>¿Llegó lo que faltaba? Confírmalo</summary>${receiveForm}</details>` : ''}
      </section>`;
    } else if (canReceive) {
      actionCard = receiveCard;
    } else if ((v.donation_side || v.transporter) && moving) {
      actionCard = html`<section class="card act-card" aria-labelledby="h-act"><h2 class="sec-title" id="h-act">Va en camino</h2>
        <p class="muted">Quien recibe confirmará lo que llegó. Te avisamos en la campana.</p></section>`;
    }

    mount(
      root,
      html`<a class="btn btn-ghost btn-sm back" href="#/${v.need_side ? `gestionar/necesidad/${d.need.id}` : v.donation_side ? `gestionar/donacion/${d.donation.id}` : v.transporter ? 'voluntariado' : 'coordinacion'}">${icon('back')} Volver</a>
        <header class="detail-head">
          <div class="row-tags">${deliveryStatusTag(d.status)}${d.needs_volunteer && !d.transporter_user_id ? html`<span class="tag warn">Busca voluntario</span>` : ''}</div>
          <h1 class="num">Entrega ${d.code}</h1>
          <p class="muted">${icon('route', 'inline-ico')} ${from} → ${to}</p>
        </header>
        <div class="cols">
          <div class="stack">
            ${canDispatch ? dispatchCard : ''}
            ${actionCard}
            <section class="card" aria-labelledby="h-tl"><h2 class="sec-title" id="h-tl">Estado</h2>${timeline(d.status, d.events)}</section>
            <section class="card flush" aria-labelledby="h-lines">
              <h2 class="sec-title" id="h-lines">Productos</h2>
              <div class="table-wrap"><table class="table">
                <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Previsto</th><th scope="col" class="num">Salió</th><th scope="col" class="num">Llegó</th></tr></thead>
                <tbody>${d.lines.map(
                  (l) => html`<tr><th scope="row">${l.label} <span class="muted small">(${unitLabel(l.unit)})</span></th>
                    <td class="num">${fmtNum(l.qty_planned)}</td><td class="num">${fmtNum(l.qty_dispatched)}</td>
                    <td class="num ${l.qty_received >= l.qty_planned ? 'ok-text' : ''}">${fmtNum(l.qty_received)}</td></tr>`,
                )}</tbody></table></div>
            </section>
            <section class="card" aria-labelledby="h-ev"><h2 class="sec-title" id="h-ev">Evidencias</h2>
              <div class="photos" data-ev-photos>${d.photos.map(
                (f, i) =>
                  html`<figure><button class="photo-open" type="button" data-ev-open="${f}" aria-expanded="false" aria-label="Ampliar la evidencia ${i + 1}"><img alt="Evidencia ${i + 1}" data-private="${f}" width="132" height="132" decoding="async" />${saving ? html`<span class="photo-ph">${icon('camera')}Ver foto</span>` : ''}</button></figure>`,
              )}</div>
              ${!d.photos.length ? html`<p class="muted small">Sin fotos todavía. Una foto de la entrega ayuda a dar confianza (evita caras y documentos).</p>` : ''}
              ${state.config.photos && v.can_update ? html`<div data-ev-picker></div><button class="btn btn-secondary btn-sm" type="button" data-ev-upload>${icon('camera')} Subir fotos elegidas</button>` : ''}
              <p class="hint">${icon('lock', 'inline-ico')} Las evidencias solo las ven las partes y el equipo de verificación.</p>
            </section>
            ${v.can_update && (v.need_side || v.donation_side || v.transporter || v.staff)
              ? html`<details class="card">
                  <summary>${icon('edit')} Cambiar fecha, transporte o estado</summary>
                  <form class="form" data-status-form>
                    <div class="field"><label for="st-when">Fecha y hora prevista</label><input class="input" id="st-when" name="planned_at" type="datetime-local" value="${isoToLocal(d.planned_at)}" /></div>
                    <div class="field"><label for="st-mode">Quién lo lleva</label><select class="select" id="st-mode" name="transport_mode">${selectOptions(
                      TRANSPORT_MODES.map((t) => ({ value: t, label: TRANSPORT_LABELS[t] })),
                      d.transport_mode,
                    )}</select></div>
                    <div class="two">
                      <div class="field"><label for="st-tn">Quién transporta</label><input class="input" id="st-tn" name="transporter_name" maxlength="80" value="${d.transporter_name}" /></div>
                      <div class="field"><label for="st-tp">Teléfono</label><input class="input" id="st-tp" name="transporter_phone" inputmode="tel" maxlength="24" value="${d.transporter_phone}" /></div>
                    </div>
                    <label class="check"><input type="checkbox" name="needs_volunteer" ${d.needs_volunteer ? 'checked' : ''} /> <span>Buscar persona voluntaria</span></label>
                    <div class="field"><label for="st">Estado</label><select class="select" id="st" name="status">${selectOptions(
                      manual.map((st) => ({ value: st, label: DELIVERY_STATUS_LABELS[st] })),
                      null,
                      'Sin cambio de estado',
                    )}</select>
                      <span class="hint">Usa «Con incidencia» si hubo un problema, o «Cancelada» si ya no se hará.</span></div>
                    <div class="field"><label for="st-note">Nota para las partes <span class="hint">(opcional)</span></label><textarea class="textarea" id="st-note" name="note" maxlength="500" placeholder="Ej.: el camión sale mañana a las 8"></textarea></div>
                    <div><button class="btn btn-primary btn-sm" type="submit">Guardar cambios</button></div>
                  </form>
                </details>`
              : ''}
          </div>
          <div class="stack">
            <section class="card" aria-labelledby="h-tr"><h2 class="sec-title" id="h-tr">Traslado</h2>
              <dl class="facts">
                <div><dt>Quién lo lleva</dt><dd>${transportLabel(d.transport_mode)}</dd></div>
                ${d.transporter_name ? html`<div><dt>Transporta</dt><dd>${d.transporter_name}${d.transporter_phone ? html` · <a href="tel:${d.transporter_phone}">${d.transporter_phone}</a>` : ''}</dd></div>` : ''}
                <div><dt>Prevista</dt><dd>${d.planned_at ? fmtDateTime(d.planned_at) : 'Por acordar'}</dd></div>
                ${placeRow('Se recoge en', d.pickup_point, d.pickup_place)}
                ${placeRow('Se entrega en', d.dropoff_point, d.dropoff_place)}
                ${d.received_at ? html`<div><dt>Recibida</dt><dd>${fmtDateTime(d.received_at)}</dd></div>` : ''}
              </dl>
              ${d.notes ? html`<p class="quote pre">${d.notes}</p>` : ''}
              ${v.transporter && PRE_DISPATCH.includes(d.status) && d.status !== 'con_incidencia' ? html`<button class="btn btn-ghost btn-sm" type="button" data-release>Ya no puedo llevarlo</button>` : ''}
            </section>
            ${partyCard('Quién dona', d.donation, `#/donacion/${d.donation.id}`)}
            ${partyCard('Quién recibe', d.need, `#/necesidad/${d.need.id}`)}
            <section class="card" aria-labelledby="h-share"><h2 class="sec-title" id="h-share">Seguimiento público</h2>
              <p class="small muted">Con el código <b class="num">${d.code}</b> cualquiera puede ver el estado, sin datos personales.</p>
              ${shareRow(trackUrl, `Sigue la entrega ${d.code} de Ecuador Ayuda`)}
            </section>
          </div>
        </div>`,
    );

    // Fotos privadas: se piden con la sesión o el enlace de gestión. Primero la miniatura;
    // la foto completa solo si se toca para ampliarla.
    // Con ahorro de datos, nada se descarga hasta que se toca la foto.
    for (const img of saving ? [] : $$<HTMLImageElement>('img[data-private]', root)) {
      void privateImageUrl(img.dataset.private!, true)
        .then((u) => {
          blobUrls.push(u);
          img.src = u;
        })
        .catch(() => (img.alt = 'No se pudo cargar la foto'));
    }
    const openEvidence = async (_e: Event, btn: HTMLElement) => {
      const fig = btn.closest('figure')!;
      const img = btn.querySelector('img')!;
      // Primer toque con ahorro de datos: solo la miniatura.
      if (!img.getAttribute('src')) {
        try {
          const u = await privateImageUrl(btn.dataset.evOpen!, true);
          blobUrls.push(u);
          img.src = u;
          btn.querySelector('.photo-ph')?.remove();
        } catch {
          toast('No se pudo cargar la foto.', 'error');
        }
        return;
      }
      const open = !fig.classList.contains('is-open');
      if (open && !btn.dataset.full) {
        try {
          const u = await privateImageUrl(btn.dataset.evOpen!);
          blobUrls.push(u);
          img.src = u;
          btn.dataset.full = '1';
        } catch {
          toast('No se pudo cargar la foto completa.', 'error');
          return;
        }
      }
      fig.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', `${open ? 'Achicar' : 'Ampliar'} la ${img.alt.toLowerCase()}`);
    };
    const pbox = $('[data-ev-picker]', root);
    if (pbox) picker = photoPicker(pbox, 6, 'Agregar evidencias');

    const act = async (btn: HTMLElement | null, fn: () => Promise<unknown>, ok: string) => {
      busy(btn as HTMLButtonElement);
      try {
        await fn();
        toast(ok);
        invalidate('stats:');
        void load();
      } catch (err) {
        toast((err as Error).message, 'error', 7000);
        busy(btn as HTMLButtonElement, false);
      }
    };
    const readLines = (form: HTMLElement) => $$<HTMLInputElement>('input[data-line]', form).map((i) => ({ line_id: i.dataset.line!, qty: Number(i.value) || 0 }));

    offs = [
      bindCopy(root),
      on(root, 'click', '[data-ev-open]', (e, btn) => void openEvidence(e, btn)),
      on<SubmitEvent>(root, 'submit', '[data-receive]', (e, form) => {
        e.preventDefault();
        const lines = readLines(form);
        if (!lines.some((l) => l.qty > 0)) {
          showFormError(form, 'Indica cuánto recibiste.');
          return;
        }
        const note = readForm(form as HTMLFormElement).note || undefined;
        void act($('button[type=submit]', form), () => api.post(`/deliveries/${id}/receive`, { lines, note }, { key: sendKey(form) }), 'Listo: quedó registrado lo que llegó. ¡Gracias!');
      }),
      on<SubmitEvent>(root, 'submit', '[data-dispatch]', (e, form) => {
        e.preventDefault();
        const note = readForm(form as HTMLFormElement).note || undefined;
        void act($('button[type=submit]', form), () => api.post(`/deliveries/${id}/dispatch`, { lines: readLines(form), note }, { key: sendKey(form) }), 'Listo: avisamos que ya salió.');
      }),
      on<SubmitEvent>(root, 'submit', '[data-status-form]', async (e, form) => {
        e.preventDefault();
        const f = readForm(form as HTMLFormElement);
        if (f.status === 'cancelada') {
          const ok = await askDialog({ title: 'Cancelar la entrega', text: 'Lo comprometido vuelve a quedar pendiente de entregar.', confirm: 'Cancelar entrega', danger: true });
          if (ok === null) return;
        }
        const body: Record<string, unknown> = {
          note: f.note || undefined,
          planned_at: f.planned_at ? localToIso(f.planned_at) : null,
          transport_mode: f.transport_mode,
          transporter_name: f.transporter_name,
          transporter_phone: f.transporter_phone,
          needs_volunteer: f.needs_volunteer === 'on',
        };
        if (f.status) body.status = f.status;
        void act($('button[type=submit]', form), () => api.patch(`/deliveries/${id}`, body), 'Entrega actualizada.');
      }),
      on(root, 'click', '[data-release]', async (_e, btn) => {
        const ok = await askDialog({ title: 'Dejar el traslado', text: 'Volverá a aparecer para otras personas voluntarias y avisaremos a las partes.', confirm: 'Dejar traslado' });
        if (ok === null) return;
        void act(btn, () => api.post(`/deliveries/${id}/release`), 'Dejaste el traslado.');
      }),
      on(root, 'click', '[data-ev-upload]', async (_e, btn) => {
        if (!picker || !(await uploadPicked(picker, 'delivery', id, btn as HTMLButtonElement))) return;
        toast('Evidencias subidas.');
        void load();
      }),
    ];
  };

  const load = () => loadInto(root, () => api.get<DeliveryDetail>(`/deliveries/${id}`), draw, 6);
  void load();
  return () => {
    cleanup();
    blobUrls.forEach((u) => URL.revokeObjectURL(u));
  };
}

function placeRow(label: string, point: DeliveryDetail['pickup_point'], place: string): Html {
  if (!point && !place) return html``;
  return html`<div><dt>${label}</dt><dd>${point
    ? html`<a href="#/centro/${point.id}">${point.name}</a>${point.address ? html`<br /><span class="muted small">${point.address}</span>` : ''}
        <br /><a class="small" href="${directionsUrl(point.lat, point.lng)}" target="_blank" rel="noopener">Cómo llegar</a>`
    : ''}${place ? html`${point ? html`<br />` : ''}${place}` : ''}</dd></div>`;
}

function partyCard(title: string, p: { title: string; contact: Contact | null }, href: string): Html {
  const c = p.contact;
  return html`<section class="card"><h2 class="sec-title">${title}</h2>
    <p><a href="${href}">${p.title}</a></p>
    ${c
      ? html`<div class="contact-box"><b>${c.name}</b>${c.address ? html`<span>${c.address}</span>` : ''}
          <div class="btn-row"><a class="btn btn-secondary btn-sm" href="tel:${c.phone.replace(/[^\d+]/g, '')}">${icon('phone')} Llamar</a>
            <a class="btn btn-wa btn-sm" href="${whatsappTo(c.phone)}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>
            ${c.lat !== null && c.lng !== null ? html`<a class="btn btn-secondary btn-sm" href="${directionsUrl(c.lat, c.lng)}" target="_blank" rel="noopener">${icon('route')} Cómo llegar</a>` : ''}</div></div>`
      : html`<p class="small muted">El contacto se muestra solo si esa parte autorizó compartirlo. Pueden escribirse por «Mensajes».</p>`}
  </section>`;
}

/** Línea de tiempo accesible: lista ordenada con el paso actual marcado. */
export function timeline(status: string, events: { status: string; created_at: string; note?: string; actor?: string }[]): Html {
  const off = status === 'cancelada' || status === 'con_incidencia';
  const partial = status === 'recibida_parcial';
  let reached = partial ? PATH.length - 1 : PATH.indexOf(status as DeliveryStatus);
  if (reached < 0) {
    // Incidencia o cancelación: el último estado normal alcanzado según el historial.
    reached = 0;
    for (const e of events) reached = Math.max(reached, PATH.indexOf(e.status as DeliveryStatus));
  }
  const when = (s: string) => {
    const ev = [...events].reverse().find((e) => e.status === s);
    return ev ? timeAgo(ev.created_at) : '';
  };
  return html`${off
      ? html`<p class="notice ${status === 'cancelada' ? '' : 'warn'}" role="status">${icon('alert')}<span><b>${DELIVERY_STATUS_LABELS[status as DeliveryStatus]}</b>${(() => {
          const ev = [...events].reverse().find((e) => e.status === status);
          return ev?.note ? html`: ${ev.note}` : '';
        })()}</span></p>`
      : ''}
    <ol class="timeline">${PATH.map((s, i) => {
      const done = i < reached || (i === reached && (status === 'recibida' || off));
      const current = i === reached && !done;
      const label = s === 'recibida' && partial ? 'Recibida en parte' : DELIVERY_STATUS_LABELS[s];
      return html`<li class="${done ? 'done' : current ? 'current' : ''}" ${current ? raw('aria-current="step"') : ''}>
        <span class="dot" aria-hidden="true">${done ? icon('check') : ''}</span>
        <span class="tl-label">${label}</span>
        <span class="tl-when muted small">${when(s === 'recibida' && partial ? 'recibida_parcial' : s)}</span>
      </li>`;
    })}</ol>
    ${events.length
      ? html`<details class="events"><summary class="small">Historial (${events.length})</summary>
          <ul class="plain small history-list">${[...events].reverse().map(
            (e) => html`<li><b>${DELIVERY_STATUS_LABELS[e.status as DeliveryStatus] ?? e.status}</b>${e.note ? html` — ${e.note}` : ''}
              <span class="muted">${e.actor ? `${e.actor} · ` : ''}${fmtDateTime(e.created_at)}</span></li>`,
          )}</ul></details>`
      : ''}`;
}
