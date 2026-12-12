import { describe, expect, it } from 'vitest';
import { currentHourIndex, levelFor, maxLevel, summarizeRain } from '../src/shared/alertLevels.js';
import { haversineKm, roundCoord, formatDistance } from '../src/shared/geo.js';
import { toPgPlaceholders } from '../src/server/db/postgres.js';

describe('levelFor', () => {
  it('aplica los umbrales de acumulado en 24 h', () => {
    expect(levelFor(0, 0)).toBe('verde');
    expect(levelFor(9.9, 0)).toBe('verde');
    expect(levelFor(10, 0)).toBe('amarillo');
    expect(levelFor(30, 0)).toBe('naranja');
    expect(levelFor(60, 0)).toBe('rojo');
  });
  it('aplica los umbrales de intensidad horaria', () => {
    expect(levelFor(5, 5)).toBe('amarillo');
    expect(levelFor(12, 10)).toBe('naranja');
    expect(levelFor(20, 20)).toBe('rojo');
  });
  it('maxLevel devuelve el más grave', () => {
    expect(maxLevel('amarillo', 'rojo')).toBe('rojo');
    expect(maxLevel('naranja', 'verde')).toBe('naranja');
  });
});

describe('summarizeRain', () => {
  const t0 = 1_800_000_000; // en punto
  const time = Array.from({ length: 48 }, (_, i) => t0 + i * 3600);
  it('empieza en la hora en curso y suma 24 h', () => {
    const precipitation = time.map((_, i) => (i === 0 ? 100 : i < 24 ? 1 : 50));
    // Ya pasaron 30 min de la hora 1: la hora 0 no cuenta, las horas 1..24 sí.
    const s = summarizeRain({ time, precipitation }, t0 + 3600 + 1800);
    expect(currentHourIndex(time, t0 + 3600 + 1800)).toBe(1);
    expect(s.hours).toBe(24);
    expect(s.sum).toBe(23 + 50); // 23 h de 1 mm + la hora 24 con 50 mm
    expect(s.level).toBe('rojo');
    expect(s.firstRainAt).toBe(t0 + 3600);
  });
  it('trata los valores nulos como 0 y calcula la probabilidad máxima', () => {
    const s = summarizeRain(
      { time, precipitation: time.map(() => null), precipitation_probability: time.map((_, i) => (i === 3 ? 80 : 10)) },
      t0,
    );
    expect(s.sum).toBe(0);
    expect(s.level).toBe('verde');
    expect(s.maxProbability).toBe(80);
    expect(s.firstRainAt).toBeNull();
  });
});

describe('geo', () => {
  it('calcula distancias conocidas', () => {
    // Lima – Piura ≈ 860 km
    const d = haversineKm(-12.0464, -77.0428, -5.1945, -80.6328);
    expect(d).toBeGreaterThan(820);
    expect(d).toBeLessThan(900);
    expect(haversineKm(1, 1, 1, 1)).toBe(0);
  });
  it('redondea coordenadas', () => {
    expect(roundCoord(-5.123456)).toBe(-5.12);
    expect(roundCoord(null)).toBeNull();
  });
  it('formatea distancias', () => {
    expect(formatDistance(0.35)).toBe('350 m');
    expect(formatDistance(2.46)).toBe('2,5 km');
    expect(formatDistance(42.2)).toBe('42 km');
  });
});

describe('toPgPlaceholders', () => {
  it('numera los ? fuera de comillas', () => {
    expect(toPgPlaceholders("SELECT * FROM t WHERE a = ? AND b = '?' AND c = ?")).toBe(
      "SELECT * FROM t WHERE a = $1 AND b = '?' AND c = $2",
    );
  });
});
