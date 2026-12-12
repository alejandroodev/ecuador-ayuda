// Pronóstico de Open-Meteo (gratis, sin clave) para la ubicación del visitante, con caché local.
import {
  currentHourIndex,
  summarizeRain,
  maxLevel,
  isRainLevel,
  type RainLevel,
  type RainSummary,
} from '../../src/shared/alertLevels';
import { haversineKm } from '../../src/shared/geo';
import type { AlertItem } from './api';

export interface Forecast {
  lat: number;
  lng: number;
  fetchedAt: number;
  timezone: string;
  current: { time: number; temperature_2m: number; weather_code: number; is_day: number; precipitation: number };
  hourly: {
    time: number[];
    temperature_2m: number[];
    precipitation: (number | null)[];
    precipitation_probability: (number | null)[];
    weather_code: number[];
    is_day: number[];
  };
  daily: {
    time: number[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_sum: (number | null)[];
    precipitation_probability_max: (number | null)[];
  };
}

const TTL = 20 * 60 * 1000;
const cacheKey = (lat: number, lng: number) => `al.wx.${lat.toFixed(2)},${lng.toFixed(2)}`;

export async function getForecast(
  lat: number,
  lng: number,
  { force = false } = {},
): Promise<{ data: Forecast; stale: boolean }> {
  const key = cacheKey(lat, lng);
  let cached: Forecast | null = null;
  try {
    cached = JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    cached = null;
  }
  if (cached && !force && Date.now() - cached.fetchedAt < TTL) return { data: cached, stale: false };

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: 'temperature_2m,weather_code,is_day,precipitation',
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '7',
  });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const d = (await res.json()) as Omit<Forecast, 'lat' | 'lng' | 'fetchedAt'>;
    const data: Forecast = { ...d, lat, lng, fetchedAt: Date.now() };
    localStorage.setItem(key, JSON.stringify(data));
    return { data, stale: false };
  } catch (err) {
    if (cached) return { data: cached, stale: true };
    throw err;
  }
}

export function currentIndex(f: Forecast): number {
  return currentHourIndex(f.hourly.time, Math.floor(Date.now() / 1000));
}

export function rainSummary(f: Forecast, hours = 24): RainSummary {
  return summarizeRain(f.hourly, Math.floor(Date.now() / 1000), hours);
}

/** Alertas que aplican a una ubicación: sin coordenadas (generales) o dentro de su radio. */
export function alertsNear(alerts: AlertItem[], lat: number | undefined, lng: number | undefined): AlertItem[] {
  return alerts.filter((a) => {
    if (a.lat === null || a.lng === null) return true;
    if (lat === undefined || lng === undefined) return true;
    return haversineKm(lat, lng, a.lat, a.lng) <= (a.radius_km ?? 15);
  });
}

/** Nivel final: el pronóstico o una alerta de los coordinadores, el que sea más grave. */
export function effectiveLevel(forecastLevel: RainLevel | null, alerts: AlertItem[]): RainLevel | null {
  let level = forecastLevel;
  for (const a of alerts) {
    if (a.kind === 'lluvia' && isRainLevel(a.level)) level = level ? maxLevel(level, a.level) : a.level;
  }
  return level;
}

export interface CodeInfo {
  label: string;
  kind: 'clear' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'heavy' | 'storm' | 'snow';
}

export function describeCode(code: number): CodeInfo {
  if (code === 0) return { label: 'Despejado', kind: 'clear' };
  if (code === 1) return { label: 'Mayormente despejado', kind: 'clear' };
  if (code === 2) return { label: 'Parcialmente nublado', kind: 'partly' };
  if (code === 3) return { label: 'Nublado', kind: 'cloud' };
  if (code === 45 || code === 48) return { label: 'Neblina', kind: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'Llovizna', kind: 'drizzle' };
  if (code === 61) return { label: 'Lluvia ligera', kind: 'rain' };
  if (code === 63) return { label: 'Lluvia moderada', kind: 'rain' };
  if (code === 65) return { label: 'Lluvia fuerte', kind: 'heavy' };
  if (code === 66 || code === 67) return { label: 'Lluvia helada', kind: 'rain' };
  if (code >= 71 && code <= 77) return { label: 'Nieve', kind: 'snow' };
  if (code === 80) return { label: 'Chubascos ligeros', kind: 'rain' };
  if (code === 81) return { label: 'Chubascos', kind: 'rain' };
  if (code === 82) return { label: 'Aguaceros fuertes', kind: 'heavy' };
  if (code === 85 || code === 86) return { label: 'Nieve', kind: 'snow' };
  if (code === 95) return { label: 'Tormenta eléctrica', kind: 'storm' };
  if (code === 96 || code === 99) return { label: 'Tormenta con granizo', kind: 'storm' };
  return { label: 'Sin datos', kind: 'cloud' };
}

/** Índice de la escala de intensidad (0 a 5) para una hora de lluvia en mm. */
export function rainStep(mm: number | null): number {
  const v = mm ?? 0;
  if (v < 0.1) return 0;
  if (v < 1) return 1;
  if (v < 2.5) return 2;
  if (v < 5) return 3;
  if (v < 10) return 4;
  return 5;
}
