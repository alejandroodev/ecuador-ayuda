// Ayudas para formularios: lectura de campos, errores, ubicación y Turnstile (opcional).
import { html, mount, on, $, toast, busy, type Html } from './dom';
import { icon } from './icons';
import { getGpsPosition } from './location';
import { state, whenConfigLoaded } from './state';

export function readForm(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((v, k) => {
    out[k] = String(v).trim();
  });
  return out;
}

export function showFormError(form: HTMLFormElement, message: string | null) {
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

/** Campo trampa: invisible para personas; si se rellena, el servidor ignora el envío. */
export const honeypot = (): Html =>
  html`<div class="trap" aria-hidden="true"><label>No llenar <input name="website" tabindex="-1" autocomplete="off" /></label></div>`;

export function choiceGroup(name: string, legend: string, options: { value: string; label: string; icon?: Html }[], selected?: string, required = true): Html {
  return html`<fieldset>
    <legend>${legend}</legend>
    <div class="choices">${options.map(
      (o) => html`<label class="choice"><input type="radio" name="${name}" value="${o.value}" ${
        selected === o.value ? 'checked' : ''
      } ${required ? 'required' : ''} /><span>${o.icon ?? ''}${o.label}</span></label>`,
    )}</div>
  </fieldset>`;
}

/**
 * Campo de ubicación: "Usar mi ubicación" o marcar en el mapa (Leaflet se carga al pedirlo).
 * Guarda lat/lng en inputs ocultos con esos nombres.
 */
/**
 * Ubicación inicial de un formulario a partir de la del visitante, con un texto honesto:
 * si viene de buscar una ciudad, es solo el centro de esa ciudad.
 */
export function initialLocation(): { initial: { lat: number; lng: number } | null; note?: string } {
  const loc = state.location;
  if (!loc) return { initial: null };
  return {
    initial: { lat: loc.lat, lng: loc.lng },
    note:
      loc.source === 'gps'
        ? 'Usaremos tu ubicación actual. Puedes ajustarla en el mapa.'
        : `Usaremos el centro de ${loc.name}. Marca tu zona en el mapa para que te encuentren más rápido.`,
  };
}

export function locationField(
  container: HTMLElement,
  opts: { label: string; hint: string; initial?: { lat: number; lng: number } | null; note?: string },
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
      </div>
      <span class="hint num" data-loc-status>${opts.initial ? (opts.note ?? 'Ubicación marcada.') : 'Sin ubicación (opcional).'}</span>
      <div class="picker-map" data-loc-mapbox hidden></div>
    </div>`,
  );
  const latIn = $<HTMLInputElement>('input[name=lat]', container)!;
  const lngIn = $<HTMLInputElement>('input[name=lng]', container)!;
  const status = $('[data-loc-status]', container)!;
  let picker: { set: (lat: number, lng: number, pan?: boolean) => void; destroy: () => void } | null = null;

  const update = (p: { lat: number; lng: number }) => {
    latIn.value = p.lat.toFixed(6);
    lngIn.value = p.lng.toFixed(6);
    status.textContent = 'Ubicación marcada. Puedes mover el marcador si no es exacta.';
  };

  const openMap = async () => {
    const box = $('[data-loc-mapbox]', container)!;
    box.hidden = false;
    if (!picker) {
      const { locationPicker } = await import('./map');
      const init = latIn.value ? { lat: Number(latIn.value), lng: Number(lngIn.value) } : null;
      picker = locationPicker(box, init, update);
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
