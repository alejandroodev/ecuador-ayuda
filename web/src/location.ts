// Ubicación del visitante: GPS del navegador y nombre aproximado del lugar.
import { setLocation, type UserLocation } from './state';

export function getGpsPosition(timeout = 15000): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Tu navegador no permite obtener la ubicación. Elige tu provincia en los filtros.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'No diste permiso para usar tu ubicación. Puedes elegir tu provincia en los filtros.'
            : err.code === err.TIMEOUT
              ? 'La ubicación tardó demasiado. Inténtalo otra vez.'
              : 'No pudimos obtener tu ubicación. Elige tu provincia en los filtros.';
        reject(new Error(msg));
      },
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60 * 1000 },
    );
  });
}

/** Nombre aproximado del lugar (barrio, ciudad) con OpenStreetMap. Se guarda en caché. */
export async function placeName(lat: number, lng: number): Promise<string> {
  const key = `ea.place.${lat.toFixed(3)},${lng.toFixed(3)}`;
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

export async function useGps(): Promise<UserLocation> {
  const { lat, lng } = await getGpsPosition();
  const loc: UserLocation = { lat, lng, name: 'Tu ubicación', source: 'gps', at: Date.now() };
  setLocation(loc);
  placeName(lat, lng).then((name) => {
    if (name !== loc.name) setLocation({ ...loc, name });
  });
  return loc;
}
