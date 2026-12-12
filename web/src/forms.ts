// Ayudas para formularios: lectura de campos, errores, provincia y cantón, productos, fotos,
// ubicación en el mapa y Turnstile (opcional).
import { CATEGORIES, CATEGORY_LABELS, MAX_ITEMS, UNITS, UNIT_LABELS } from '../../src/shared/constants';
import { PROVINCES, getProvince } from '../../src/shared/territory';
import { html, mount, on, $, $$, toast, busy, isoToDate, localToIso, type Html } from './dom';
import { icon } from './icons';
import { getGpsPosition } from './location';
import { api, type Catalog } from './api';
import { state, whenConfigLoaded } from './state';

export function readForm(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((v, k) => {
    if (typeof v === 'string') out[k] = v.trim();
  });
  return out;
}

export function showFormError(form: HTMLElement, message: string | null) {
  let box = $('.form-error', form);
  if (!message) {
    box?.remove();
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.className = 'form-error';
    box.setAttribute('role', 'alert');
    form.prepend(box);
  }
  box.textContent = message;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export const optNumber = (v: string | undefined): number | null => {
  if (v === undefined || v === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export const optInt = (v: string | undefined): number | null => {
  const n = optNumber(v);
  return n === null ? null : Math.round(n);
};

/** Campo trampa: invisible para personas; si se rellena, el servidor ignora el envío. */
export const honeypot = (): Html =>
  html`<div class="trap" aria-hidden="true"><label>No llenar <input name="website" tabindex="-1" autocomplete="off" /></label></div>`;

export function choiceGroup(
  name: string,
  legend: string,
  options: { value: string; label: string; icon?: Html }[],
  selected?: string,
  required = true,
): Html {
  return html`<fieldset>
    <legend>${legend}</legend>
    <div class="choices">${options.map(
      (o) => html`<label class="choice"><input type="radio" name="${name}" value="${o.value}" ${selected === o.value ? 'checked' : ''} ${
        required ? 'required' : ''
      } /><span>${o.icon ?? ''}${o.label}</span></label>`,
    )}</div>
  </fieldset>`;
}

export function selectOptions(options: { value: string; label: string }[], selected?: string | null, empty?: string): Html {
  return html`${empty !== undefined ? html`<option value="">${empty}</option>` : ''}${options.map(
    (o) => html`<option value="${o.value}" ${o.value === selected ? 'selected' : ''}>${o.label}</option>`,
  )}`;
}

// ---------- Provincia y cantón ----------
export const provinceOptions = (selected?: string | null, empty = 'Elige la provincia') =>
  selectOptions(
    PROVINCES.map((p) => ({ value: p.code, label: p.name })),
    selected,
    empty,
  );

export function cantonOptions(province: string | null | undefined, selected?: string | null, empty = 'Elige el cantón') {
  const p = getProvince(province);
  return selectOptions(
    (p?.cantons ?? []).map((c) => ({ value: c.code, label: c.name })),
    selected,
    p ? empty : 'Primero elige la provincia',
  );
}

/** Dos selectores enlazados. Usa bindPlace() en un contenedor para que el cantón siga a la provincia. */
export function placeFields(opts: { province?: string | null; canton?: string | null; required?: boolean; id?: string } = {}): Html {
  const id = opts.id ?? 'pl';
  const req = opts.required === false ? '' : 'required';
  return html`<div class="two" data-place>
    <div class="field"><label for="${id}-prov">Provincia</label>
      <select class="select" id="${id}-prov" name="province_code" ${req}>${provinceOptions(opts.province)}</select></div>
    <div class="field"><label for="${id}-cant">Cantón</label>
      <select class="select" id="${id}-cant" name="canton_code" ${req}>${cantonOptions(opts.province, opts.canton)}</select></div>
  </div>`;
}

export function bindPlace(root: HTMLElement) {
  return on(root, 'change', '[data-place] select[name=province_code]', (_e, sel) => {
    const wrap = sel.closest('[data-place]')!;
    const cant = $<HTMLSelectElement>('select[name=canton_code]', wrap)!;
    mount(cant, cantonOptions((sel as HTMLSelectElement).value));
  });
}

// ---------- Contacto y consentimiento ----------
export function contactFields(d: { contact_name?: string; contact_phone?: string; share_contact?: boolean } = {}): Html {
  return html`<div class="two">
      <div class="field"><label for="c-name">Nombre de contacto</label>
        <input class="input" id="c-name" name="contact_name" required minlength="2" maxlength="80" autocomplete="name" value="${d.contact_name ?? state.user?.name ?? ''}" /></div>
      <div class="field"><label for="c-phone">Teléfono o WhatsApp</label>
        <input class="input" id="c-phone" name="contact_phone" required inputmode="tel" autocomplete="tel" maxlength="24" placeholder="09…" value="${d.contact_phone ?? state.user?.phone ?? ''}" /></div>
    </div>
    <label class="check"><input type="checkbox" name="share_contact" ${d.share_contact ? 'checked' : ''} />
      <span>Compartir mi teléfono y dirección con quien acepte coordinar conmigo</span></label>
    <p class="privacy">${icon('lock')}<span>Tu nombre, teléfono y dirección nunca son públicos. Solo los ve el equipo de verificación y, si marcas la casilla, la otra parte cuando hay un compromiso aceptado.</span></p>`;
}

export const consentField = (): Html =>
  html`<label class="check"><input type="checkbox" name="consent" required />
    <span>Acepto el <a href="#/privacidad" target="_blank" rel="noopener">aviso de privacidad</a> y confirmo que la información es real.</span></label>`;

// ---------- Productos (ítems) ----------
export interface ItemDraft {
  product_id?: string | null;
  category?: string;
  label?: string;
  unit: string;
  qty: number;
  expires_at?: string | null;
}

const OTHER = '__otro';

function productSelect(cat: Catalog, selected: string | null | undefined): Html {
  return html`<option value="">Elige un producto</option>
    ${CATEGORIES.map((c) => {
      const prods = cat.products.filter((p) => p.category === c);
      if (!prods.length) return '';
      return html`<optgroup label="${CATEGORY_LABELS[c]}">${prods.map(
        (p) => html`<option value="${p.id}" data-unit="${p.default_unit}" ${p.id === selected ? 'selected' : ''}>${p.name}</option>`,
      )}</optgroup>`;
    })}
    <option value="${OTHER}" ${selected === OTHER ? 'selected' : ''}>Otro producto (escríbelo)…</option>`;
}

const unitOptions = (selected?: string) =>
  selectOptions(
    UNITS.map((u) => ({ value: u, label: UNIT_LABELS[u] })),
    selected ?? 'unidades',
  );

function itemRow(cat: Catalog, kind: 'need' | 'donation', n: number, it?: Partial<ItemDraft>): Html {
  const other = it && !it.product_id && it.label;
  const sel = other ? OTHER : (it?.product_id ?? '');
  return html`<li class="item-edit" data-item>
    <div class="item-edit-head"><b>Producto ${n}</b>
      <button class="btn btn-ghost btn-sm" type="button" data-item-remove aria-label="Quitar el producto ${n}">${icon('trash')} Quitar</button></div>
    <div class="field"><label>Producto<select class="select" name="product" required>${productSelect(cat, sel)}</select></label></div>
    <div class="two" data-other ${other ? '' : 'hidden'}>
      <div class="field"><label>¿Qué producto?<input class="input" name="label" maxlength="80" value="${other ? (it?.label ?? '') : ''}" placeholder="Ej.: leche en polvo" /></label></div>
      <div class="field"><label>Categoría<select class="select" name="category">${selectOptions(
        CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
        it?.category ?? 'otros',
      )}</select></label></div>
    </div>
    <div class="two">
      <div class="field"><label>Cantidad<input class="input num" name="qty" type="number" inputmode="numeric" min="1" max="1000000" step="1" required value="${it?.qty ?? ''}" /></label></div>
      <div class="field"><label>Unidad<select class="select" name="unit">${unitOptions(it?.unit)}</select></label></div>
    </div>
    ${kind === 'donation'
      ? html`<div class="field"><label>Fecha de caducidad <span class="hint">(si aplica: alimentos, medicinas)</span>
          <input class="input" name="expires_at" type="date" value="${isoToDate(it?.expires_at)}" /></label></div>`
      : ''}
  </li>`;
}

/**
 * Editor de productos: catálogo por categoría, o "otro" escrito a mano; cantidad y unidad.
 * read() devuelve los productos o un mensaje de error.
 */
export function itemsEditor(container: HTMLElement, cat: Catalog, kind: 'need' | 'donation', initial: Partial<ItemDraft>[] = [{}]) {
  mount(
    container,
    html`<ol class="items-edit" data-items>${initial.map((it, i) => itemRow(cat, kind, i + 1, it))}</ol>
      <button class="btn btn-secondary btn-sm" type="button" data-item-add>${icon('plus')} Agregar otro producto</button>`,
  );
  const list = $('[data-items]', container)!;
  const renumber = () =>
    $$('[data-item]', list).forEach((li, i) => {
      $('.item-edit-head b', li)!.textContent = `Producto ${i + 1}`;
      $('[data-item-remove]', li)!.setAttribute('aria-label', `Quitar el producto ${i + 1}`);
      ($('[data-item-remove]', li) as HTMLButtonElement).hidden = $$('[data-item]', list).length === 1;
    });
  renumber();
  const offs = [
    on(container, 'click', '[data-item-add]', () => {
      if ($$('[data-item]', list).length >= MAX_ITEMS) {
        toast(`Máximo ${MAX_ITEMS} productos por publicación.`, 'error');
        return;
      }
      list.insertAdjacentHTML('beforeend', itemRow(cat, kind, $$('[data-item]', list).length + 1).__html);
      renumber();
      $<HTMLSelectElement>('[data-item]:last-child select[name=product]', list)?.focus();
    }),
    on(container, 'click', '[data-item-remove]', (_e, btn) => {
      btn.closest('[data-item]')?.remove();
      renumber();
    }),
    on(container, 'change', 'select[name=product]', (_e, sel) => {
      const s = sel as HTMLSelectElement;
      const li = s.closest('[data-item]')!;
      const isOther = s.value === OTHER;
      ($('[data-other]', li) as HTMLElement).hidden = !isOther;
      ($<HTMLInputElement>('input[name=label]', li)!).required = isOther;
      const unit = s.selectedOptions[0]?.dataset.unit;
      if (unit) $<HTMLSelectElement>('select[name=unit]', li)!.value = unit;
    }),
  ];

  function read(): ItemDraft[] | string {
    const rows = $$('[data-item]', list);
    const out: ItemDraft[] = [];
    for (const [i, li] of rows.entries()) {
      const product = $<HTMLSelectElement>('select[name=product]', li)!.value;
      const qty = Number($<HTMLInputElement>('input[name=qty]', li)!.value);
      const unit = $<HTMLSelectElement>('select[name=unit]', li)!.value;
      if (!product) return `Elige el producto ${i + 1}.`;
      if (!Number.isInteger(qty) || qty < 1) return `Escribe la cantidad del producto ${i + 1} (número entero, mínimo 1).`;
      const expires = $<HTMLInputElement>('input[name=expires_at]', li)?.value ?? '';
      const base = { unit, qty, expires_at: expires ? localToIso(expires) : null };
      if (product === OTHER) {
        const label = $<HTMLInputElement>('input[name=label]', li)!.value.trim();
        if (label.length < 2) return `Escribe qué es el producto ${i + 1}.`;
        out.push({ ...base, product_id: null, label, category: $<HTMLSelectElement>('select[name=category]', li)!.value });
      } else {
        out.push({ ...base, product_id: product });
      }
    }
    if (!out.length) return 'Agrega al menos un producto.';
    return out;
  }

  return { read, destroy: () => offs.forEach((o) => o()) };
}

// ---------- Fotos ----------
async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* algunos navegadores no aceptan opciones */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Recomprime en el teléfono: JPEG de hasta 1600 px y ~1,4 MB. Así se borran los datos GPS/EXIF. */
export async function compressImage(file: Blob, maxSide = 1600, maxBytes = 1_400_000): Promise<Blob> {
  const img = await loadBitmap(file);
  const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h0 = 'naturalHeight' in img ? img.naturalHeight : img.height;
  let scale = Math.min(1, maxSide / Math.max(w0, h0));
  for (let attempt = 0; attempt < 5; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.82, 0.7, 0.6]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= maxBytes) return blob;
    }
    scale *= 0.75;
  }
  throw new Error('No pudimos reducir la foto. Prueba con otra.');
}

