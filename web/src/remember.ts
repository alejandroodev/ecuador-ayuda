// Datos de la última publicación (lugar, forma de entrega y contacto), guardados en este teléfono para
// que la siguiente se publique en dos pasos: qué das y revisar. Quien no quiera que se guarden desmarca
// la casilla al publicar y se borran.

const KEY = 'ea.pubdata';
const OFF = 'ea.pubdata.off';

export interface PubData {
  province_code?: string;
  canton_code?: string;
  locality?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  contact_name?: string;
  contact_phone?: string;
  share_contact?: boolean;
  org_id?: string | null;
  delivery_mode?: string;
  point_id?: string | null;
  beneficiary_type?: string;
  people_count?: number | null;
}

export function savedData(): PubData {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? (v as PubData) : {};
  } catch {
    return {};
  }
}

/** ¿La persona pidió no guardar sus datos en este teléfono? */
export const rememberOff = () => localStorage.getItem(OFF) === '1';

/** Guarda (o borra, si la persona lo pidió) los datos de lo que acaba de publicar. */
export function rememberData(patch: PubData, remember: boolean) {
  try {
    if (!remember) {
      localStorage.removeItem(KEY);
      localStorage.setItem(OFF, '1');
      return;
    }
    localStorage.removeItem(OFF);
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== ''));
    localStorage.setItem(KEY, JSON.stringify({ ...savedData(), ...clean }));
  } catch {
    /* almacenamiento lleno o bloqueado: se publica igual */
  }
}

/** Con lugar y contacto ya conocidos se puede saltar directo al resumen. */
export const knowsPlaceAndContact = (d: PubData) => Boolean(d.province_code && d.canton_code && d.contact_name && d.contact_phone);
