// Ayudas para formularios: lectura de campos, errores, provincia y cantón, productos, fotos,
// ubicación en el mapa y Turnstile (opcional).
import { CATEGORIES, CATEGORY_LABELS, MAX_ITEMS, UNITS, UNIT_LABELS } from '../../src/shared/constants';
import { PROVINCES, getProvince } from '../../src/shared/territory';
import { html, mount, on, $, $$, toast, busy, isoToDate, localToIso, type Html } from './dom';
import { icon, CATEGORY_ICON } from './icons';
import { getGpsPosition } from './location';
import { api, newSendKey, type Catalog } from './api';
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
  legendClass = '',
): Html {
  return html`<fieldset>
    <legend class="${legendClass}">${legend}</legend>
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

/** Casilla para guardar lugar y contacto en el teléfono (marcada salvo que la persona la haya desmarcado antes). */
export const rememberField = (checked: boolean): Html =>
  html`<label class="check"><input type="checkbox" name="remember" ${checked ? 'checked' : ''} />
    <span>Recordar mi lugar y contacto en este teléfono para publicar más rápido la próxima vez</span></label>`;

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

/** Categorías en las que tiene sentido pedir la fecha de caducidad. */
const PERISHABLE = ['alimentacion', 'salud'];
/** Lo que más se pide y se dona en una emergencia: se elige con un toque. El resto, buscando. */
const POPULAR = ['agua-potable', 'kit-alimenticio', 'arroz', 'enlatados', 'leche', 'panales-bebe', 'kit-higiene', 'ropa-adulto', 'mantas', 'colchones'];

const unitOptions = (selected?: string) =>
  selectOptions(
    UNITS.map((u) => ({ value: u, label: UNIT_LABELS[u] })),
    selected ?? 'unidades',
  );

/** Ícono del producto: el de su categoría, salvo el agua (una gota se reconoce antes que un plato). */
const productIcon = (id: string | null | undefined, category: string) => icon(id === 'agua-potable' ? 'drop' : (CATEGORY_ICON[category] ?? 'box'));

/** Para buscar sin importar tildes ni mayúsculas ("panales" encuentra "Pañales"). */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function pickRow(cat: Catalog, kind: 'need' | 'donation', it: Partial<ItemDraft>): Html {
  const product = it.product_id ? cat.products.find((p) => p.id === it.product_id) : null;
  const category = product?.category ?? it.category ?? 'otros';
  const name = product?.name ?? it.label ?? '';
  const other = !product;
  return html`<li class="pick-row" data-item data-product="${product?.id ?? ''}" data-name="${name}">
    <div class="pick-row-head">
      <span class="pick-name">${productIcon(product?.id, category)}<b>${other ? 'Otro producto' : name}</b></span>
      <button class="pick-x" type="button" data-item-remove aria-label="Quitar ${name || 'este producto'}">${icon('x')}</button>
    </div>
    ${other
      ? html`<div class="two">
          <div class="field"><label>¿Qué producto?<input class="input" name="label" maxlength="80" value="${it.label ?? ''}" placeholder="Ej.: leche en polvo" required /></label></div>
          <div class="field"><label>Categoría<select class="select" name="category">${selectOptions(
            CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
            category,
          )}</select></label></div>
        </div>`
      : ''}
    <div class="pick-qty">
      <button class="step-btn" type="button" data-step="-1" aria-label="Uno menos de ${name || 'este producto'}">${icon('minus')}</button>
      <input class="input num" name="qty" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="${it.qty ?? ''}" placeholder="0" aria-label="Cantidad de ${name || 'este producto'}" />
      <button class="step-btn" type="button" data-step="1" aria-label="Uno más de ${name || 'este producto'}">${icon('plus')}</button>
      <select class="select" name="unit" aria-label="Unidad de ${name || 'este producto'}">${unitOptions(it.unit ?? product?.default_unit)}</select>
    </div>
    ${kind === 'donation'
      ? html`<div class="field" data-expiry ${PERISHABLE.includes(category) ? '' : 'hidden'}><label><span>Fecha de caducidad <span class="hint">(opcional)</span></span>
          <input class="input" name="expires_at" type="date" value="${isoToDate(it.expires_at)}" /></label></div>`
      : ''}
  </li>`;
}

/**
 * Editor de productos: los más comunes se agregan con un toque; el resto se busca por nombre, y si no
 * está en el catálogo se escribe. Cada producto agregado tiene su cantidad (con − y +) y su unidad.
 * read() devuelve los productos o un mensaje de error.
 */
export function itemsEditor(
  container: HTMLElement,
  cat: Catalog,
  kind: 'need' | 'donation',
  initial: Partial<ItemDraft>[] = [],
  onChange?: () => void,
  /** Textos de la invitación: antes de elegir nada y cuando ya hay algo. */
  prompts: { first?: string; more?: string } = {},
) {
  const firstPrompt = prompts.first ?? `Toca lo que ${kind === 'need' ? 'hace falta' : 'vas a dar'}`;
  const morePrompt = prompts.more ?? '¿Algo más? Toca para agregar';
  const popular = POPULAR.map((id) => cat.products.find((p) => p.id === id)).filter((p): p is Catalog['products'][number] => Boolean(p));
  const chip = (p: Catalog['products'][number]) =>
    html`<button class="pick-chip" type="button" data-add="${p.id}" aria-pressed="false">${productIcon(p.id, p.category)}<span>${p.name}</span></button>`;
  mount(
    container,
    html`<ul class="pick-list" data-items aria-label="Productos elegidos"></ul>
      <div class="pick-add">
        <p class="label" data-pick-title>${firstPrompt}</p>
        <div class="pick-grid" data-popular>${popular.map(chip)}</div>
        <div class="field search-field pick-search">
          ${icon('search')}
          <input class="input" type="search" data-pick-search placeholder="Buscar otro producto…" aria-label="Buscar otro producto" autocomplete="off" />
        </div>
        <ul class="pick-results" data-results aria-live="polite"></ul>
        <details class="more" data-all>
          <summary>Ver todos los productos</summary>
          ${CATEGORIES.map((c) => {
            const prods = cat.products.filter((p) => p.category === c);
            return prods.length ? html`<p class="pick-cat">${CATEGORY_LABELS[c]}</p><div class="pick-grid">${prods.map(chip)}</div>` : '';
          })}
          <button class="btn btn-ghost btn-sm" type="button" data-add-other>${icon('plus')} Otro producto (escríbelo)</button>
        </details>
      </div>`,
  );
  const list = $('[data-items]', container)!;
  const search = $<HTMLInputElement>('[data-pick-search]', container)!;
  const results = $('[data-results]', container)!;

  const rows = () => $$('[data-item]', list);
  const sync = () => {
    const chosen = new Set(rows().map((li) => li.dataset.product).filter(Boolean));
    for (const b of $$<HTMLButtonElement>('[data-add]', container)) b.setAttribute('aria-pressed', String(chosen.has(b.dataset.add)));
    $('[data-pick-title]', container)!.textContent = rows().length ? morePrompt : firstPrompt;
  };

  const add = (it: Partial<ItemDraft>, focus = true) => {
    if (it.product_id) {
      const existing = rows().find((li) => li.dataset.product === it.product_id);
      if (existing) {
        $<HTMLInputElement>('input[name=qty]', existing)?.focus();
        return;
      }
    }
    if (rows().length >= MAX_ITEMS) {
      toast(`Máximo ${MAX_ITEMS} productos por publicación.`, 'error');
      return;
    }
    list.insertAdjacentHTML('beforeend', pickRow(cat, kind, it).__html);
    sync();
    onChange?.();
    if (focus) {
      const li = rows().at(-1)!;
      // El teclado numérico se abre en la cantidad (o en el nombre, si es un producto escrito a mano).
      ($<HTMLInputElement>('input[name=label]', li) ?? $<HTMLInputElement>('input[name=qty]', li))?.focus();
    }
  };

  const setItems = (items: Partial<ItemDraft>[]) => {
    list.replaceChildren();
    for (const it of items) if (it.product_id || it.label) add(it, false);
    sync();
    onChange?.();
  };
  setItems(initial);

  /** Agrega varios (p. ej. los de una publicación anterior) sin borrar lo que ya se eligió. */
  const addItems = (items: Partial<ItemDraft>[]) => {
    for (const it of items) if (it.product_id || it.label) add(it, false);
    sync();
    onChange?.();
  };

  const drawResults = () => {
    const q = fold(search.value.trim());
    if (q.length < 2) {
      mount(results, html``);
      return;
    }
    const found = cat.products.filter((p) => fold(p.name).includes(q) || fold(CATEGORY_LABELS[p.category as keyof typeof CATEGORY_LABELS] ?? '').includes(q)).slice(0, 8);
    mount(
      results,
      html`${found.map(
        (p) => html`<li><button class="pick-result" type="button" data-add="${p.id}">${productIcon(p.id, p.category)}<span>${p.name}</span>${icon('plus', 'chev')}</button></li>`,
      )}
        <li><button class="pick-result other" type="button" data-add-label="${search.value.trim()}">${icon('edit')}<span>${found.length ? 'No es ninguno: agregar' : 'Agregar'} «${search.value.trim()}»</span>${icon('plus', 'chev')}</button></li>`,
    );
    sync();
  };

  const offs = [
    on(container, 'click', '[data-add]', (_e, btn) => {
      const p = cat.products.find((x) => x.id === btn.dataset.add);
      if (!p) return;
      add({ product_id: p.id, unit: p.default_unit });
      if (btn.classList.contains('pick-result')) {
        search.value = '';
        drawResults();
      }
    }),
    on(container, 'click', '[data-add-label]', (_e, btn) => {
      add({ product_id: null, label: btn.dataset.addLabel, category: 'otros', unit: 'unidades' });
      search.value = '';
      drawResults();
    }),
    on(container, 'click', '[data-add-other]', () => add({ product_id: null, label: '', category: 'otros', unit: 'unidades' })),
    on(container, 'click', '[data-item-remove]', (_e, btn) => {
      btn.closest('[data-item]')?.remove();
      sync();
      onChange?.();
    }),
    on(container, 'click', '[data-step]', (_e, btn) => {
      const input = $<HTMLInputElement>('input[name=qty]', btn.closest('[data-item]')!)!;
      const n = Math.max(1, Math.min(1_000_000, (Math.floor(Number(input.value)) || 0) + Number(btn.dataset.step)));
      input.value = String(n);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }),
    on(container, 'input', '[data-pick-search]', drawResults),
    // Enter en el buscador agrega el primer resultado (y no envía el formulario).
    on<KeyboardEvent>(container, 'keydown', '[data-pick-search]', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      $<HTMLButtonElement>('[data-results] button', container)?.click();
    }),
    // La caducidad solo se pide para alimentos y medicinas; la unidad decide si hace falta foto.
    on(container, 'change', 'select', (_e, sel) => {
      const li = sel.closest('[data-item]');
      const expiry = li ? $('[data-expiry]', li) : null;
      const catSel = li ? $<HTMLSelectElement>('select[name=category]', li) : null;
      if (li && expiry && catSel) expiry.hidden = !PERISHABLE.includes(catSel.value);
      onChange?.();
    }),
  ];

  const rowName = (li: HTMLElement) => li.dataset.name || $<HTMLInputElement>('input[name=label]', li)?.value.trim() || 'el producto';

  function read(): ItemDraft[] | string {
    const out: ItemDraft[] = [];
    for (const li of rows()) {
      const qty = Number($<HTMLInputElement>('input[name=qty]', li)!.value);
      const unit = $<HTMLSelectElement>('select[name=unit]', li)!.value;
      const expiryField = $('[data-expiry]', li);
      const expires = expiryField && !expiryField.hidden ? ($<HTMLInputElement>('input[name=expires_at]', li)?.value ?? '') : '';
      const base = { unit, qty, expires_at: expires ? localToIso(expires) : null };
      const product = li.dataset.product;
      if (!product) {
        const label = $<HTMLInputElement>('input[name=label]', li)!.value.trim();
        if (label.length < 2) return 'Escribe qué es el producto que agregaste a mano.';
        if (!Number.isInteger(qty) || qty < 1) return `Escribe cuánto de «${label}» (número entero, mínimo 1).`;
        out.push({ ...base, product_id: null, label, category: $<HTMLSelectElement>('select[name=category]', li)!.value });
      } else {
        if (!Number.isInteger(qty) || qty < 1) return `Escribe cuánto de «${rowName(li)}» (número entero, mínimo 1).`;
        out.push({ ...base, product_id: product });
      }
    }
    if (!out.length) return kind === 'need' ? 'Elige al menos un producto que haga falta.' : 'Elige al menos un producto para donar.';
    return out;
  }

  /** Las filas tal como están, aunque estén incompletas (para guardar el borrador). */
  function snapshot(): Partial<ItemDraft>[] {
    return rows().map((li) => {
      const qty = Number($<HTMLInputElement>('input[name=qty]', li)!.value) || undefined;
      const unit = $<HTMLSelectElement>('select[name=unit]', li)!.value;
      const expiryField = $('[data-expiry]', li);
      const expires = expiryField && !expiryField.hidden ? ($<HTMLInputElement>('input[name=expires_at]', li)?.value ?? '') : '';
      const base = { unit, qty, expires_at: expires ? localToIso(expires) : null };
      const product = li.dataset.product;
      if (!product) {
        return { ...base, product_id: null, label: $<HTMLInputElement>('input[name=label]', li)!.value, category: $<HTMLSelectElement>('select[name=category]', li)!.value };
      }
      return { ...base, product_id: product };
    });
  }

  /** Lleva el foco al primer producto sin cantidad (o al buscador si no hay ninguno). */
  function focusProblem() {
    const li = rows().find((r) => !(Number($<HTMLInputElement>('input[name=qty]', r)!.value) >= 1));
    ($<HTMLInputElement>('input[name=qty]', li ?? container) ?? search).focus();
  }

  return { read, snapshot, setItems, addItems, focusProblem, destroy: () => offs.forEach((o) => o()) };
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

/** Foto lista para subir: la reducida y su miniatura (para listas y fichas). */
export interface PreparedPhoto {
  photo: Blob;
  thumb: Blob | null;
}

const PHOTO_SIDE = 1280; // de sobra para verla en un teléfono
const PHOTO_MAX_BYTES = 500_000;
const THUMB_SIDE = 360; // miniaturas de 96-132 px a 2x-3x
const THUMB_MAX_BYTES = 100_000;

let webpSupport: boolean | null = null;
/** WebP pesa ~30 % menos que JPEG; Safari no lo codifica y usa JPEG. */
function canEncodeWebp(): boolean {
  if (webpSupport === null) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    webpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
  }
  return webpSupport;
}

async function encode(canvas: HTMLCanvasElement, qualities: number[], maxBytes: number): Promise<Blob | null> {
  const type = canEncodeWebp() ? 'image/webp' : 'image/jpeg';
  for (const q of qualities) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
    if (blob && blob.size <= maxBytes) return blob;
  }
  return null;
}

function drawScaled(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Recomprime en el teléfono (así se borran los datos GPS/EXIF): hasta 1280 px y ~500 KB en WebP
 * (JPEG si el navegador no lo codifica), más una miniatura de 360 px de ~20 KB sacada de la foto ya
 * reducida, sin volver a decodificar el original. El original se libera enseguida (teléfonos con poca memoria).
 */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const img = await loadBitmap(file);
  try {
    const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width;
    const h0 = 'naturalHeight' in img ? img.naturalHeight : img.height;
    let scale = Math.min(1, PHOTO_SIDE / Math.max(w0, h0));
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = drawScaled(img, w0 * scale, h0 * scale);
      const photo = await encode(canvas, [0.72, 0.62, 0.52], PHOTO_MAX_BYTES);
      if (photo) {
        const t = Math.min(1, THUMB_SIDE / Math.max(canvas.width, canvas.height));
        const thumb = await encode(drawScaled(canvas, canvas.width * t, canvas.height * t), [0.6, 0.45], THUMB_MAX_BYTES);
        canvas.width = canvas.height = 0; // libera la memoria del lienzo
        return { photo, thumb };
      }
      canvas.width = canvas.height = 0;
      scale *= 0.8;
    }
  } finally {
    if ('close' in img) img.close();
  }
  throw new Error('No pudimos reducir la foto. Prueba con otra.');
}

/** Selector de fotos con vista previa (de la miniatura). Las fotos se recomprimen al elegirlas. */
export function photoPicker(container: HTMLElement, max: number, label = 'Agregar fotos') {
  const blobs: (PreparedPhoto & { url: string })[] = [];
  let preparing = 0;
  const draw = () => {
    const room = max - blobs.length - preparing;
    mount(
      container,
      html`<div class="photo-pick" aria-busy="${preparing ? 'true' : 'false'}">
        ${blobs.map(
          (b, i) => html`<figure><img src="${b.url}" alt="Foto ${i + 1} elegida" decoding="async" />
            <button class="photo-x" type="button" data-photo-remove="${i}" aria-label="Quitar la foto ${i + 1}">${icon('x')}</button></figure>`,
        )}
        ${Array.from({ length: preparing }, () => html`<figure class="skel" aria-hidden="true"></figure>`)}
        ${room > 0
          ? html`<label class="photo-add">${icon('camera')}<span>${label}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple data-photo-input class="sr" /></label>`
          : ''}
      </div>
      <p class="hint" role="status">${preparing ? (preparing === 1 ? 'Preparando la foto…' : `Preparando ${preparing} fotos…`) : `Hasta ${max} fotos. Evita mostrar caras, documentos o placas. Las reducimos en tu teléfono antes de enviarlas.`}</p>`,
    );
  };
  draw();
  const offs = [
    on(container, 'change', '[data-photo-input]', async (_e, input) => {
      const files = Array.from((input as HTMLInputElement).files ?? []).slice(0, max - blobs.length - preparing);
      preparing += files.length;
      draw();
      // Una por una: en teléfonos con poca memoria, dos fotos grandes a la vez pueden cerrar la página.
      for (const f of files) {
        try {
          const p = await preparePhoto(f);
          blobs.push({ ...p, url: URL.createObjectURL(p.thumb ?? p.photo) });
        } catch (err) {
          toast((err as Error).message, 'error');
        }
        preparing--;
        draw();
      }
    }),
    on(container, 'click', '[data-photo-remove]', (_e, btn) => {
      const i = Number(btn.dataset.photoRemove);
      URL.revokeObjectURL(blobs[i].url);
      blobs.splice(i, 1);
      draw();
    }),
  ];
  return {
    blobs: (): PreparedPhoto[] => blobs.map(({ photo, thumb }) => ({ photo, thumb })),
    /** Fotos que todavía se están reduciendo. */
    preparing: () => preparing,
    focus: () => {
      container.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $<HTMLInputElement>('[data-photo-input]', container)?.focus({ preventScroll: true });
    },
    /** Deja solo estas fotos (las que no se pudieron subir), para reintentarlas. */
    keepOnly: (keep: PreparedPhoto[]) => {
      for (let i = blobs.length - 1; i >= 0; i--) {
        if (keep.some((k) => k.photo === blobs[i].photo)) continue;
        URL.revokeObjectURL(blobs[i].url);
        blobs.splice(i, 1);
      }
      draw();
    },
    destroy: () => {
      offs.forEach((o) => o());
      blobs.forEach((b) => URL.revokeObjectURL(b.url));
    },
  };
}

/**
 * Sube fotos una por una (cada una con su miniatura, en una sola petición).
 * Devuelve las que no se pudieron subir, para ofrecer reintentarlas sin volver a elegirlas.
 */
const photoKeys = new WeakMap<Blob, string>();

export async function uploadPhotos(entity: 'need' | 'donation' | 'delivery' | 'mark', id: string, photos: PreparedPhoto[]): Promise<PreparedPhoto[]> {
  const failed: PreparedPhoto[] = [];
  let lastError = '';
  for (const p of photos) {
    const ext = (b: Blob) => (b.type === 'image/webp' ? 'webp' : 'jpg');
    const form = new FormData();
    form.append('foto', p.photo, `foto.${ext(p.photo)}`);
    if (p.thumb) form.append('miniatura', p.thumb, `miniatura.${ext(p.thumb)}`);
    try {
      // Cada foto conserva su clave entre reintentos: si la respuesta se perdió, no se sube dos veces.
      if (!photoKeys.has(p.photo)) photoKeys.set(p.photo, newSendKey());
      await api.upload(`/files?entity_type=${entity}&entity_id=${encodeURIComponent(id)}`, form, { key: photoKeys.get(p.photo) });
    } catch (err) {
      failed.push(p);
      lastError = (err as Error).message;
    }
  }
  if (lastError) toast(lastError, 'error', 6000);
  return failed;
}

export type PhotoPicker = ReturnType<typeof photoPicker>;

/**
 * Sube lo elegido en un selector y deja en él solo lo que falló, para reintentar con el mismo botón
 * sin duplicar lo que ya subió. Devuelve true si no quedó nada por subir.
 */
export async function uploadPicked(picker: PhotoPicker, entity: 'need' | 'donation' | 'delivery' | 'mark', id: string, btn: HTMLButtonElement | null): Promise<boolean> {
  const photos = picker.blobs();
  if (!photos.length) {
    toast(picker.preparing() ? 'Espera a que termine de preparar la foto.' : 'Primero elige las fotos.', 'error');
    return false;
  }
  busy(btn);
  const failed = await uploadPhotos(entity, id, photos);
  picker.keepOnly(failed);
  busy(btn, false);
  if (failed.length && failed.length < photos.length) {
    toast(`Se subieron ${photos.length - failed.length}. Toca de nuevo para reintentar ${failed.length === 1 ? 'la que falta' : `las ${failed.length} que faltan`}.`, 'error', 7000);
  }
  return !failed.length;
}

/**
 * Aviso de fotos que no se subieron, con un botón para reintentar las mismas (sin volver a elegirlas).
 * Para mala señal: la publicación ya existe; solo faltan sus fotos.
 */
export function photoRetry(
  container: HTMLElement,
  entity: 'need' | 'donation',
  id: string,
  failed: PreparedPhoto[],
  manageHref: string,
): () => void {
  let pending = failed;
  const draw = () =>
    mount(
      container,
      pending.length
        ? html`<div class="notice warn" role="alert">${icon('camera')}<div>
            <p><b>${pending.length === 1 ? 'Una foto no se pudo subir.' : `${pending.length} fotos no se pudieron subir.`}</b> Puede ser la señal. Reintenta aquí o agrégalas después desde <a href="${manageHref}">Gestionar</a>.</p>
            <button class="btn btn-secondary btn-sm" type="button" data-photo-retry>${icon('camera')} Reintentar subir ${pending.length === 1 ? 'la foto' : 'las fotos'}</button>
          </div></div>`
        : html`<p class="notice" role="status">${icon('check')}<span>Listo: las fotos se subieron.</span></p>`,
    );
  draw();
  return on(container, 'click', '[data-photo-retry]', async (_e, btn) => {
    busy(btn as HTMLButtonElement);
    pending = await uploadPhotos(entity, id, pending);
    draw();
  });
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
