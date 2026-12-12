// Ubicación del visitante: GPS del navegador, búsqueda de lugares y nombre del lugar.
import { setLocation, type UserLocation } from './state';

export interface Place {
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

export function getGpsPosition(timeout = 15000): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Tu navegador no permite obtener la ubicación. Busca tu ciudad o barrio.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'No diste permiso para usar tu ubicación. Puedes buscar tu ciudad o barrio.'
            : err.code === err.TIMEOUT
              ? 'La ubicación tardó demasiado. Inténtalo otra vez o busca tu ciudad.'
              : 'No pudimos obtener tu ubicación. Busca tu ciudad o barrio.';
        reject(new Error(msg));
      },
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60 * 1000 },
    );
  });
}

/** Nombre aproximado del lugar (barrio, ciudad) con OpenStreetMap. Se guarda en caché. */
export async function placeName(lat: number, lng: number): Promise<string> {
  const key = `al.place.${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = localStorage.getItem(key);
  if (cached) return cached;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=es&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error();
    const d = (await res.json()) as { address?: Record<string, string> };
    const a = d.address ?? {};
    const local = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.village ?? a.town ?? a.hamlet ?? '';
    const city = a.city ?? a.town ?? a.county ?? a.state ?? '';
    const name = [local, city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(', ') || 'Tu ubicación';
    localStorage.setItem(key, name);
    return name;
  } catch {
    return 'Tu ubicación';
  }
}

export async function searchPlaces(query: string, countryCode = 'EC'): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=es&format=json${
    countryCode ? `&countryCode=${countryCode}` : ''
  }`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo buscar. Revisa tu conexión.');
  const d = (await res.json()) as {
    results?: { name: string; latitude: number; longitude: number; admin1?: string; admin2?: string; country?: string }[];
  };
  return (d.results ?? []).map((r) => ({
    name: r.name,
    detail: [r.admin2, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lng: r.longitude,
  }));
}

export async function useGps(): Promise<UserLocation> {
  const { lat, lng } = await getGpsPosition();
  const loc: UserLocation = { lat, lng, name: 'Tu ubicación', source: 'gps', at: Date.now() };
  setLocation(loc);
  placeName(lat, lng).then((name) => {
    if (name !== loc.name) setLocation({ ...loc, name });
  });
  return loc;
}

export function usePlace(p: Place): UserLocation {
  const loc: UserLocation = { lat: p.lat, lng: p.lng, name: p.name, source: 'busqueda', at: Date.now() };
  setLocation(loc);
  return loc;
}
