// Ahorro de datos: con señal lenta o datos limitados, la página muestra la lista en lugar del mapa,
// carga las fotos solo cuando se tocan y consulta mensajes y avisos con menos frecuencia.
// Se activa solo si el teléfono pide ahorrar datos o la red es 2G; la persona puede activarlo o
// desactivarlo a mano (eso se recuerda en el teléfono).

const KEY = 'ea.saver';
type Pref = 'on' | 'off' | 'auto';

interface NetworkInfo extends EventTarget {
  saveData?: boolean;
  effectiveType?: string;
}
const connection = (): NetworkInfo | undefined => (navigator as Navigator & { connection?: NetworkInfo }).connection;

/** ¿El teléfono pide ahorrar datos o la red es muy lenta? */
export function slowNetwork(): boolean {
  const c = connection();
  return Boolean(c && (c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g'));
}

export function saverPref(): Pref {
  const v = localStorage.getItem(KEY);
  return v === 'on' || v === 'off' ? v : 'auto';
}

/** ¿Está activo el ahorro de datos ahora? */
export const dataSaver = (): boolean => {
  const p = saverPref();
  return p === 'on' || (p === 'auto' && slowNetwork());
};

export function setSaver(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  applySaver();
}

/** Marca la página (para los estilos) y avisa a quien escucha 'ea:saver'. */
export function applySaver() {
  document.documentElement.toggleAttribute('data-saver', dataSaver());
  window.dispatchEvent(new Event('ea:saver'));
}

/** Si la red cambia (de 4G a 2G, por ejemplo), el modo automático se actualiza solo. */
export function watchNetwork() {
  connection()?.addEventListener?.('change', () => {
    if (saverPref() === 'auto') applySaver();
  });
  applySaver();
}

/** Cada cuánto consultar algo automático: más espaciado con el ahorro activo. */
export const pollEvery = (normalMs: number, saverMs: number) => (dataSaver() ? saverMs : normalMs);
