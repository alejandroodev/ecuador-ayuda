// Utilidades mínimas de DOM: plantillas con escape, eventos delegados, avisos y formatos.

export interface Html {
  readonly __html: string;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const raw = (s: string): Html => ({ __html: s });

const isHtml = (v: unknown): v is Html => typeof v === 'object' && v !== null && '__html' in v;

function part(v: unknown): string {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(part).join('');
  if (isHtml(v)) return v.__html;
  return escape(v);
}

/** Plantilla HTML: todo lo interpolado se escapa salvo lo marcado con raw() o html``. */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1];
  return raw(out);
}

export function mount(el: Element, content: Html) {
  el.innerHTML = content.__html;
}

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(sel));

/** Evento delegado: handler(event, elementoQueCoincide). */
export function on<E extends Event = Event>(
  root: Element | Document,
  type: string,
  selector: string,
  handler: (ev: E, target: HTMLElement) => void,
) {
  const fn = (ev: Event) => {
    const t = (ev.target as Element | null)?.closest?.(selector);
    if (t && root.contains(t)) handler(ev as E, t as HTMLElement);
  };
  root.addEventListener(type, fn);
  return () => root.removeEventListener(type, fn);
}

/** Evento directo sobre un elemento; devuelve la función para quitarlo. */
export function listen<E extends Event = Event>(el: EventTarget, type: string, handler: (ev: E) => void) {
  const fn = (ev: Event) => handler(ev as E);
  el.addEventListener(type, fn);
  return () => el.removeEventListener(type, fn);
}

export function toast(message: string, kind: 'info' | 'error' = 'info', ms = 4200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `toast${kind === 'error' ? ' error' : ''}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

export function busy(btn: HTMLButtonElement | null, on = true) {
  if (!btn) return;
  btn.disabled = on;
  btn.setAttribute('aria-busy', String(on));
}

// ---------- Formatos (es-EC) ----------
const LOCALE = 'es-EC';

export function fmtTime(date: Date, timeZone?: string) {
  return new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(date);
}

export function fmtHour(date: Date, timeZone?: string) {
  return new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', hour12: false, timeZone }).format(date) + ':00';
}

export function fmtDay(date: Date, timeZone?: string) {
  const s = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone }).format(date).replace('.', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fmtDateTime(iso: string) {
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(iso),
  );
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
  return fmtDateTime(iso);
}

export const fmtMm = (mm: number) => `${(Math.round(mm * 10) / 10).toString().replace('.', ',')} mm`;

/** Convierte un valor datetime-local (hora local) a ISO UTC. */
export const localToIso = (v: string) => (v ? new Date(v).toISOString() : null);

/** ISO UTC a valor para <input type="datetime-local">. */
export function isoToLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function whatsappUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** WhatsApp a un número de Ecuador: 09XXXXXXXX → 5939XXXXXXXX. */
export function whatsappTo(phone: string, text = '') {
  let d = phone.replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) d = `593${d.slice(1)}`;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function directionsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}
