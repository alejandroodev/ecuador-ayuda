// "Quiero ayudar": ofrecer productos a una necesidad sin haber publicado antes una donación.
import { DELIVERY_MODES, DELIVERY_MODE_LABELS, MAX_PHOTOS, needsPhoto } from '../../../src/shared/constants';
import { getProvince } from '../../../src/shared/territory';
import { $, $$, busy, html, isoToDate, listen, localToIso, mount } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type PubDetail } from '../api';
import { backLink, bindCopy, errorBox, invalidate, manageLinkCard, placeOf, skeletonRows, unitLabel, urgencyTag } from '../components';
import {
  bindPlace,
  choiceGroup,
  consentField,
  contactFields,
  honeypot,
  locationField,
  mountTurnstile,
  optNumber,
  photoPicker,
  photoRetry,
  placeFields,
  readForm,
  selectOptions,
  showFormError,
  uploadPhotos,
  type PreparedPhoto,
} from '../forms';
import { manageUrl, saveLink } from '../links';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import type { ViewContext } from '../router';

export async function ofrecerView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(5));
  let need: PubDetail;
  try {
    [need] = await Promise.all([api.get<PubDetail>(`/needs/${id}`), whenConfigLoaded(), whenSessionLoaded()]);
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  document.title = `Ayudar: ${need.title} · Ecuador Ayuda`;
  const pending = need.items.filter((it) => (it.qty_pending ?? 0) > 0);
  const open = ['abierta', 'parcialmente_cubierta'].includes(need.status);

  if (need.viewer.owner || !open || !pending.length) {
    mount(
      root,
      html`${backLink(`#/necesidad/${id}`, 'Volver a la necesidad')}
        <div class="card">${need.viewer.owner
          ? html`<p>Esta necesidad es tuya. Puedes gestionarla desde <a href="#/gestionar/necesidad/${id}">Gestionar</a>.</p>`
          : html`<p>Esta necesidad ya no tiene productos pendientes. ¡Gracias! Mira otras <a href="#/necesidades">necesidades</a>.</p>`}</div>`,
    );
    return;
  }

  mount(
    root,
    html`${backLink(`#/necesidad/${id}`, 'Volver a la necesidad')}
      <header class="detail-head">
        <p class="eyebrow">Quiero ayudar a</p>
        <h1>${need.title}</h1>
        <p class="muted">${urgencyTag(need.urgency)} ${placeOf(need)}</p>
      </header>
      <form class="card form" data-offer novalidate>
        <fieldset class="stack-tight">
          <legend class="sec-title">¿Qué puedes dar?</legend>
          <p class="hint">Escribe cuánto puedes dar de cada producto. Deja en 0 lo que no tengas.</p>
          ${pending.map(
            (it) => html`<label class="offer-line">
              <span><b>${it.label}</b><span class="row-sub">Faltan ${it.qty_pending} ${unitLabel(it.unit)}</span></span>
              <span class="qty-field"><input class="input num" type="number" min="0" max="${it.qty_pending}" step="1" value="0" inputmode="numeric" data-item="${it.id}" aria-label="Cantidad de ${it.label}" /> <span>${unitLabel(it.unit)}</span></span>
            </label>`,
          )}
        </fieldset>
        ${state.config.photos
          ? html`<fieldset class="stack-tight">
              <legend class="sec-title">Foto de lo que ofreces</legend>
              <p class="hint" data-photo-intro></p>
              <div data-photos></div>
            </fieldset>`
          : ''}
        <div class="field"><label for="o-msg">Mensaje para quien publicó <span class="hint">(opcional)</span></label>
          <textarea class="textarea" id="o-msg" name="message" maxlength="500" placeholder="Ej.: Puedo llevarlo el sábado en la mañana."></textarea></div>
        ${choiceGroup(
          'delivery_mode',
          '¿Cómo llegaría?',
          DELIVERY_MODES.map((m) => ({ value: m, label: DELIVERY_MODE_LABELS[m] })),
          'coordinar',
        )}
        <div class="field"><label for="o-until">Lo tengo disponible hasta <span class="hint">(opcional)</span></label>
          <input class="input" id="o-until" name="available_until" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
        <fieldset class="stack-tight">
          <legend class="sec-title">¿Desde dónde?</legend>
          ${placeFields({ id: 'o' })}
          <div class="field"><label for="o-loc">Parroquia, barrio o comunidad <span class="hint">(opcional)</span></label>
            <input class="input" id="o-loc" name="locality" maxlength="120" /></div>
          <div data-loc-field></div>
        </fieldset>
        <fieldset class="stack-tight">
          <legend class="sec-title">Tu contacto</legend>
          ${contactFields()}
          ${state.orgs.length
            ? html`<div class="field"><label for="o-org">Ofrecer como</label>
                <select class="select" id="o-org" name="org_id">${selectOptions(state.orgs.map((o) => ({ value: o.id, label: o.name })), null, 'A mi nombre')}</select></div>`
            : ''}
        </fieldset>
        ${!state.user
          ? html`<p class="notice">${icon('link')}<span>No necesitas cuenta: te daremos un enlace para seguir tu ofrecimiento. ¿Tienes cuenta? <a href="#/entrar?next=${encodeURIComponent(`/ofrecer/${id}`)}">Entra primero</a>.</span></p>`
          : ''}
        ${consentField()}
        ${honeypot()}
        <div data-turnstile></div>
        <div class="btn-row"><button class="btn btn-primary" type="submit">${icon('heart')} Enviar ofrecimiento</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-offer]', root)!;
  const turnstile = mountTurnstile($('[data-turnstile]', form)!);
  const pbox = $('[data-photos]', form);
  const picker = pbox ? photoPicker(pbox, MAX_PHOTOS, 'Agregar foto') : null;
  const unitOf = new Map(pending.map((it) => [it.id, it.unit]));
  const readLines = () =>
    $$<HTMLInputElement>('input[data-item]', form)
      .map((inp) => ({ need_item_id: inp.dataset.item!, qty: Number(inp.value) }))
      .filter((l) => Number.isInteger(l.qty) && l.qty > 0);
  // Ofrecer bienes pide al menos una foto; solo transporte, horas o espacio, no.
  // Antes de escribir cantidades se decide por lo que falta en la necesidad.
  const photoRequired = () => {
    if (!picker) return false;
    const lines = readLines();
    return needsPhoto(lines.length ? lines.map((l) => ({ unit: unitOf.get(l.need_item_id) ?? '' })) : pending);
  };
  const refreshPhotoIntro = () => {
    const intro = $('[data-photo-intro]', form);
    if (intro)
      intro.textContent = photoRequired()
        ? 'Obligatoria para productos: agrega al menos una foto de lo que vas a dar. Así quien publicó sabe qué recibe y en qué estado.'
        : 'Opcional: para transporte, horas de trabajo o espacio no hace falta foto.';
  };
  refreshPhotoIntro();
  const locOff = locationField($('[data-loc-field]', form)!, {
    label: 'Ubicación en el mapa',
    hint: 'Opcional. Ayuda a calcular la distancia; en público solo se ve la zona aproximada.',
    initial: state.location ? { lat: state.location.lat, lng: state.location.lng } : null,
    center: () => {
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)!.value);
      return p ? { lat: p.lat, lng: p.lng, zoom: 11 } : null;
    },
  });

  const offs = [
    bindPlace(root),
    listen(form, 'input', (e) => {
      if ((e.target as HTMLElement).matches('input[data-item]')) refreshPhotoIntro();
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const lines = readLines();
      if (!lines.length) {
        showFormError(form, 'Escribe cuánto puedes dar de al menos un producto.');
        $<HTMLInputElement>('input[data-item]', form)?.focus();
        return;
      }
      if (picker?.preparing()) {
        showFormError(form, 'Espera un momento: estamos preparando la foto.');
        return;
      }
      if (photoRequired() && !picker?.blobs().length) {
        showFormError(form, 'Agrega al menos una foto de lo que vas a dar.');
        picker?.focus();
        return;
      }
      for (const el of $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea', form)) {
        if (!el.checkValidity()) {
          el.reportValidity();
          return;
        }
      }
      const v = readForm(form);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        const token = (await turnstile)();
        const r = await api.post<{ donation_id: string; manage_token: string | null }>('/commitments/offer', {
          need_id: id,
          lines,
          message: v.message || undefined,
          province_code: v.province_code,
          canton_code: v.canton_code,
          locality: v.locality || undefined,
          lat: optNumber(v.lat),
          lng: optNumber(v.lng),
          delivery_mode: v.delivery_mode,
          available_until: v.available_until ? localToIso(v.available_until) : null,
          contact_name: v.contact_name,
          contact_phone: v.contact_phone,
          share_contact: v.share_contact === 'on',
          org_id: v.org_id || null,
          consent: v.consent === 'on',
          turnstile_token: token,
          website: v.website,
        });
        const title = `Aporte para: ${need.title}`.slice(0, 120);
        if (r.manage_token) saveLink({ kind: 'donation', id: r.donation_id, token: r.manage_token, title });
        // Las fotos se suben después (con el enlace ya guardado, que autoriza la subida).
        let failed: PreparedPhoto[] = [];
        const blobs = picker?.blobs() ?? [];
        if (blobs.length) {
          btn!.textContent = blobs.length === 1 ? 'Subiendo la foto…' : `Subiendo ${blobs.length} fotos…`;
          failed = await uploadPhotos('donation', r.donation_id, blobs);
        }
        invalidate('stats:');
        mount(
          root,
          html`<div class="card success">
              <div class="ok-mark">${icon('check')}</div>
              <h2>¡Gracias! Enviamos tu ofrecimiento</h2>
              <p>Quien publicó la necesidad verá lo que ofreces y decidirá si lo acepta. Cuando lo acepte, podrán ver sus contactos y programar la entrega.</p>
              ${failed.length ? html`<div data-photo-retry-box></div>` : ''}
            </div>
            ${r.manage_token ? manageLinkCard(manageUrl('donation', r.donation_id, r.manage_token), title) : ''}
            <div class="btn-row">
              <a class="btn btn-primary" href="#/gestionar/donacion/${r.donation_id}">Ver mi ofrecimiento</a>
              <a class="btn btn-secondary" href="#/necesidades">Ver otras necesidades</a>
            </div>`,
        );
        offs.push(bindCopy(root));
        const box = $('[data-photo-retry-box]', root);
        if (box) offs.push(photoRetry(box, 'donation', r.donation_id, failed, `#/gestionar/donacion/${r.donation_id}`));
        window.scrollTo(0, 0);
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.');
      }
    }),
  ];
  return () => {
    offs.forEach((o) => o());
    picker?.destroy();
    locOff();
  };
}