/** Selector de fotos con vista previa. Las fotos se recomprimen al elegirlas. */
export function photoPicker(container: HTMLElement, max: number, label = 'Agregar fotos') {
  const blobs: { blob: Blob; url: string }[] = [];
  const draw = () => {
    mount(
      container,
      html`<div class="photo-pick">
        ${blobs.map(
          (b, i) => html`<figure><img src="${b.url}" alt="Foto ${i + 1} elegida" />
            <button class="photo-x" type="button" data-photo-remove="${i}" aria-label="Quitar la foto ${i + 1}">${icon('x')}</button></figure>`,
        )}
        ${blobs.length < max
          ? html`<label class="photo-add">${icon('camera')}<span>${label}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple data-photo-input class="sr" /></label>`
          : ''}
      </div>
      <p class="hint">Hasta ${max} fotos. Evita mostrar caras, documentos o placas. Las reducimos en tu teléfono antes de enviarlas.</p>`,
    );
  };
  draw();
  const offs = [
    on(container, 'change', '[data-photo-input]', async (_e, input) => {
      const files = Array.from((input as HTMLInputElement).files ?? []).slice(0, max - blobs.length);
      for (const f of files) {
        try {
          const blob = await compressImage(f);
          blobs.push({ blob, url: URL.createObjectURL(blob) });
        } catch (err) {
          toast((err as Error).message, 'error');
        }
      }
      draw();
    }),
    on(container, 'click', '[data-photo-remove]', (_e, btn) => {
      const i = Number(btn.dataset.photoRemove);
      URL.revokeObjectURL(blobs[i].url);
      blobs.splice(i, 1);
      draw();
    }),
  ];
  return {
    blobs: () => blobs.map((b) => b.blob),
    clear: () => {
      blobs.splice(0).forEach((b) => URL.revokeObjectURL(b.url));
      draw();
    },
    destroy: () => {
      offs.forEach((o) => o());
      blobs.forEach((b) => URL.revokeObjectURL(b.url));
    },
  };
}

