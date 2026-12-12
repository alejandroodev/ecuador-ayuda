// Borradores: lo que se está escribiendo en publicar u ofrecer se guarda en este teléfono mientras se
// llena. Si se cae la señal, se cierra la página o el teléfono se queda sin memoria, al volver se sigue
// donde se quedó. Se borra al publicar o con "Empezar de cero", y caduca a los 7 días.
// Si la persona desmarcó "Recordar mi lugar y contacto", el borrador no guarda su contacto.
import { $$, html, timeAgo, type Html } from './dom';
import { icon } from './icons';
import type { ItemDraft } from './forms';

const PREFIX = 'ea.draft.';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Datos personales que no se guardan si la persona no quiere que el teléfono los recuerde. */
const PRIVATE_FIELDS = ['contact_name', 'contact_phone', 'address', 'lat', 'lng'];
/** Nunca se guardan: la confirmación se da de nuevo y el campo trampa es para bots. */
const SKIP_FIELDS = ['consent', 'website'];

export interface Draft {
  at: number;
  /** Clave de envío: si el envío anterior llegó al servidor, reintentar con ella no lo repite. */
  key?: string;
  step?: number;
  items?: Partial<ItemDraft>[];
  fields: Record<string, string>;
  /** Cantidades por producto (ofrecer). */
  lines?: Record<string, string>;
  /** Partes plegadas que la persona abrió para cambiarlas (ofrecer). */
  opened?: string[];
  autoTitle?: string;
  /** Fotos que había elegido: no se guardan, hay que volver a elegirlas. */
  photos?: number;
}

export function loadDraft(id: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(PREFIX + id) ?? 'null') as Draft | null;
    if (!d || typeof d.at !== 'number' || Date.now() - d.at > TTL_MS) {
      localStorage.removeItem(PREFIX + id);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

export function saveDraft(id: string, d: Omit<Draft, 'at'>) {
  const fields = { ...d.fields };
  if (fields.remember !== 'on') for (const k of PRIVATE_FIELDS) delete fields[k];
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify({ ...d, fields, at: Date.now() }));
  } catch {
    /* almacenamiento lleno: se sigue sin borrador */
  }
}

export function clearDraft(id: string) {
  localStorage.removeItem(PREFIX + id);
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Valores de los campos con nombre del formulario (salvo los del editor de productos y los archivos). */
export function readFields(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const el of $$<Field>('input[name], select[name], textarea[name]', form)) {
    if (SKIP_FIELDS.includes(el.name) || el.closest('[data-items-editor]')) continue;
    if (el instanceof HTMLInputElement) {
      if (el.type === 'file') continue;
      if (el.type === 'radio') {
        if (el.checked) out[el.name] = el.value;
        continue;
      }
      if (el.type === 'checkbox') {
        out[el.name] = el.checked ? 'on' : '';
        continue;
      }
    }
    out[el.name] = el.value;
  }
  return out;
}

/** Devuelve los valores al formulario. La provincia va primero: al cambiarla se llenan sus cantones. */
export function writeFields(form: HTMLFormElement, fields: Record<string, string>) {
  const names = Object.keys(fields).sort((a, b) => Number(b === 'province_code') - Number(a === 'province_code'));
  for (const name of names) {
    const value = fields[name];
    for (const el of $$<Field>(`[name="${CSS.escape(name)}"]`, form)) {
      if (el.closest('[data-items-editor]')) continue;
      if (el instanceof HTMLInputElement && el.type === 'radio') el.checked = el.value === value;
      else if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = value === 'on';
      else if (el instanceof HTMLInputElement && el.type === 'file') continue;
      else el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

/** Aviso de que se recuperó un borrador, con el botón para descartarlo. */
export function draftNotice(d: Draft): Html {
  return html`<div class="notice draft-note" role="status">${icon('edit')}
    <span>Seguimos donde te quedaste (${timeAgo(new Date(d.at).toISOString())}).${
      d.photos ? ` ${d.photos === 1 ? 'La foto hay' : 'Las fotos hay'} que volver a elegirla${d.photos === 1 ? '' : 's'}.` : ''
    }</span>
    <button class="btn btn-ghost btn-sm" type="button" data-draft-clear>Empezar de cero</button></div>`;
}

/** Llama a `fn` un rato después del último cambio (no en cada tecla). */
export function debounce(fn: () => void, ms = 400) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
  run.flush = () => {
    clearTimeout(t);
    fn();
  };
  run.cancel = () => clearTimeout(t);
  return run;
}
