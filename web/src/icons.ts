// Íconos SVG de trazo uniforme (24×24, trazo 1.8; el color lo da CSS con currentColor).
import { raw, type Html } from './dom';

const P: Record<string, string> = {
  pin: '<path d="M12 21s-6.5-5.8-6.5-11A6.5 6.5 0 0 1 18.5 10c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  locate: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  help: '<path d="M12 4v16M4 12h16"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  map: '<path d="m3.5 6.5 5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
  truck: '<path d="M2.5 6.5h11v10h-11z"/><path d="M13.5 9.5h4l3 3.5v3.5h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.5 14.2a4.5 4.5 0 0 1 5 5.3"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
  home: '<path d="M4 10.5 12 4l8 6.5V20h-5v-6H9v6H4z"/>',
  box: '<path d="M4 8 12 4l8 4v8l-8 4-8-4z"/><path d="m4 8 8 4 8-4M12 12v8"/>',
  medkit: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5h6v2M12 10.5v5.5M9.2 13.2h5.6"/>',
  drop: '<path d="M12 3.5c3.6 4.6 6 8.1 6 11a6 6 0 0 1-12 0c0-2.9 2.4-6.4 6-11z"/>',
  food: '<path d="M5 3.5v7a2 2 0 0 0 2 2v8M9 3.5v7a2 2 0 0 1-2 2M7 3.5v5"/><path d="M17 20.5v-17c-2 1-3.5 3.5-3.5 7.5h3.5"/>',
  shirt: '<path d="m8 4-4.5 3 2 4L8 10v10h8V10l2.5 1 2-4L16 4c-.5 1.5-2 2.5-4 2.5S8.5 5.5 8 4z"/>',
  soap: '<rect x="5" y="9.5" width="14" height="10.5" rx="3"/><path d="M9 9.5V7h6v2.5M12 7V4.5h3"/>',
  blanket: '<path d="M4 6.5h16v11H4z"/><path d="M4 10.5h16M4 14h16"/>',
  broom: '<path d="M14.5 3.5 10 12M6.5 12h7l2.5 8.5H4z"/>',
  dots: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  tent: '<path d="M3 20 12 4l9 16z"/><path d="m12 20-3-6h6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  logout: '<path d="M14 4.5h4.5v15H14"/><path d="M10 8.5 6.5 12l3.5 3.5M6.5 12H15"/>',
  edit: '<path d="M4.5 19.5h4l10-10-4-4-10 10z"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M6.5 7l1 13h9l1-13"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 21 12a14 14 0 0 1-2.6 3.4M6.3 7.6A14 14 0 0 0 3 12s3.5 6 9 6a8.8 8.8 0 0 0 3.6-.8"/><path d="M10 10.2a2.6 2.6 0 0 0 3.8 3.6"/>',
  eye: '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>',
  refresh: '<path d="M19.5 9A8 8 0 0 0 5 7.5M4.5 15A8 8 0 0 0 19 16.5"/><path d="M19.5 4v5h-5M4.5 20v-5h5"/>',
  wifiOff: '<path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M14.5 10.4A10 10 0 0 1 19 13M2 9.5a15 15 0 0 1 4.5-2.8M11 6a15 15 0 0 1 11 3.5"/><circle cx="12" cy="20" r=".8"/>',
};

export function icon(name: keyof typeof P | string, cls = ''): Html {
  return raw(
    `<svg viewBox="0 0 24 24" ${cls ? `class="${cls}"` : ''} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? P.dots}</svg>`,
  );
}

export const CATEGORY_ICON: Record<string, string> = {
  agua: 'drop',
  alimentos: 'food',
  ropa: 'shirt',
  medicinas: 'medkit',
  higiene: 'soap',
  abrigo: 'blanket',
  limpieza: 'broom',
  otro: 'box',
};

export const POINT_ICON: Record<string, string> = {
  acopio: 'box',
  albergue: 'tent',
  reparto: 'truck',
  salud: 'medkit',
};

// Rojo, naranja, amarillo y verde quedan reservados para el riesgo: un punto de salud no es un peligro.
export const POINT_COLOR: Record<string, string> = {
  acopio: '#2563EB',
  albergue: '#7C3AED',
  reparto: '#475569',
  salud: '#0E7490',
};
