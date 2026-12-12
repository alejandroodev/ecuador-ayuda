// Textos de "ya se entregó aquí" (mapa, zona, marca): fechas relativas y qué se entregó.
import { CATEGORY_LABELS, type Category } from '../../src/shared/constants';
import { cantonName } from '../../src/shared/territory';
import { html, type Html } from './dom';
import { icon } from './icons';
import type { Given } from './api';
import { catIcon } from './components';

/** Hoy en Ecuador continental (UTC−5), AAAA-MM-DD. */
export const todayEc = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** «Hoy», «Ayer», «Hace 3 días» o la fecha. */
export function dayText(day: string): string {
  const diff = Math.round((Date.parse(`${todayEc()}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  if (diff <= 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff < 7) return `Hace ${diff} días`;
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('es-EC', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** «Alimentación, higiene y vestimenta». */
export function categoriesText(cats: string[]): string {
  const names = cats.map((c, i) => {
    const l = CATEGORY_LABELS[c as Category] ?? c;
    return i === 0 ? l : l.toLowerCase();
  });
  if (names.length <= 1) return names[0] ?? 'Ayuda';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

export const peopleText = (n: number | null, unit: string) => (n ? `para unas ${n} ${n === 1 ? (unit === 'personas' ? 'persona' : 'familia') : unit}` : '');

/** Una fila de "ya se entregó" (zona, lista del mapa). */
export function givenRow(g: Given): Html {
  const href = g.source === 'marca' ? `#/marca/${g.id}` : `#/necesidad/${g.need_id}`;
  const who = g.source === 'entrega' ? 'Confirmado por quien lo recibió' : g.by_label ? `Entregó: ${g.by_label}` : '';
  return html`<li><a class="row-link compact" href="${href}"><span class="ico ico-given">${catIcon(g.categories[0])}</span>
    <span class="row-main"><span class="row-title">${categoriesText(g.categories)}${g.people_count ? html` <span class="muted">${peopleText(g.people_count, g.people_unit)}</span>` : ''}</span>
      <span class="row-sub">${g.locality || cantonName(g.canton_code)} · ${dayText(g.delivered_on)}</span>
      ${who ? html`<span class="row-sub">${who}</span>` : ''}</span>${icon('chevron', 'chev')}</a></li>`;
}
