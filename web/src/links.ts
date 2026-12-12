// Enlaces de gestión: quien publica sin cuenta gestiona su publicación con un enlace secreto.
// Se guardan en este teléfono (localStorage) y se envían al servidor en X-Manage-Token.

export type PubKind = 'need' | 'donation';

export interface ManageLink {
  /** mark: una marca de entrega hecha sin cuenta (se puede quitar del mapa desde este teléfono). */
  kind: PubKind | 'mark' | 'call';
  id: string;
  token: string;
  title: string;
  at: number;
}

const KEY = 'ea.links';
const MAX = 40;

export const kindPath = (k: PubKind) => (k === 'need' ? 'necesidad' : 'donacion');
export const pathKind = (p: string): PubKind | null => (p === 'necesidad' ? 'need' : p === 'donacion' ? 'donation' : null);

export function links(): ManageLink[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((l) => l && typeof l.token === 'string') : [];
  } catch {
    return [];
  }
}

export function saveLink(link: Omit<ManageLink, 'at'>) {
  const rest = links().filter((l) => l.id !== link.id);
  localStorage.setItem(KEY, JSON.stringify([{ ...link, at: Date.now() }, ...rest].slice(0, MAX)));
  // La campana y "Mi espacio" aparecen en cuanto hay algo que gestionar en este teléfono.
  window.dispatchEvent(new Event('ea:links'));
}

export function forgetLink(id: string) {
  localStorage.setItem(KEY, JSON.stringify(links().filter((l) => l.id !== id)));
}

export const tokenHeader = () =>
  links()
    .map((l) => l.token)
    .join(',');

/** Enlace completo para guardar o enviarse por WhatsApp. */
export function manageUrl(kind: PubKind, id: string, token: string) {
  return `${location.origin}/#/gestionar/${kindPath(kind)}/${id}?t=${encodeURIComponent(token)}`;
}