/** Sube fotos una por una; devuelve cuántas se subieron. */
export async function uploadPhotos(entity: 'need' | 'donation' | 'delivery', id: string, blobs: Blob[]): Promise<number> {
  let ok = 0;
  for (const b of blobs) {
    try {
      await api.upload(`/files?entity_type=${entity}&entity_id=${encodeURIComponent(id)}`, b);
      ok++;
    } catch (err) {
      toast((err as Error).message, 'error', 6000);
    }
  }
  return ok;
}

// ---------- Ubicación en el mapa ----------
/**
 * Campo de ubicación: "Usar mi ubicación" o marcar en el mapa (Leaflet se carga al pedirlo).
 * Guarda lat/lng en inputs ocultos con esos nombres.
 */
export function locationField(
  container: HTMLElement,
  opts: { label: string; hint: string; initial?: { lat: number; lng: number } | null; center?: () => { lat: number; lng: number; zoom: number } | null; required?: boolean },
) {
  mount(
    container,
    html`<div class="field">
      <span class="label">${opts.label}</span>
      <span class="hint">${opts.hint}</span>
      <input type="hidden" name="lat" value="${opts.initial?.lat ?? ''}" />
      <input type="hidden" name="lng" value="${opts.initial?.lng ?? ''}" />
      <div class="btn-row">
        <button class="btn btn-secondary btn-sm" type="button" data-loc-gps>${icon('locate')} Usar mi ubicación</button>
        <button class="btn btn-secondary btn-sm" type="button" data-loc-map>${icon('map')} Marcar en el mapa</button>
        <button class="btn btn-ghost btn-sm" type="button" data-loc-clear ${opts.initial ? '' : 'hidden'}>Quitar</button>
      </div>
      <span class="hint num" data-loc-status>${opts.initial ? 'Ubicación marcada.' : opts.required ? 'Marca el lugar en el mapa.' : 'Sin ubicación exacta (opcional).'}</span>
      <div class="picker-map" data-loc-mapbox hidden></div>
    </div>`,
  );
  const latIn = $<HTMLInputElement>('input[name=lat]', container)!;
  const lngIn = $<HTMLInputElement>('input[name=lng]', container)!;
  const status = $('[data-loc-status]', container)!;
  const clearBtn = $<HTMLButtonElement>('[data-loc-clear]', container)!;
  let picker: { set: (lat: number, lng: number, pan?: boolean) => void; destroy: () => void } | null = null;

  const update = (p: { lat: number; lng: number }) => {
    latIn.value = p.lat.toFixed(6);
    lngIn.value = p.lng.toFixed(6);
    status.textContent = 'Ubicación marcada. Puedes mover el marcador si no es exacta.';
    clearBtn.hidden = false;
  };

  const openMap = async () => {
    const box = $('[data-loc-mapbox]', container)!;
    box.hidden = false;
    if (!picker) {
      const { locationPicker } = await import('./map');
      const init = latIn.value ? { lat: Number(latIn.value), lng: Number(lngIn.value) } : null;
      picker = locationPicker(box, init, update, opts.center?.() ?? null);
    }
  };

  const offs = [
    on(container, 'click', '[data-loc-gps]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        const p = await getGpsPosition();
        update(p);
        if (picker) picker.set(p.lat, p.lng, true);
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
      } finally {
        busy(btn as HTMLButtonElement, false);
      }
    }),
    on(container, 'click', '[data-loc-map]', () => void openMap()),
    on(container, 'click', '[data-loc-clear]', () => {
      latIn.value = '';
      lngIn.value = '';
      status.textContent = 'Sin ubicación exacta (opcional).';
      clearBtn.hidden = true;
      picker?.destroy();
      picker = null;
      $('[data-loc-mapbox]', container)!.hidden = true;
    }),
  ];
  return () => {
    offs.forEach((off) => off());
    picker?.destroy();
  };
}

// ---------- Cloudflare Turnstile (solo si está configurado) ----------
declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; getResponse: (id: string) => string | undefined };
  }
}

let turnstileLoading: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  turnstileLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('No se pudo cargar la verificación anti-spam.'));
    document.head.appendChild(s);
  });
  return turnstileLoading;
}

/** Monta Turnstile en el contenedor si hay clave; devuelve una función que entrega el token. */
export async function mountTurnstile(container: HTMLElement): Promise<() => string | undefined> {
  await whenConfigLoaded();
  const key = state.config.turnstileSiteKey;
  if (!key) return () => undefined;
  try {
    await loadTurnstile();
    const id = window.turnstile!.render(container, { sitekey: key, language: 'es' });
    return () => window.turnstile!.getResponse(id);
  } catch (err) {
    container.textContent = (err as Error).message;
    return () => undefined;
  }
}
