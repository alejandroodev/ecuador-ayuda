// Mapas con Leaflet + OpenStreetMap. Se carga solo en las pantallas que lo usan.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { state } from './state';
import { icon, POINT_ICON } from './icons';

export { L };

/** Centro inicial: ubicación del visitante, la configurada o Ecuador entero. */
export function initialView(): { center: [number, number]; zoom: number } {
  const loc = state.location;
  if (loc) return { center: [loc.lat, loc.lng], zoom: 11 };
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

/** Necesidad: círculo con el color de su urgencia (o verde si ya está cubierta). */
export function needMarker(lat: number, lng: number, urgency: string, covered: boolean, approx: boolean, title: string) {
  const cls = covered ? 'mk-covered' : `mk-urg-${urgency}`;
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="mk mk-need ${cls}${approx ? ' mk-approx' : ''}">${covered ? icon('check').__html : ''}</div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      popupAnchor: [0, -10],
    }),
  });
}

/** Donación disponible: cuadrado azul con un corazón. */
export function donationMarker(lat: number, lng: number, approx: boolean, title: string) {
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="mk mk-donation${approx ? ' mk-approx' : ''}">${icon('heart').__html}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -12],
    }),
  });
}

/** Entrega en camino (zona aproximada del destino). */
export function transitMarker(lat: number, lng: number) {
  return L.marker([lat, lng], {
    title: 'Entrega en camino',
    icon: L.divIcon({ className: '', html: `<div class="mk mk-transit">${icon('truck').__html}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
  });
}

/** Llamado (minga, manos, reparto): píldora magenta con el ícono del tipo. */
export function callMarker(lat: number, lng: number, iconName: string, title: string) {
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="mk mk-call">${icon(iconName).__html}</div>`,
      iconSize: [32, 22],
      iconAnchor: [16, 11],
      popupAnchor: [0, -11],
    }),
  });
}

/** Ya se entregó ayuda aquí: rombo con una caja. */
export function givenMarker(lat: number, lng: number, approx: boolean, title: string) {
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="mk mk-given${approx ? ' mk-approx' : ''}">${icon('box').__html}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      popupAnchor: [0, -12],
    }),
  });
}

/** Centro de acopio, albergue, reparto o salud: pin con su ícono. */
export function pointMarker(type: string, lat: number, lng: number, title: string) {
  return L.marker([lat, lng], {
    title,
    icon: L.divIcon({
      className: '',
      html: `<div class="pin">${icon(POINT_ICON[type] ?? 'pin').__html}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -28],
    }),
  });
}

export function clusterMarker(lat: number, lng: number, count: number, kind: string) {
  const size = count < 10 ? 30 : count < 100 ? 36 : 42;
  return L.marker([lat, lng], {
    title: `${count} en esta zona. Acerca el mapa para verlas.`,
    icon: L.divIcon({
      className: '',
      html: `<div class="mk-cluster mk-cluster-${kind}" style="width:${size}px;height:${size}px">${count}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    }),
  });
}

/** Agrupa puntos cercanos según el zoom (rejilla simple, sin dependencias). */
export function gridCluster<T extends { lat: number; lng: number }>(items: T[], zoom: number): { lat: number; lng: number; items: T[] }[] {
  if (zoom >= 13) return items.map((it) => ({ lat: it.lat, lng: it.lng, items: [it] }));
  const cell = 80 / 2 ** zoom;
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const key = `${Math.floor(it.lat / cell)}:${Math.floor(it.lng / cell)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(it);
  }
  return [...groups.values()].map((g) => ({
    lat: g.reduce((s, x) => s + x.lat, 0) / g.length,
    lng: g.reduce((s, x) => s + x.lng, 0) / g.length,
    items: g,
  }));
}

/**
 * Selector de ubicación: toca el mapa para marcar el punto.
 * Devuelve funciones para fijar el valor y cerrar el mapa.
 */
export function locationPicker(
  el: HTMLElement,
  initial: { lat: number; lng: number } | null,
  onChange: (p: { lat: number; lng: number }) => void,
  center: { lat: number; lng: number; zoom: number } | null = null,
) {
  const map = createMap(
    el,
    initial ? { center: [initial.lat, initial.lng], zoom: 15 } : center ? { center: [center.lat, center.lng], zoom: center.zoom } : {},
  );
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
  html: '<div class="pin pin-pick"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="#fff" stroke="none"/></svg></div>',
  iconSize: [30, 30],
  iconAnchor: [15, 30],
});
