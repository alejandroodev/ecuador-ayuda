// Publicar una necesidad o una donación, sin cuenta si se quiere: asistente por pasos.
// La primera vez son cuatro pasos (qué, detalles, dónde, revisar). Después, el teléfono recuerda el lugar
// y el contacto, y publicar otra es elegir qué se da y revisar (la necesidad pide además la urgencia).
import {
  BENEFICIARY_LABELS,
  BENEFICIARY_TYPES,
  DELIVERY_MODES,
  DELIVERY_MODE_LABELS,
  MAX_PHOTOS,
  URGENCIES,
  URGENCY_LABELS,
  needsPhoto,
} from '../../../src/shared/constants';
import { getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, fmtNum, html, isoToDate, listen, localToIso, mount, on, toast, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type MyPub, type Point } from '../api';
import {
  beneficiaryLabel,
  bindCopy,
  deliveryModeLabel,
  errorBox,
  invalidate,
  loadCatalog,
  manageLinkCard,
  pageHead,
  processSteps,
  qtyText,
  skeletonRows,
  urgencyLabel,
} from '../components';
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
  rememberField,
  selectOptions,
  showFormError,
  uploadPhotos,
  type ItemDraft,
  type PreparedPhoto,
} from '../forms';
import { links, manageUrl, saveLink, type PubKind } from '../links';
import { knowsPlaceAndContact, rememberData, rememberOff, savedData } from '../remember';
import { clearDraft, debounce, draftNotice, loadDraft, readFields, saveDraft, writeFields } from '../drafts';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';


export function publicarView({ root }: ViewContext) {
  mount(
    root,
    html`${pageHead('Publicar', 'No necesitas cuenta: al publicar te damos un enlace para gestionar lo tuyo.')}
      <nav class="actions actions-2" aria-label="Qué quieres publicar">
        <a class="action primary" href="#/publicar/necesidad">${icon('hand')}<div><b>Necesito ayuda</b><span>Lo que le falta a tu familia, comunidad o albergue</span></div></a>
        <a class="action" href="#/publicar/donacion">${icon('box')}<div><b>Tengo para donar</b><span>Productos, transporte o espacio que puedes dar</span></div></a>
      </nav>
      <section class="card flush">
        <ul class="rows"><li><a class="row-link" href="#/necesidades">
          <span class="ico">${icon('heart')}</span>
          <span class="row-main"><span class="row-title">Ayudar a una necesidad que ya viste</span>
            <span class="row-sub">Búscala en Necesidades y toca «Quiero ayudar». No hace falta publicar antes.</span></span>
          ${icon('chevron', 'chev')}
        </a></li>
        <li><a class="row-link" href="#/llamar">
          <span class="ico ico-call">${icon('broom')}</span>
          <span class="row-main"><span class="row-title">Hacer un llamado</span>
            <span class="row-sub">Una minga de limpieza, manos que hacen falta o un reparto de ayuda. La gente dice «Voy».</span></span>
          ${icon('chevron', 'chev')}
        </a></li>
        <li><a class="row-link" href="#/marcar">
          <span class="ico">${icon('pin')}</span>
          <span class="row-main"><span class="row-title">Marcar una entrega que ya hiciste</span>
            <span class="row-sub">Aunque no la hayas coordinado aquí. Así otros llevan lo suyo a donde todavía falta.</span></span>
          ${icon('chevron', 'chev')}
        </a></li></ul>
      </section>
      <section class="card" aria-labelledby="h-how">
        <h2 class="sec-title" id="h-how">Cómo funciona</h2>
        ${processSteps('any')}
      </section>`,
  );
}

export const publicarNecesidadView = (ctx: ViewContext) => wizard(ctx, 'need');
export const publicarDonacionView = (ctx: ViewContext) => wizard(ctx, 'donation');

type StepKey = 'items' | 'details' | 'place' | 'review';

interface Step {
  key: StepKey;
  title: string;
  body: Html;
}

