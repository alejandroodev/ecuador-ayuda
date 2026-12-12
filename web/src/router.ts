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

  const result = await found.route.view({ root, params: found.params, query: new URLSearchParams(qs ?? '') });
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
