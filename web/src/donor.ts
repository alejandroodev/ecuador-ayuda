// Datos de quien da ayuda (cómo llega, desde dónde, contacto), compartidos por "Ofrecer ayuda" a una
// necesidad y "Ayudar a la zona". Si el teléfono ya conoce el lugar y el contacto, se muestran
// resumidos con "Cambiar".
import { DELIVERY_MODES, DELIVERY_MODE_LABELS } from '../../src/shared/constants';
import { getProvince, placeLabel } from '../../src/shared/territory';
import { $, $$, html, isoToDate, localToIso, on, type Html } from './dom';
import { icon } from './icons';
import {
  bindPlace,
  choiceGroup,
  consentField,
  contactFields,
  honeypot,
  locationField,
  optNumber,
  placeFields,
  rememberField,
  selectOptions,
} from './forms';
import { rememberData, rememberOff, savedData, type PubData } from './remember';
import { state } from './state';
import { api, type MyInventory } from './api';

export interface DonorDefaults {
  saved: PubData;
  contact: { contact_name: string; contact_phone: string; share_contact: boolean };
  knowsPlace: boolean;
  knowsContact: boolean;
  orgId: string | null;
}

export function donorDefaults(): DonorDefaults {
  const saved = savedData();
  const contact = {
    contact_name: saved.contact_name || state.user?.name || '',
    contact_phone: saved.contact_phone || state.user?.phone || '',
    share_contact: saved.share_contact ?? false,
  };
  return {
    saved,
    contact,
    knowsPlace: Boolean(saved.province_code && saved.canton_code),
    knowsContact: Boolean(contact.contact_name && contact.contact_phone),
    orgId: saved.org_id && state.orgs.some((o) => o.id === saved.org_id) ? saved.org_id : null,
  };
}

/** Cómo y desde dónde, contacto, mensaje, recordar, aviso sin cuenta y consentimiento. */
export function donorFields(d: DonorDefaults, opts: { next: string; messageLabel: string; messagePlaceholder: string }): Html {
  const { saved, contact } = d;
  return html`<fieldset class="stack-tight">
      <legend class="group-title">¿Cómo y desde dónde?</legend>
      ${choiceGroup(
        'delivery_mode',
        '¿Quién lo lleva o dónde se retira?',
        DELIVERY_MODES.map((m) => ({ value: m, label: DELIVERY_MODE_LABELS[m] })),
        saved.delivery_mode && saved.delivery_mode !== 'centro' ? saved.delivery_mode : 'coordinar',
      )}
      ${d.knowsPlace
        ? html`<dl class="review-list" data-row="place"><div class="review-row"><dt>Desde</dt><dd>${placeLabel(saved.province_code!, saved.canton_code!, saved.locality)}</dd>
            <button class="btn btn-ghost btn-sm" type="button" data-reveal="place" aria-label="Cambiar el lugar">Cambiar</button></div></dl>`
        : ''}
      <div class="stack-tight" data-part="place" ${d.knowsPlace ? 'hidden' : ''}>
        ${placeFields({ id: 'o', province: saved.province_code ?? null, canton: saved.canton_code ?? null })}
        <div class="field"><label for="o-loc">Parroquia, barrio o comunidad <span class="hint">(opcional)</span></label>
          <input class="input" id="o-loc" name="locality" maxlength="120" value="${saved.locality ?? ''}" /></div>
        <div data-loc-field></div>
      </div>
      <details class="more">
        <summary>Fecha límite para entregarlo <span class="hint">(opcional)</span></summary>
        <div class="field"><label for="o-until">Lo tengo disponible hasta</label>
          <input class="input" id="o-until" name="available_until" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
      </details>
    </fieldset>
    <fieldset class="stack-tight">
      <legend class="group-title">Tu contacto</legend>
      ${d.knowsContact
        ? html`<dl class="review-list" data-row="contact"><div class="review-row"><dt>Contacto</dt><dd>${contact.contact_name} · ${contact.contact_phone} <span class="muted">${contact.share_contact ? '(privado; lo verá quien coordine contigo)' : '(privado)'}</span></dd>
            <button class="btn btn-ghost btn-sm" type="button" data-reveal="contact" aria-label="Cambiar el contacto">Cambiar</button></div></dl>`
        : ''}
      <div class="stack-tight" data-part="contact" ${d.knowsContact ? 'hidden' : ''}>${contactFields(contact)}</div>
      ${state.orgs.length
        ? html`<div class="field"><label for="o-org">Ofrecer como</label>
            <select class="select" id="o-org" name="org_id">${selectOptions(state.orgs.map((o) => ({ value: o.id, label: o.name })), d.orgId, 'A mi nombre')}</select></div>`
        : ''}
    </fieldset>
    <details class="more">
      <summary>Agregar un mensaje <span class="hint">(opcional)</span></summary>
      <div class="field"><label for="o-msg">${opts.messageLabel}</label>
        <textarea class="textarea" id="o-msg" name="message" maxlength="500" placeholder="${opts.messagePlaceholder}"></textarea></div>
    </details>
    ${rememberField(!rememberOff())}
    ${!state.user
      ? html`<p class="notice">${icon('link')}<span>No necesitas cuenta: te daremos un enlace para seguir tu ofrecimiento. ¿Tienes cuenta? <a href="#/entrar?next=${encodeURIComponent(opts.next)}">Entra primero</a>.</span></p>`
      : ''}
    ${consentField()}
    ${honeypot()}
    <div data-turnstile></div>`;
}