async function wizard({ root }: ViewContext, kind: PubKind) {
  const isNeed = kind === 'need';
  const path = isNeed ? 'necesidad' : 'donacion';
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

  // Lo que el teléfono recuerda de la última publicación (o, con cuenta, el nombre y teléfono del perfil).
  const saved = savedData();
  const contact = {
    contact_name: saved.contact_name || state.user?.name || '',
    contact_phone: saved.contact_phone || state.user?.phone || '',
    share_contact: saved.share_contact ?? false,
  };
  const express = knowsPlaceAndContact({ ...saved, ...contact });
  const orgId = saved.org_id && state.orgs.some((o) => o.id === saved.org_id) ? saved.org_id : null;
  // Lo que quedó a medias la última vez (se cayó la señal, se cerró la página…).
  const draftId = kind;
  const draft = loadDraft(draftId);

  const steps: Step[] = [
    {
      key: 'items',
      title: isNeed ? '¿Qué hace falta?' : '¿Qué vas a donar?',
      body: html`<div data-repeat></div>
        <div data-items-editor></div>
        ${photos
          ? html`<fieldset class="stack-tight">
              <legend class="group-title">${isNeed ? 'Fotos' : 'Foto de lo que donas'}</legend>
              <p class="hint" data-photo-intro></p>
              <div data-photos></div>
            </fieldset>`
          : ''}`,
    },
    {
      key: 'details',
      title: isNeed ? '¿Qué tan urgente es?' : '¿Cómo se entrega?',
      body: isNeed
        ? html`${choiceGroup(
            'urgency',
            '¿Qué tan urgente es?',
            [...URGENCIES].reverse().map((u) => ({ value: u, label: URGENCY_LABELS[u] })),
            'media',
            true,
            'sr',
          )}
          <p class="hint">Crítica: riesgo para la vida o la salud en horas. Alta: hace falta hoy o mañana.</p>
          ${choiceGroup(
            'beneficiary_type',
            '¿Para quién es?',
            BENEFICIARY_TYPES.map((b) => ({ value: b, label: BENEFICIARY_LABELS[b] })),
            saved.beneficiary_type ?? 'familia',
          )}
          <div class="two">
            <div class="field"><label for="p-people">Personas que reciben <span class="hint">(aprox.)</span></label>
              <input class="input num" id="p-people" name="people_count" type="number" inputmode="numeric" min="1" max="1000000" value="${saved.people_count ?? ''}" /></div>
            <div class="field"><label for="p-by">Se necesita antes de <span class="hint">(opcional)</span></label>
              <input class="input" id="p-by" name="needed_by" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
          </div>`
        : html`${choiceGroup(
            'delivery_mode',
            '¿Quién la lleva o dónde se retira?',
            DELIVERY_MODES.map((m) => ({ value: m, label: DELIVERY_MODE_LABELS[m] })),
            saved.delivery_mode ?? 'coordinar',
          )}
          <p class="hint">«A coordinar» si aún no lo sabes: lo acuerdas con quien la reciba.</p>
          <details class="more">
            <summary>Fechas en que está disponible <span class="hint">(opcional)</span></summary>
            <div class="two">
              <div class="field"><label for="p-from">Desde</label>
                <input class="input" id="p-from" name="available_from" type="date" /></div>
              <div class="field"><label for="p-until">Hasta</label>
                <input class="input" id="p-until" name="available_until" type="date" min="${isoToDate(new Date().toISOString())}" /></div>
            </div>
          </details>`,
    },
    {
      key: 'place',
      title: isNeed ? '¿Dónde se necesita?' : '¿Dónde está la donación?',
      body: html`${placeFields({ province: saved.province_code ?? null, canton: saved.canton_code ?? null, id: 'p' })}
        <div class="field"><label for="p-loc">Parroquia, barrio o comunidad <span class="hint">(opcional)</span></label>
          <input class="input" id="p-loc" name="locality" maxlength="120" value="${saved.locality ?? ''}" /></div>
        ${!isNeed ? html`<div class="field" data-point-field hidden><label for="p-point">Centro de acopio</label>
            <select class="select" id="p-point" name="point_id"><option value="">Elige primero la provincia</option></select></div>` : ''}
        <div class="field"><label for="p-addr">Dirección o referencia <span class="hint">(privada)</span></label>
          <input class="input" id="p-addr" name="address" maxlength="200" autocomplete="street-address" value="${saved.address ?? ''}" />
          <span class="hint">Solo la verá quien coordine contigo, si lo autorizas.</span></div>
        <div data-loc-field></div>`,
    },
    {
      key: 'review',
      title: 'Revisa y publica',
      body: html`${express && !draft
          ? html`<p class="notice">${icon('check')}<span>Completamos el lugar y el contacto con los de tu última publicación. Cambia lo que haga falta.</span></p>`
          : ''}
        <div class="field"><label for="p-title">Título</label>
          <input class="input" id="p-title" name="title" required minlength="3" maxlength="120" placeholder="${isNeed ? 'Ej.: Agua y colchones para 12 familias' : 'Ej.: Kits de alimentos para entregar'}" />
          <span class="hint">Así la verán todos. Corto y claro, sin nombres ni teléfonos.</span></div>
        <dl class="review-list" data-review></dl>
        <div data-contact-fields ${express ? 'hidden' : ''}>
          <fieldset class="stack-tight"><legend class="group-title">Tu contacto</legend>${contactFields(contact)}</fieldset>
        </div>
        <details class="more">
          <summary>Agregar una descripción <span class="hint">(opcional)</span></summary>
          <div class="field"><label for="p-desc">Descripción</label>
            <textarea class="textarea" id="p-desc" name="description" maxlength="1500" placeholder="${isNeed ? 'Qué pasó, para cuántas personas, cómo llegar a la zona…' : 'Estado de los productos, horarios, condiciones…'}"></textarea></div>
        </details>
        ${state.orgs.length
          ? html`<div class="field"><label for="p-org">Publicar como</label>
              <select class="select" id="p-org" name="org_id">${selectOptions(
                state.orgs.map((o) => ({ value: o.id, label: o.name })),
                orgId,
                state.user ? `A mi nombre (${state.user.name})` : 'A mi nombre',
              )}</select></div>`
          : ''}
        ${rememberField(!rememberOff())}
        ${!state.user
          ? html`<p class="notice">${icon('link')}<span>Publicas sin cuenta: al terminar te damos un enlace secreto para gestionar tu publicación. ¿Tienes cuenta? <a href="#/entrar?next=${encodeURIComponent(`/publicar/${path}`)}">Entra primero</a>.</span></p>`
          : ''}
        ${consentField()}
        ${honeypot()}
        <div data-turnstile></div>`,
    },
  ];

  // Con datos guardados se salta directo al resumen; la necesidad pasa antes por la urgencia,
  // que cambia en cada publicación.
  const order = steps
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => !express || s.key === 'items' || s.key === 'review' || (isNeed && s.key === 'details'))
    .map(({ i }) => i);
  const idx = (k: StepKey) => steps.findIndex((s) => s.key === k);
  const reviewIdx = idx('review');

  mount(
    root,
    html`${pageHead(isNeed ? 'Publicar una necesidad' : 'Publicar una donación')}
      <form class="card form wizard form-page" data-wizard novalidate>
        ${draft ? draftNotice(draft) : ''}
        <ol class="stepper" aria-label="Pasos">${order.map(
          (si, n) => html`<li data-step-dot="${si}"><span class="sr">Paso ${n + 1}: </span><span class="step-name">${steps[si].title}</span></li>`,
        )}</ol>
        ${steps.map((s, i) => {
          const n = order.indexOf(i);
          return html`<fieldset class="step" data-step="${i}" ${i ? 'hidden' : ''}>
            <legend class="step-title" tabindex="-1">${n >= 0 ? html`<span class="muted small">Paso ${n + 1} de ${order.length}</span>` : ''}${s.title}</legend>
            ${s.body}
          </fieldset>`;
        })}
        <div class="wizard-nav">
          <button class="btn btn-secondary" type="button" data-prev hidden>${icon('back')} Atrás</button>
          <button class="btn btn-primary" type="button" data-next><span data-next-label>Siguiente</span> ${icon('chevron')}</button>
          <button class="btn btn-primary" type="submit" data-submit hidden>${icon('check')} Publicar</button>
        </div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-wizard]', root)!;
  const picker = photos ? photoPicker($('[data-photos]', root)!, MAX_PHOTOS) : null;
  // Donar bienes pide al menos una foto (si el servidor guarda fotos); transporte, horas o espacio, no.
  const photoRequired = () => {
    if (isNeed || !picker) return false;
    // Por la unidad de cada fila, aunque falte elegir el producto: "unidades" o "kg" son bienes.
    const units = $$<HTMLSelectElement>('[data-items-editor] select[name=unit]', form).map((s) => ({ unit: s.value }));
    // Sin productos todavía, se asume que son bienes (lo más común).
    return !units.length || needsPhoto(units);
  };
  const refreshPhotoIntro = () => {
    const intro = $('[data-photo-intro]', form);
    if (!intro) return;
    intro.textContent = isNeed
      ? 'Opcional. Una foto ayuda a que te crean y a entender la situación.'
      : photoRequired()
        ? 'Obligatoria: al menos una foto de lo que vas a donar. Ayuda a que confíen y a ver en qué estado está.'
        : 'Opcional para transporte, horas de trabajo o espacio.';
  };
  const editor = itemsEditor($('[data-items-editor]', root)!, catalog, kind, draft?.items?.length ? draft.items : [{}], refreshPhotoIntro);
  refreshPhotoIntro();

  // Repetir: los productos de una publicación anterior de este teléfono o cuenta, con sus cantidades.
  let previous: MyPub[] = [];
  const loadRepeat = async () => {
    if (!state.user && !links().some((l) => l.kind === kind)) return;
    try {
      const my = await api.get<{ needs: MyPub[]; donations: MyPub[] }>('/my');
      // Los aportes hechos con "Quiero ayudar" son para una necesidad concreta: no se repiten aquí.
      previous = (isNeed ? my.needs : my.donations)
        .filter((p) => p.items.length && !p.title.startsWith('Aporte para:'))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 3);
    } catch {
      return; // sin señal: se publica igual, sin esta ayuda
    }
    const box = $('[data-repeat]', form);
    if (!box || !previous.length) return;
    mount(
      box,
      html`<div class="repeat">
        <p class="label">¿Lo mismo que la vez pasada?</p>
        <ul class="repeat-list">${previous.map(
          (p) => html`<li><button class="repeat-btn" type="button" data-repeat-id="${p.id}">
            ${icon('refresh')}<span class="repeat-main"><b>${p.title}</b>
              <span>${p.items.slice(0, 3).map((it) => `${it.label} · ${qtyText((isNeed ? it.qty_requested : it.qty_available) ?? 0, it.unit)}`).join(', ')}${p.items.length > 3 ? ` y ${p.items.length - 3} más` : ''}</span></span>
          </button></li>`,
        )}</ul>
      </div>`,
    );
  };
  void loadRepeat();
  const locOff = locationField($('[data-loc-field]', root)!, {
    label: 'Ubicación en el mapa',
    hint: 'Opcional. En público solo se muestra la zona aproximada (~1 km).',
    initial: saved.lat != null && saved.lng != null ? { lat: saved.lat, lng: saved.lng } : null,
    center: () => {
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)!.value);
      if (p) return { lat: p.lat, lng: p.lng, zoom: 11 };
      return loc ? { lat: loc.lat, lng: loc.lng, zoom: 13 } : null;
    },
  });
  let turnstile: (() => string | undefined) | null = null;
  let current = 0;
  /** Paso al que se vuelve después de "Cambiar" algo desde el resumen. */
  let back: number | null = null;
  let draftStarted = false;
  const saveNow = debounce(() => {
    const items = editor.snapshot();
    const fields = readFields(form);
    // Nada escrito todavía: no vale la pena guardar un borrador vacío.
    if (!items.some((it) => it.product_id || it.label || it.qty) && !fields.title && !fields.description) return;
    saveDraft(draftId, { key: sendKey(form), step: current, items, fields, autoTitle, photos: picker?.blobs().length ?? 0 });
  });

  const photoProblem = (): string | null => {
    if (!picker) return null;
    if (picker.preparing()) return 'Espera un momento: estamos preparando la foto.';
    if (photoRequired() && !picker.blobs().length) return 'Agrega al menos una foto de lo que vas a donar.';
    return null;
  };

  const itemName = (it: ItemDraft) => (it.product_id ? catalog.products.find((p) => p.id === it.product_id)?.name : it.label) ?? '';
  const pointName = () => {
    const sel = $<HTMLSelectElement>('select[name=point_id]', form);
    return sel?.value ? sel.selectedOptions[0]?.textContent ?? '' : '';
  };

  /** Título sugerido a partir de los productos: "Agua potable y kit alimenticio". Sigue a los productos
   * mientras la persona no lo haya cambiado a mano. */
  let autoTitle = '';
  const suggestTitle = () => {
    const title = $<HTMLInputElement>('input[name=title]', form)!;
    if (title.value && title.value !== autoTitle) return;
    const items = editor.read();
    if (!Array.isArray(items)) return;
    const names = items
      .slice(0, 2)
      .map(itemName)
      .filter(Boolean)
      .map((n, i) => (i === 0 ? n : n.charAt(0).toLowerCase() + n.slice(1)));
    if (names.length) title.value = autoTitle = names.join(items.length > 2 ? ', ' : ' y ') + (items.length > 2 ? ' y más' : '');
  };

  const reviewRow = (label: string, value: Html | string, goto: StepKey | 'contact', what: string) =>
    html`<div class="review-row"><dt>${label}</dt><dd>${value}</dd>
      <button class="btn btn-ghost btn-sm" type="button" data-goto="${goto}" aria-label="Cambiar ${what}">Cambiar</button></div>`;

  const drawReview = () => {
    const v = readForm(form);
    const items = editor.read();
    const nPhotos = picker?.blobs().length ?? 0;
    const productos = Array.isArray(items)
      ? html`${items.map((it) => html`<span class="review-line">${itemName(it)} · ${qtyText(it.qty, it.unit)}</span>`)}${
          nPhotos ? html`<span class="review-line muted">${nPhotos === 1 ? '1 foto' : `${fmtNum(nPhotos)} fotos`}</span>` : ''
        }`
      : '—';
    const detalle = isNeed
      ? [`Urgencia ${urgencyLabel(v.urgency).toLowerCase()}`, beneficiaryLabel(v.beneficiary_type), v.people_count ? `${fmtNum(Number(v.people_count))} personas` : '']
          .filter(Boolean)
          .join(' · ')
      : [deliveryModeLabel(v.delivery_mode), v.delivery_mode === 'centro' ? pointName() : ''].filter(Boolean).join(': ');
    const lugar = v.province_code && v.canton_code ? placeLabel(v.province_code, v.canton_code, v.locality) : 'Falta elegir provincia y cantón';
    const contacto = [v.contact_name, v.contact_phone].filter(Boolean).join(' · ');
    const contactHidden = $('[data-contact-fields]', form)!.hidden;
    mount(
      $('[data-review]', form)!,
      html`${reviewRow('Productos', productos, 'items', 'los productos')}
        ${reviewRow(isNeed ? 'Urgencia' : 'Entrega', detalle, 'details', isNeed ? 'la urgencia' : 'la forma de entrega')}
        ${reviewRow('Lugar', lugar, 'place', 'el lugar')}
        ${contactHidden ? reviewRow('Contacto', html`${contacto} <span class="muted">${v.share_contact === 'on' ? '(privado; lo verá quien coordine contigo)' : '(privado)'}</span>`, 'contact', 'el contacto') : ''}`,
    );
  };

  const show = (i: number) => {
    current = i;
    if (i === reviewIdx) back = null;
    $$('[data-step]', form).forEach((el) => (el.hidden = Number(el.dataset.step) !== i));
    const pos = order.indexOf(i) >= 0 ? order.indexOf(i) : order.indexOf(back ?? reviewIdx);
    $$('[data-step-dot]', form).forEach((el, n) => {
      el.classList.toggle('done', n < pos);
      if (n === pos && order.includes(i)) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    const isReview = i === reviewIdx;
    const prevBtn = $('[data-prev]', form)!;
    prevBtn.hidden = back !== null || order.indexOf(i) <= 0;
    $('[data-next]', form)!.hidden = isReview;
    $('[data-next-label]', form)!.textContent = back !== null ? 'Volver al resumen' : 'Siguiente';
    $('[data-submit]', form)!.hidden = !isReview;
    showFormError(form, null);
    if (isReview) {
      suggestTitle();
      drawReview();
      if (!turnstile) void mountTurnstile($('[data-turnstile]', form)!).then((fn) => (turnstile = fn));
    }
    if (steps[i].key === 'place') void refreshPoints();
    if (draftStarted) saveNow();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    ($('[data-step]:not([hidden]) legend', form) as HTMLElement | null)?.focus?.({ preventScroll: true });
  };

  const validStep = (i: number): boolean => {
    if (steps[i].key === 'items') {
      const r = editor.read();
      if (typeof r === 'string') {
        showFormError(form, r);
        editor.focusProblem();
        return false;
      }
      const problem = photoProblem();
      if (problem) {
        showFormError(form, problem);
        picker?.focus();
        return false;
      }
    }
    for (const el of $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea', $(`[data-step="${i}"]`, form)!)) {
      if (!el.checkValidity()) {
        // Un campo dentro de una parte plegada (contacto guardado, fechas) se muestra antes de avisar.
        const box = el.closest<HTMLElement>('[data-contact-fields]');
        if (box?.hidden) box.hidden = false;
        const more = el.closest('details');
        if (more) more.open = true;
        el.reportValidity();
        return false;
      }
    }
    return true;
  };

  const nextOf = (i: number) => (back !== null ? back : (order[order.indexOf(i) + 1] ?? reviewIdx));
  const prevOf = (i: number) => order[Math.max(0, order.indexOf(i) - 1)];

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
    const want = sel.value || saved.point_id || null;
    try {
      const r = await api.get<{ items: Point[] }>(`/points?province=${prov}&type=acopio`);
      mount(sel, selectOptions(r.items.map((p) => ({ value: p.id, label: p.name })), want, r.items.length ? 'Elige el centro' : 'No hay centros registrados en esta provincia'));
    } catch {
      mount(sel, html`<option value="">No se pudieron cargar los centros</option>`);
    }
  };
  if (!isNeed && saved.delivery_mode === 'centro') void refreshPoints();

  const offs = [
    bindPlace(root),
    on(form, 'click', '[data-repeat-id]', (_e, btn) => {
      const p = previous.find((x) => x.id === btn.dataset.repeatId);
      if (!p) return;
      editor.addItems(
        p.items.map((it) => ({
          product_id: it.product_id,
          label: it.label,
          category: it.category,
          unit: it.unit,
          qty: (isNeed ? it.qty_requested : it.qty_available) ?? undefined,
        })),
      );
      const title = $<HTMLInputElement>('input[name=title]', form)!;
      if (!title.value || title.value === autoTitle) title.value = autoTitle = '';
      refreshPhotoIntro();
      draftStarted = true;
      saveNow();
      toast(`Agregamos los productos de «${p.title}». Revisa las cantidades${isNeed ? '' : ' y agrega la foto'}.`);
      $('[data-items-editor]', form)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
    on(form, 'click', '[data-next]', () => {
      if (validStep(current)) show(nextOf(current));
    }),
    on(form, 'click', '[data-prev]', () => show(prevOf(current))),
    on(form, 'click', '[data-goto]', (_e, btn) => {
      const target = btn.dataset.goto as StepKey | 'contact';
      if (target === 'contact') {
        $('[data-contact-fields]', form)!.hidden = false;
        drawReview();
        $<HTMLInputElement>('input[name=contact_name]', form)?.focus();
        return;
      }
      back = reviewIdx;
      show(idx(target));
    }),
    listen(form, 'change', (e) => {
      const n = (e.target as HTMLInputElement).name;
      if (n === 'delivery_mode' || n === 'province_code') void refreshPoints();
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      if (current !== reviewIdx) {
        if (validStep(current)) show(nextOf(current));
        return;
      }
      // Con el modo rápido hay pasos que no se vieron: se revisan todos antes de publicar.
      for (let i = 0; i < steps.length; i++) {
        if (i === reviewIdx) continue;
        if (!validStep(i)) {
          back = reviewIdx;
          show(i);
          requestAnimationFrame(() => validStep(i));
          return;
        }
      }
      if (!validStep(reviewIdx)) return;
      const items = editor.read();
      if (typeof items === 'string') return;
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
        const r = await api.post<{ id: string; manage_token: string | null }>(isNeed ? '/needs' : '/donations', body, { key: sendKey(form) });
        if (r.manage_token) saveLink({ kind, id: r.id, token: r.manage_token, title: v.title });
        rememberData(
          {
            province_code: v.province_code,
            canton_code: v.canton_code,
            locality: v.locality,
            address: v.address,
            lat,
            lng,
            contact_name: v.contact_name,
            contact_phone: v.contact_phone,
            share_contact: v.share_contact === 'on',
            org_id: v.org_id || null,
            ...(isNeed
              ? { beneficiary_type: v.beneficiary_type, people_count: optInt(v.people_count) }
              : { delivery_mode: v.delivery_mode, point_id: v.delivery_mode === 'centro' ? v.point_id || null : null }),
          },
          v.remember === 'on',
        );
        let failed: PreparedPhoto[] = [];
        const blobs = picker?.blobs() ?? [];
        if (blobs.length) {
          btn!.textContent = blobs.length === 1 ? 'Subiendo la foto…' : `Subiendo ${blobs.length} fotos…`;
          failed = await uploadPhotos(kind, r.id, blobs);
        }
        invalidate('stats:');
        draftStarted = false;
        saveNow.cancel();
        clearDraft(draftId);
        offs.push(success(root, kind, r.id, r.manage_token, v.title, failed));
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo publicar. Revisa tu conexión e inténtalo de nuevo.');
      }
    }),
  ];

  // Borrador: se guarda después de cada cambio (no al abrir: abrir el formulario no deja borrador).
  offs.push(
    listen(form, 'input', () => {
      draftStarted = true;
      saveNow();
    }),
    listen(form, 'change', (e) => {
      if (!e.isTrusted) return; // los cambios que hace la propia página al recuperar no cuentan
      draftStarted = true;
      saveNow();
    }),
    on(form, 'click', '[data-draft-clear]', () => {
      draftStarted = false;
      saveNow.cancel();
      clearDraft(draftId);
      navigate(`/publicar/${path}`);
    }),
  );
  if (draft) {
    writeFields(form, draft.fields);
    if (draft.key) form.dataset.sendKey = draft.key;
    autoTitle = draft.autoTitle ?? '';
    if (!isNeed && draft.fields.point_id) saved.point_id = draft.fields.point_id;
    refreshPhotoIntro();
    draftStarted = true;
  }
  const start = draft?.step ?? 0;
  show(order.includes(start) || start === reviewIdx ? start : reviewIdx);
  window.scrollTo(0, 0);

  return () => {
    // Al salir sin publicar, lo escrito queda guardado para la próxima vez.
    if (draftStarted) saveNow.flush();
    offs.forEach((o) => o());
    editor.destroy();
    picker?.destroy();
    locOff();
  };
}

/** Pantalla final: qué pasa ahora, publicar otra y cómo gestionar lo publicado (con el enlace secreto si no hay cuenta). */
function success(root: HTMLElement, kind: PubKind, id: string, token: string | null, title: string, failedPhotos: PreparedPhoto[]): () => void {
  const isNeed = kind === 'need';
  const path = isNeed ? 'necesidad' : 'donacion';
  const url = token ? manageUrl(kind, id, token) : '';
  const again = html`<button class="btn ${isNeed ? 'btn-secondary' : 'btn-primary'}" type="button" data-again>${icon('plus')} ${isNeed ? 'Publicar otra necesidad' : 'Publicar otra donación'}</button>`;
  const view = html`<a class="btn ${isNeed ? 'btn-primary' : 'btn-secondary'}" href="#/gestionar/${path}/${id}">${isNeed ? 'Ver mi necesidad' : 'Ver mi donación'}</a>`;
  mount(
    root,
    html`<div class="card success">
        <div class="ok-mark">${icon('check')}</div>
        <h2>${isNeed ? 'Tu necesidad está publicada' : 'Tu donación está publicada'}</h2>
        <p>${isNeed
          ? 'Ya la ven las personas y organizaciones de tu zona. Te avisamos en la campana de arriba cuando alguien ofrezca ayuda.'
          : 'Quien la necesite podrá pedírtela. Te avisamos en la campana de arriba cuando alguien la pida.'}</p>
        ${failedPhotos.length ? html`<div data-photo-retry-box></div>` : ''}
        <div class="btn-row success-actions">${isNeed ? html`${view}${again}` : html`${again}${view}`}</div>
        <p class="small muted">Todo lo que publicas desde este teléfono está en <a href="#/mi">Mi espacio</a>.</p>
      </div>
      ${token ? manageLinkCard(url, title) : ''}
      <section class="card" aria-labelledby="h-next-steps">
        <h2 class="sec-title" id="h-next-steps">Qué pasa ahora</h2>
        ${processSteps(kind, 1)}
      </section>`,
  );
  const offCopy = bindCopy(root);
  const offAgain = on(root, 'click', '[data-again]', () => navigate(`/publicar/${path}`));
  const box = $('[data-photo-retry-box]', root);
  const offRetry = box ? photoRetry(box, kind, id, failedPhotos, `#/gestionar/${path}/${id}`) : () => {};
  window.scrollTo(0, 0);
  ($('.success h2', root) as HTMLElement | null)?.setAttribute('tabindex', '-1');
  ($('.success h2', root) as HTMLElement | null)?.focus({ preventScroll: true });
  return () => {
    offCopy();
    offAgain();
    offRetry();
  };
}
