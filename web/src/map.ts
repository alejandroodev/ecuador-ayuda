// Mapas con Leaflet + OpenStreetMap. Se carga solo en las pantallas que lo usan.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { state } from './state';
import { icon, POINT_COLOR, POINT_ICON } from './icons';

export { L };

/** Centro inicial: ubicación del visitante, la configurada o Ecuador. */
export function initialView(): { center: [number, number]; zoom: number } {
  const loc = state.location;
  if (loc) return { center: [loc.lat, loc.lng], zoom: 13 };
  const c = state.config;
  if (c.defaultLat !== null && c.defaultLng !== null) return { center: [c.defaultLat, c.defaultLng], zoom: c.defaultZoom };
  return { center: [-1.6, -78.6], zoom: 6 };
}

export function createMap(el: HTMLElement, opts: { center?: [number, number]; zoom?: number } = {}) {
  const v = initialView();
  const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(opts.center ?? v.center, opts.zoom ?? v.zoom);
  L.tileLayer(state.config.tileUrl, { maxZoom: 19, attribution: state.config.tileAttribution }).addTo(map);
  // Leaflet calcula mal el tamaño si el contenedor aparece después.
  setTimeout(() => map.invalidateSize(), 60);
  return map;
}

export function meMarker(lat: number, lng: number) {
  return L.marker([lat, lng], {
    icon: L.divIcon({ className: '', html: '<div class="pin-me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
    keyboard: false,
    title: 'Tu ubicación',
  });
}

export function pointMarker(type: string, lat: number, lng: number, title: string) {
  const color = POINT_COLOR[type] ?? '#2563EB';
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="pin" style="background:${color}">${icon(POINT_ICON[type] ?? 'pin').__html}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -28],
    }),
  });
}

export function requestMarker(lat: number, lng: number, color: string, title: string) {
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="pin-req" style="background:${color}"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
      popupAnchor: [0, -8],
    }),
  });
}

/**
 * Selector de ubicación: toca el mapa para marcar el punto.
 * Devuelve funciones para leer y fijar el valor.
 */
export function locationPicker(el: HTMLElement, initial: { lat: number; lng: number } | null, onChange: (p: { lat: number; lng: number }) => void) {
  const map = createMap(el, initial ? { center: [initial.lat, initial.lng], zoom: 15 } : {});
  let marker: L.Marker | null = null;
  const set = (lat: number, lng: number, pan = false) => {
    if (marker) marker.setLatLng([lat, lng]);
    else marker = L.marker([lat, lng], { draggable: true, title: 'Ubicación marcada' }).addTo(map);
    marker.off('dragend');
    marker.on('dragend', () => {
      const p = marker!.getLatLng();
      onChange({ lat: p.lat, lng: p.lng });
    });
    if (pan) map.setView([lat, lng], Math.max(map.getZoom(), 15));
    onChange({ lat, lng });
  };
  if (initial) set(initial.lat, initial.lng);
  map.on('click', (e: L.LeafletMouseEvent) => set(e.latlng.lat, e.latlng.lng));
  return { map, set, destroy: () => map.remove() };
}

// Ícono por defecto de Leaflet sin depender de imágenes externas.
L.Marker.prototype.options.icon = L.divIcon({
  className: '',
  html: '<div class="pin" style="background:#2563EB"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="#fff" stroke="none"/></svg></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 30],
});