/** Activa los campos: provincia y cantón enlazados, ubicación, "Cambiar" y la validación. */
export function bindDonor(form: HTMLFormElement, d: DonorDefaults) {
  const reveal = (part: string) => {
    const box = $(`[data-part="${part}"]`, form);
    if (box) box.hidden = false;
    $(`[data-row="${part}"]`, form)?.remove();
  };
  const locOff = locationField($('[data-loc-field]', form)!, {
    label: 'Ubicación en el mapa',
    hint: 'Opcional. Ayuda a calcular la distancia; en público solo se ve la zona aproximada.',
    initial:
      d.saved.lat != null && d.saved.lng != null
        ? { lat: d.saved.lat, lng: d.saved.lng }
        : state.location
          ? { lat: state.location.lat, lng: state.location.lng }
          : null,
    center: () => {
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)!.value);
      return p ? { lat: p.lat, lng: p.lng, zoom: 11 } : null;
    },
  });
  const offs = [
    bindPlace(form),
    on(form, 'click', '[data-reveal]', (_e, btn) => {
      const part = btn.dataset.reveal!;
      reveal(part);
      $<HTMLElement>(`[data-part="${part}"] select, [data-part="${part}"] input`, form)?.focus();
    }),
  ];
  /** Revisa los campos; si uno está plegado, lo abre antes de avisar. */
  const validate = (): boolean => {
    for (const el of $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea', form)) {
      if (el.offsetParent === null && !el.closest('[data-part], details')) continue; // pasos ocultos de la propia pantalla
      if (!el.checkValidity()) {
        const part = el.closest<HTMLElement>('[data-part]');
        if (part?.hidden) reveal(part.dataset.part!);
        const more = el.closest('details');
        if (more) more.open = true;
        el.reportValidity();
        return false;
      }
    }
    return true;
  };
  return {
    reveal,
    validate,
    destroy: () => {
      offs.forEach((o) => o());
      locOff();
    },
  };
}

/** Lo que va al servidor sobre quien da. */
export function donorPayload(v: Record<string, string>) {
  return {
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
    website: v.website,
  };
}

/** Recuerda (o borra, si la persona lo pidió) el lugar y el contacto para la próxima vez. */
export function rememberDonor(v: Record<string, string>) {
  rememberData(
    {
      province_code: v.province_code,
      canton_code: v.canton_code,
      locality: v.locality,
      lat: optNumber(v.lat),
      lng: optNumber(v.lng),
      contact_name: v.contact_name,
      contact_phone: v.contact_phone,
      share_contact: v.share_contact === 'on',
      org_id: v.org_id || null,
      delivery_mode: v.delivery_mode,
    },
    v.remember === 'on',
  );
}

// ---------- Dar desde el inventario de un centro ----------
/** Inventarios que lleva la persona (si es parte de la organización de un centro). */
export async function loadMyInventories(): Promise<MyInventory[]> {
  if (!state.user || (!state.orgs.length && state.user.role !== 'admin' && state.user.role !== 'verificador')) return [];
  try {
    return (await api.get<{ items: MyInventory[] }>('/points/inventories/mine')).items.filter((i) => i.items.length);
  } catch {
    return [];
  }
}

/** Mismo producto en la misma unidad (como lo empareja el servidor). */
export const stockKey = (it: { product_id: string | null; label: string; unit: string }) => `${it.product_id ?? it.label.trim().toLowerCase()}|${it.unit}`;

/** "¿Desde dónde das?": algo nuevo o el inventario de un centro. */
export function sourceChoice(invs: MyInventory[]): Html {
  return choiceGroup(
    'source',
    '¿Desde dónde das?',
    [{ value: '', label: 'Algo nuevo' }, ...invs.map((i) => ({ value: i.donation_id, label: `Inventario de ${i.point_name}` }))],
    '',
    true,
    'group-title',
  );
}

/**
 * Ajusta las cantidades a lo que hay en el inventario elegido (o las devuelve a lo que falta).
 * Cada campo lleva data-key (producto y unidad) y data-pending; su texto, [data-sub].
 */
export function applyStock(form: HTMLElement, inv: MyInventory | null) {
  const stock = new Map((inv?.items ?? []).map((i) => [stockKey(i), i.free]));
  for (const input of $$<HTMLInputElement>('input[data-key]', form)) {
    const pending = Number(input.dataset.pending);
    const line = input.closest('.offer-line');
    const sub = line ? $<HTMLElement>('[data-sub]', line) : null;
    if (!inv) {
      input.max = String(pending);
      input.disabled = false;
      if (sub) sub.textContent = sub.dataset.sub ?? '';
      line?.classList.remove('is-off');
      continue;
    }
    const have = stock.get(input.dataset.key!) ?? 0;
    const max = Math.min(pending, have);
    input.max = String(max);
    input.disabled = max <= 0;
    if (Number(input.value) > max) input.value = String(Math.max(0, max));
    line?.classList.toggle('is-off', max <= 0);
    const unit = input.parentElement?.querySelector('span')?.textContent?.trim() ?? '';
    if (sub) sub.textContent = max > 0 ? `${sub.dataset.sub} · tienes ${have} ${unit}`.trim() : 'No lo tienes en el inventario';
  }
  // Lo de publicar algo nuevo (foto, lugar, contacto) no hace falta al dar desde el inventario.
  for (const el of $$<HTMLElement>('[data-new-only]', form)) el.hidden = Boolean(inv);
}
