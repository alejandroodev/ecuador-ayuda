// Cálculo del nivel de alerta por lluvia a partir del pronóstico horario.
// Los umbrales son genéricos: ajústalos a tu región en DEFAULT_THRESHOLDS.

export const RAIN_LEVELS = ['verde', 'amarillo', 'naranja', 'rojo'] as const;
export type RainLevel = (typeof RAIN_LEVELS)[number];

export const LEVEL_ORDER: Record<RainLevel, number> = { verde: 0, amarillo: 1, naranja: 2, rojo: 3 };

export interface LevelThreshold {
  /** Lluvia acumulada en las próximas 24 h (mm) a partir de la cual se activa el nivel. */
  sum24: number;
  /** Intensidad máxima en una hora (mm/h) a partir de la cual se activa el nivel. */
  hourly: number;
}

export type Thresholds = Record<Exclude<RainLevel, 'verde'>, LevelThreshold>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  amarillo: { sum24: 10, hourly: 5 },
  naranja: { sum24: 30, hourly: 10 },
  rojo: { sum24: 60, hourly: 20 },
};

export function levelFor(sum24: number, maxHourly: number, t: Thresholds = DEFAULT_THRESHOLDS): RainLevel {
  if (sum24 >= t.rojo.sum24 || maxHourly >= t.rojo.hourly) return 'rojo';
  if (sum24 >= t.naranja.sum24 || maxHourly >= t.naranja.hourly) return 'naranja';
  if (sum24 >= t.amarillo.sum24 || maxHourly >= t.amarillo.hourly) return 'amarillo';
  return 'verde';
}

export function maxLevel(a: RainLevel, b: RainLevel): RainLevel {
  return LEVEL_ORDER[a] >= LEVEL_ORDER[b] ? a : b;
}

export function isRainLevel(value: string): value is RainLevel {
  return (RAIN_LEVELS as readonly string[]).includes(value);
}

export interface HourlySeries {
  /** Horas en segundos Unix (UTC). */
  time: number[];
  precipitation: (number | null)[];
  precipitation_probability?: (number | null)[];
}

export interface RainSummary {
  level: RainLevel;
  /** mm acumulados en la ventana. */
  sum: number;
  /** mm en la hora más lluviosa de la ventana. */
  maxHourly: number;
  maxHourlyAt: number | null;
  maxProbability: number | null;
  /** Primera hora con lluvia de 1 mm o más. */
  firstRainAt: number | null;
  hours: number;
}

/** Índice de la hora en curso: la última hora que ya empezó. */
export function currentHourIndex(time: number[], nowSec: number): number {
  let idx = 0;
  for (let i = 0; i < time.length; i++) {
    if (time[i] <= nowSec) idx = i;
    else break;
  }
  return idx;
}

export function summarizeRain(
  hourly: HourlySeries,
  nowSec: number,
  hours = 24,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): RainSummary {
  const start = currentHourIndex(hourly.time, nowSec);
  const end = Math.min(hourly.time.length, start + hours);
  let sum = 0;
  let maxHourly = 0;
  let maxHourlyAt: number | null = null;
  let maxProbability: number | null = null;
  let firstRainAt: number | null = null;
  for (let i = start; i < end; i++) {
    const p = hourly.precipitation[i] ?? 0;
    sum += p;
    if (p > maxHourly) {
      maxHourly = p;
      maxHourlyAt = hourly.time[i];
    }
    if (firstRainAt === null && p >= 1) firstRainAt = hourly.time[i];
    const prob = hourly.precipitation_probability?.[i];
    if (prob !== null && prob !== undefined && (maxProbability === null || prob > maxProbability)) maxProbability = prob;
  }
  sum = Math.round(sum * 10) / 10;
  return {
    level: levelFor(sum, maxHourly, thresholds),
    sum,
    maxHourly: Math.round(maxHourly * 10) / 10,
    maxHourlyAt,
    maxProbability,
    firstRainAt,
    hours: end - start,
  };
}

export interface LevelInfo {
  label: string;
  title: string;
  advice: string[];
}

export const LEVEL_INFO: Record<RainLevel, LevelInfo> = {
  verde: {
    label: 'Verde',
    title: 'Sin lluvias fuertes previstas',
    advice: [
      'Mantente informado por los canales oficiales.',
      'Ten lista una mochila de emergencia con agua, linterna, botiquín y documentos.',
    ],
  },
  amarillo: {
    label: 'Amarilla',
    title: 'Lluvia moderada: mantente atento',
    advice: [
      'Limpia canaletas, techos y desagües.',
      'No cruces ríos, quebradas ni canales crecidos.',
      'Ten a mano linterna, agua y tus documentos en una bolsa.',
    ],
  },
  naranja: {
    label: 'Naranja',
    title: 'Lluvia fuerte: prepárate',
    advice: [
      'Prepara la mochila de emergencia y acuerda con tu familia un punto de encuentro.',
      'Identifica el albergue o la zona segura más cercana.',
      'Aléjate de laderas, cauces de ríos y zonas con riesgo de deslizamiento.',
      'Sube a lugares altos los objetos de valor y los alimentos.',
    ],
  },
  rojo: {
    label: 'Roja',
    title: 'Lluvia intensa: riesgo alto',
    advice: [
      'Si vives cerca de ríos, quebradas o laderas, ve a una zona segura cuando lo indiquen las autoridades.',
      'No cruces calles inundadas, ni a pie ni en vehículo.',
      'Corta la electricidad si el agua entra en tu vivienda.',
      'Si estás en peligro, llama a emergencias.',
    ],
  },
};
