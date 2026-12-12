// Publicar una necesidad o una donación, sin cuenta si se quiere: asistente por pasos.
import { BENEFICIARY_LABELS, BENEFICIARY_TYPES, DELIVERY_MODES, DELIVERY_MODE_LABELS, MAX_PHOTOS, URGENCIES, URGENCY_LABELS, needsPhoto } from '../../../src/shared/constants';
import { getProvince } from '../../../src/shared/territory';
import { $, $$, busy, html, isoToDate, listen, localToIso, mount, on, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type Point } from '../api';
import { bindCopy, errorBox, invalidate, loadCatalog, manageLinkCard, pageHead, skeletonRows } from '../components';
import {
  bindPlace,
  choiceGroup,
  consentField,
  contactFields,
  honeypot,
  itemsEditor,
  locationField,
  mountTurnstile,
  optInt,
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
import { manageUrl, saveLink, type PubKind } from '../links';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import type { ViewContext } from '../router';

export function publicarView({ root }: ViewContext) {
  mount(
    root,
    html`${pageHead('Publicar', '¿Qué quieres publicar? No necesitas cuenta: te damos un enlace para gestionarla.')}
      <nav class="actions" aria-label="Tipo de publicación">
        <a class="action primary" href="#/publicar/necesidad">${icon('hand')}<div><b>Una necesidad</b><span>Lo que le falta a tu familia, comunidad o albergue</span></div></a>
        <a class="action" href="#/publicar/donacion">${icon('heart')}<div><b>Una donación</b><span>Lo que puedes dar: productos, transporte, espacio</span></div></a>
      </nav>
      <p class="notice">${icon('info')}<span>¿Quieres ayudar a una necesidad concreta? Entra a ella desde <a href="#/necesidades">Necesidades</a> y toca «Quiero ayudar».</span></p>`,
  );
}

export const publicarNecesidadView = (ctx: ViewContext) => wizard(ctx, 'need');
export const publicarDonacionView = (ctx: ViewContext) => wizard(ctx, 'donation');

interface Step {
  key: string;
  title: string;
  body: Html;
}

async function wizard({ root }: ViewContext, kind: PubKind) {
  const isNeed = kind === 'need';
  mount(root, skeletonRows(4));
  let catalog;
  try {
    [catalog] = await Promise.all([loadCatalog(), whenConfigLoaded(), whenSessionLoaded()]);
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  const photos = state.config.photos;
  const loc = state.location;

  const steps: Step[] = [
    {
      key: 'items',
      title: isNeed ? '¿Qué hace falta?' : '¿Qué puedes donar?',
      body: html`<p class="muted">${isNeed ? 'Agrega cada producto con la cantidad que falta. Puedes agregar varios.' : 'Agrega cada producto con la cantidad que puedes dar.'}</p>
        <div data-items-editor></div>`,
    },
    {
      key: 'details',
      title: 'Detalles',
      body: html`<div class="field"><label for="p-title">Título</label>
          <input class="input" id="p-title" name="title" required minlength="3" maxlength="120" placeholder="${isNeed ? 'Ej.: Agua y colchones para 12 familias' : 'Ej.: Kits de alimentos para entregar'}" />
          <span class="hint">Corto y claro. Sin nombres ni teléfonos.</span></div>
        <div class="field"><label for="p-desc">Descripción <span class="hint">(opcional)</span></label>
          <textarea class="textarea" id="p-desc" name="description" maxlength="1500" placeholder="${isNeed ? 'Qué pasó, para cuántas personas, cómo llegar a la zona…' : 'Estado de los productos, horarios, condiciones…'}"></textarea></div>
        ${isNeed
          ? html`${choiceGroup(
              'urgency',
              '¿Qué tan urgente es?',
              [...URGENCIES].reverse().map((u) => ({ value: u, label: URGENCY_LABELS[u] })),
              'media',
            )}
            <p class="hint">Crítica: riesgo para la vida o la salud en horas. Alta: hace falta hoy o mañana.</p>
            ${choiceGroup(
              'beneficiary_type',
              '¿Para quién es?',
              BENEFICIARY_TYPES.map((b) => ({ value: b, label: BENEFICIARY_LABELS[b] })),
              'familia',
            )}
            <div class="two">
              <div class="field"><label for="p-people">Personas que reciben <span class="hint">(aprox.)</span></label>
                <input class="input num" id="p-people" name="people_count" type="number" inputmode="numeric" min="1" max="1000000" /></div>
              <div class="field"><label for="p-by">Se necesita antes de <span class="hint">(opcional)</span></label>
                <input class="input" id="p-by" name="needed_by" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
            </div>`
          : html`${choiceGroup(
              'delivery_mode',
              '¿Cómo se entrega?',
              DELIVERY_MODES.map((m) => ({ value: m, label: DELIVERY_MODE_LABELS[m] })),
              'coordinar',
            )}
            <div class="two">
              <div class="field"><label for="p-from">Disponible desde <span class="hint">(opcional)</span></label>
                <input class="input" id="p-from" name="available_from" type="date" /></div>
              <div class="field"><label for="p-until">Disponible hasta <span class="hint">(opcional)</span></label>
                <input class="input" id="p-until" name="available_until" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
            </div>`}`,
    },
    {
      key: 'place',
      title: '¿Dónde?',
      body: html`${placeFields({ province: null, id: 'p' })}
        <div class="field"><label for="p-loc">Parroquia, barrio o comunidad <span class="hint">(opcional)</span></label>
          <input class="input" id="p-loc" name="locality" maxlength="120" /></div>
        ${!isNeed ? html`<div class="field" data-point-field hidden><label for="p-point">Centro de acopio</label>
            <select class="select" id="p-point" name="point_id"><option value="">Elige primero la provincia</option></select></div>` : ''}
        <div class="field"><label for="p-addr">Dirección o referencia <span class="hint">(privada)</span></label>
          <input class="input" id="p-addr" name="address" maxlength="200" autocomplete="street-address" />
          <span class="hint">Solo la verá quien coordine contigo, si lo autorizas en el último paso.</span></div>
        <div data-loc-field></div>`,
    },
    ...(photos
      ? [
          {
            key: 'photos',
            title: 'Fotos',
            body: html`<p class="muted" data-photo-intro>${isNeed ? 'Opcional. Una foto ayuda a que te crean y a entender la situación.' : ''}</p><div data-photos></div>`,
          },
        ]
      : []),
    {
      key: 'contact',
      title: 'Contacto y publicar',
      body: html`${contactFields()}
        ${state.orgs.length
          ? html`<div class="field"><label for="p-org">Publicar como</label>
              <select class="select" id="p-org" name="org_id">${selectOptions(
                state.orgs.map((o) => ({ value: o.id, label: o.name })),
                null,
                state.user ? `A mi nombre (${state.user.name})` : 'A mi nombre',
              )}</select></div>`
          : ''}
        ${!state.user
          ? html`<p class="notice">${icon('link')}<span>Publicas sin cuenta: al terminar te damos un enlace secreto para gestionar tu publicación. ¿Tienes cuenta? <a href="#/entrar?next=${encodeURIComponent(`/publicar/${isNeed ? 'necesidad' : 'donacion'}`)}">Entra primero</a>.</span></p>`
          : ''}
        ${consentField()}
        ${honeypot()}
        <div data-turnstile></div>`,
    },
  ];

  mount(
    root,
    html`${pageHead(isNeed ? 'Publicar una necesidad' : 'Publicar una donación')}
      <form class="card form wizard" data-wizard novalidate>
        <ol class="stepper" aria-label="Pasos">${steps.map((s, i) => html`<li data-step-dot="${i}"><span class="num">${i + 1}</span><span class="step-name">${s.title}</span></li>`)}</ol>
        ${steps.map(
          (s, i) => html`<fieldset class="step" data-step="${i}" ${i ? 'hidden' : ''}>
            <legend class="step-title" tabindex="-1"><span class="muted small">Paso ${i + 1} de ${steps.length}</span>${s.title}</legend>
            ${s.body}
          </fieldset>`,
        )}
        <div class="wizard-nav">
          <button class="btn btn-secondary" type="button" data-prev hidden>${icon('back')} Atrás</button>
          <button class="btn btn-primary" type="button" data-next>Siguiente ${icon('chevron')}</button>
          <button class="btn btn-primary" type="submit" data-submit hidden>${icon('check')} Publicar</button>
        </div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-wizard]', root)!;
  const editor = itemsEditor($('[data-items-editor]', root)!, catalog, kind);
  const picker = photos ? photoPicker($('[data-photos]', root)!, MAX_PHOTOS) : null;
  const locOff = locationField($('[data-loc-field]', root)!, {
    label: 'Ubicación en el mapa',
    hint: 'Opcional. En público solo se muestra la zona aproximada (~1 km).',
    initial: null,
    center: () => {
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)!.value);
      if (p) return { lat: p.lat, lng: p.lng, zoom: 11 };
      return loc ? { lat: loc.lat, lng: loc.lng, zoom: 13 } : null;
    },
  });
  let turnstile: (() => string | undefined) | null = null;
  let current = 0;
  // Donar bienes pide al menos una foto (si el servidor guarda fotos); transporte, horas o espacio, no.
  const photoRequired = () => {
    if (isNeed || !picker) return false;
    const items = editor.read();
    return Array.isArray(items) && needsPhoto(items);
  };
  const photosStep = steps.findIndex((s) => s.key === 'photos');
  const photoProblem = (): string | null => {
    if (!picker) return null;
    if (picker.preparing()) return 'Espera un momento: estamos preparando la foto.';
    if (photoRequired() && !picker.blobs().length) return 'Agrega al menos una foto de lo que vas a donar.';
    return null;
  };
  $('[data-step-dot="0"]', form)?.setAttribute('aria-current', 'step');

  const show = (i: number) => {
    current = i;
    $$('[data-step]', form).forEach((el) => (el.hidden = Number(el.dataset.step) !== i));
    $$('[data-step-dot]', form).forEach((el) => {
      const n = Number(el.dataset.stepDot);
      el.classList.toggle('done', n < i);
      if (n === i) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    $('[data-prev]', form)!.hidden = i === 0;
    $('[data-next]', form)!.hidden = i === steps.length - 1;
    $('[data-submit]', form)!.hidden = i !== steps.length - 1;
    showFormError(form, null);
    if (steps[i].key === 'details') {
      const title = $<HTMLInputElement>('input[name=title]', form)!;
      if (!title.value) {
        const items = editor.read();
        if (Array.isArray(items)) {
          const names = items
            .slice(0, 2)
            .map((it) => (it.product_id ? catalog.products.find((p) => p.id === it.product_id)?.name : it.label) ?? '')
            .filter(Boolean)
            // "Agua potable y kit alimenticio": solo la primera palabra con mayúscula.
            .map((n, i) => (i === 0 ? n : n.charAt(0).toLowerCase() + n.slice(1)));
          if (names.length) title.value = names.join(items.length > 2 ? ', ' : ' y ') + (items.length > 2 ? ' y más' : '');
        }
      }
    }
    if (steps[i].key === 'photos' && !isNeed) {
      $('[data-photo-intro]', form)!.textContent = photoRequired()
        ? 'Obligatoria: agrega al menos una foto de lo que vas a donar. Ayuda a que confíen en tu donación y a ver en qué estado está.'
        : 'Opcional: para transporte, horas de trabajo o espacio no hace falta foto.';
    }
    if (i === steps.length - 1 && !turnstile) void mountTurnstile($('[data-turnstile]', form)!).then((fn) => (turnstile = fn));
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ($('[data-step]:not([hidden]) legend', form) as HTMLElement | null)?.focus?.();
  };

  const validStep = (i: number): boolean => {
    if (steps[i].key === 'items') {
      const r = editor.read();
      if (typeof r === 'string') {
        showFormError(form, r);
        return false;
      }
    }
    if (steps[i].key === 'photos') {
      const problem = photoProblem();
      if (problem) {
        showFormError(form, problem);
        picker?.focus();
        return false;
      }
    }
    for (const el of $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea', $(`[data-step="${i}"]`, form)!)) {
      if (!el.checkValidity()) {
        el.reportValidity();
        return false;
      }
    }
    return true;
  };

  // Centros de acopio de la provincia, si la donación se deja en un centro.
  const refreshPoints = async () => {
    if (isNeed) return;
    const field = $('[data-point-field]', form)!;
    const mode = (form.elements.namedItem('delivery_mode') as RadioNodeList).value;
    field.hidden = mode !== 'centro';
    if (mode !== 'centro') return;
    const prov = $<HTMLSelectElement>('select[name=province_code]', form)!.value;
    const sel = $<HTMLSelectElement>('select[name=point_id]', form)!;
    if (!prov) {
      mount(sel, html`<option value="">Elige primero la provincia</option>`);
      return;
    }
    try {
      const r = await api.get<{ items: Point[] }>(`/points?province=${prov}&type=acopio`);
      mount(sel, selectOptions(r.items.map((p) => ({ value: p.id, label: p.name })), sel.value, r.items.length ? 'Elige el centro' : 'No hay centros registrados en esta provincia'));
    } catch {
      mount(sel, html`<option value="">No se pudieron cargar los centros</option>`);
    }
  };

  const offs = [
    bindPlace(root),
    on(form, 'click', '[data-next]', () => {
      if (validStep(current)) show(current + 1);
    }),
    on(form, 'click', '[data-prev]', () => show(current - 1)),
    listen(form, 'change', (e) => {
      const n = (e.target as HTMLInputElement).name;
      if (n === 'delivery_mode' || n === 'province_code') void refreshPoints();
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      if (current !== steps.length - 1) {
        if (validStep(current)) show(current + 1);
        return;
      }
      if (!validStep(current)) return;
      const items = editor.read();
      if (typeof items === 'string') {
        show(0);
        showFormError(form, items);
        return;
      }
      const problem = photoProblem();
      if (problem && photosStep >= 0) {
        show(photosStep);
        showFormError(form, problem);
        return;
      }
      const v = readForm(form);
      const lat = optNumber(v.lat);
      const lng = optNumber(v.lng);
      const body: Record<string, unknown> = {
        title: v.title,
        description: v.description || undefined,
        province_code: v.province_code,
        canton_code: v.canton_code,
        locality: v.locality || undefined,
        address: v.address || undefined,
        lat,
        lng,
        contact_name: v.contact_name,
        contact_phone: v.contact_phone,
        share_contact: v.share_contact === 'on',
        org_id: v.org_id || null,
        items: items.map((it) => ({
          product_id: it.product_id ?? null,
          ...(it.product_id ? {} : { category: it.category, label: it.label }),
          unit: it.unit,
          qty: it.qty,
          ...(isNeed ? {} : { expires_at: it.expires_at ?? null }),
        })),
        consent: v.consent === 'on',
        turnstile_token: turnstile?.(),
        website: v.website,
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
          point_id: v.delivery_mode === 'centro' && v.point_id ? v.point_id : null,
          available_from: v.available_from ? localToIso(v.available_from) : null,
          available_until: v.available_until ? localToIso(v.available_until) : null,
        });
      }
      const btn = $<HTMLButtonElement>('[data-submit]', form);
      busy(btn);
      showFormError(form, null);
      try {
        const r = await api.post<{ id: string; manage_token: string | null }>(isNeed ? '/needs' : '/donations', body);
        if (r.manage_token) saveLink({ kind, id: r.id, token: r.manage_token, title: v.title });
        let failed: PreparedPhoto[] = [];
        const blobs = picker?.blobs() ?? [];
        if (blobs.length) {
          btn!.textContent = blobs.length === 1 ? 'Subiendo la foto…' : `Subiendo ${blobs.length} fotos…`;
          failed = await uploadPhotos(kind, r.id, blobs);
        }
        invalidate('stats:');
        offs.push(success(root, kind, r.id, r.manage_token, v.title, failed));
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo publicar. Revisa tu conexión e inténtalo de nuevo.');
      }
    }),
  ];

  return () => {
    offs.forEach((o) => o());
    editor.destroy();
    picker?.destroy();
    locOff();
  };
}

/** Pantalla final: dónde ver y cómo gestionar lo publicado (con el enlace secreto si no hay cuenta). */
function success(root: HTMLElement, kind: PubKind, id: string, token: string | null, title: string, failedPhotos: PreparedPhoto[]): () => void {
  const isNeed = kind === 'need';
  const path = isNeed ? 'necesidad' : 'donacion';
  const url = token ? manageUrl(kind, id, token) : '';
  mount(
    root,
    html`<div class="card success">
        <div class="ok-mark">${icon('check')}</div>
        <h2>${isNeed ? 'Tu necesidad está publicada' : 'Tu donación está publicada'}</h2>
        <p>${isNeed
          ? 'Las personas y organizaciones de tu zona ya pueden verla y ofrecerte ayuda. Te avisaremos aquí cuando alguien ofrezca algo.'
          : 'Quien necesite estos productos podrá pedírtelos. Te avisaremos aquí cuando alguien lo haga.'}</p>
        ${failedPhotos.length ? html`<div data-photo-retry-box></div>` : ''}
      </div>
      ${token ? manageLinkCard(url, title) : ''}
      <div class="btn-row">
        <a class="btn btn-primary" href="#/gestionar/${path}/${id}">${icon('edit')} Gestionar</a>
        <a class="btn btn-secondary" href="#/${path}/${id}">Ver cómo se ve en público</a>
      </div>`,
  );
  const offCopy = bindCopy(root);
  const box = $('[data-photo-retry-box]', root);
  const offRetry = box ? photoRetry(box, kind, id, failedPhotos, `#/gestionar/${path}/${id}`) : () => {};
  window.scrollTo(0, 0);
  return () => {
    offCopy();
    offRetry();
  };
}
