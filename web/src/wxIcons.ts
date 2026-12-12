// Íconos del tiempo a color (estilo de app del clima), dibujados en SVG.
import { raw, type Html } from './dom';
import type { CodeInfo } from './weather';

const SUN = '#F59E0B';
const MOON = '#94A3B8';
const CLOUD = '#CBD5E1';
const CLOUD_DARK = '#94A3B8';
const DROP = '#3B82F6';
const BOLT = '#FACC15';

const cloud = (fill: string, dx = 0, dy = 0) =>
  `<path transform="translate(${dx} ${dy})" d="M19 46a10 10 0 0 1-.8-20A14 14 0 0 1 45 23.5 9.5 9.5 0 0 1 45.5 46z" fill="${fill}"/>`;
const sun = (cx: number, cy: number, r: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SUN}"/>` +
  Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const x1 = cx + Math.cos(a) * (r + 4);
    const y1 = cy + Math.sin(a) * (r + 4);
    const x2 = cx + Math.cos(a) * (r + 9);
    const y2 = cy + Math.sin(a) * (r + 9);
    return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${SUN}" stroke-width="3.5" stroke-linecap="round"/>`;
  }).join('');
const moon = (cx: number, cy: number) =>
  `<path d="M${cx + 4} ${cy - 14}a14 14 0 1 0 12 20 11 11 0 0 1-12-20z" fill="${MOON}"/>`;
const drops = (n: number, heavy = false) =>
  Array.from({ length: n }, (_, i) => {
    const x = 22 + i * (n === 2 ? 14 : 9);
    return `<path d="M${x} 51l-${heavy ? 4 : 3} ${heavy ? 9 : 7}" stroke="${DROP}" stroke-width="${heavy ? 4 : 3.5}" stroke-linecap="round"/>`;
  }).join('');

function body(info: CodeInfo, isDay: boolean): string {
  switch (info.kind) {
    case 'clear':
      return isDay ? sun(32, 32, 12) : moon(30, 32);
    case 'partly':
      return (isDay ? sun(24, 22, 9) : moon(22, 22)) + cloud(CLOUD, 4, 6);
    case 'cloud':
      return cloud(CLOUD_DARK, -6, -2) + cloud(CLOUD, 2, 4);
    case 'fog':
      return cloud(CLOUD, 0, -4) + `<path d="M12 50h40M18 57h28" stroke="${CLOUD_DARK}" stroke-width="3.5" stroke-linecap="round"/>`;
    case 'drizzle':
      return cloud(CLOUD, 0, -4) + drops(2);
    case 'rain':
      return cloud(CLOUD_DARK, 0, -4) + drops(3);
    case 'heavy':
      return cloud('#64748B', 0, -4) + drops(4, true);
    case 'storm':
      return cloud('#64748B', 0, -4) + `<path d="M33 44l-7 11h7l-4 9 11-13h-7l4-7z" fill="${BOLT}"/>`;
    case 'snow':
      return cloud(CLOUD, 0, -4) + `<g fill="${DROP}"><circle cx="24" cy="54" r="2.5"/><circle cx="34" cy="58" r="2.5"/><circle cx="44" cy="54" r="2.5"/></g>`;
  }
}

export function wxIcon(info: CodeInfo, isDay = true, cls = ''): Html {
  return raw(`<svg viewBox="0 0 64 64" ${cls ? `class="${cls}"` : ''} role="img" aria-label="${info.label}">${body(info, isDay)}</svg>`);
}
