// Enrutador por hash (#/ruta): funciona igual en Cloudflare, Vercel y una máquina propia.
import { $$ } from './dom';

export interface ViewContext {
  root: HTMLElement;
  params: Record<string, string>;
  query: URLSearchParams;
}

export type Cleanup = () => void;
export type View = (ctx: ViewContext) => void | Cleanup | Promise<void | Cleanup>;

interface Route {
  parts: string[];
  view: View;
  nav: string;
  title: string;
}

const routes: Route[] = [];
let cleanup: Cleanup | null = null;
let renderId = 0;

export function route(pattern: string, nav: string, title: string, view: View) {
  routes.push({ parts: pattern.split('/').filter(Boolean), view, nav, title });
}

function match(path: string) {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  for (const r of routes) {
    if (r.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    r.parts.forEach((p, i) => {
      if (p.startsWith(':')) params[p.slice(1)] = parts[i];
      else if (p !== parts[i]) ok = false;
    });
    if (ok) return { route: r, params };
  }
  return null;
}

export function navigate(path: string) {
  if (location.hash === `#${path}`) void render();
  else location.hash = path;
}

export async function render() {
  const id = ++renderId;
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const found = match(path) ?? match('/')!;
  cleanup?.();
  cleanup = null;

  for (const a of $$('[data-nav]')) {
    if (a.dataset.nav === found.route.nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = found.route.title ? `${found.route.title} · Ecuador Ayuda` : 'Ecuador Ayuda · Coordinación de ayuda humanitaria';

  const main = document.getElementById('main')!;
  const root = document.createElement('div');
  root.className = 'view';
  main.replaceChildren(root);
  window.scrollTo(0, 0);
  // Al cambiar de pantalla, el lector de pantalla empieza por el contenido nuevo (no en la primera carga).
  if (id > 1) main.focus({ preventScroll: true });

  let result: void | Cleanup;
  try {
    result = await found.route.view({ root, params: found.params, query: new URLSearchParams(qs ?? '') });
  } catch (err) {
    if (id !== renderId) return;
    // Tras publicar una versión nueva, los trozos viejos de la página ya no existen: se recarga una vez.
    const stale = /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(String((err as Error)?.message));
    if (stale && !sessionStorage.getItem('ea-reloaded')) {
      sessionStorage.setItem('ea-reloaded', '1');
      location.reload();
      return;
    }
    console.error(err);
    root.innerHTML = `<div class="err-box" role="alert"><b>No se pudo abrir esta pantalla</b>
      <p>${navigator.onLine ? 'Ocurrió un error inesperado.' : 'Parece que no hay señal.'} Inténtalo de nuevo.</p>
      <div class="btn-row"><button class="btn btn-primary btn-sm" type="button" data-reload>Volver a cargar</button>
      <a class="btn btn-secondary btn-sm" href="#/">Ir al inicio</a></div></div>`;
    root.querySelector('[data-reload]')?.addEventListener('click', () => location.reload());
    return;
  }
  sessionStorage.removeItem('ea-reloaded');
  if (id !== renderId) {
    if (typeof result === 'function') result();
    return;
  }
  if (typeof result === 'function') cleanup = result;
}

export function startRouter() {
  window.addEventListener('hashchange', () => void render());
  void render();
}
