// Junta el pronóstico y las alertas de los coordinadores para la ubicación actual.
import type { RainLevel, RainSummary } from '../../src/shared/alertLevels';
import { LEVEL_ORDER } from '../../src/shared/alertLevels';
import type { AlertItem } from './api';
import { loadAlerts } from './components';
import { state } from './state';
import { alertsNear, effectiveLevel, getForecast, rainSummary, type Forecast } from './weather';
import { checkAndNotify } from './notify';

export interface RainContext {
  forecast: Forecast | null;
  stale: boolean;
  summary: RainSummary | null;
  forecastError: string | null;
  alerts: AlertItem[];
  alertsError: string | null;
  level: RainLevel | null;
  raisedByAlert: boolean;
}

export async function loadRainContext(force = false): Promise<RainContext> {
  const loc = state.location;
  const [wx, al] = await Promise.allSettled([
    loc ? getForecast(loc.lat, loc.lng, { force }) : Promise.reject(new Error('sin ubicación')),
    loadAlerts(force),
  ]);
  const forecast = wx.status === 'fulfilled' ? wx.value.data : null;
  const summary = forecast ? rainSummary(forecast) : null;
  const allAlerts = al.status === 'fulfilled' ? al.value : [];
  const alerts = alertsNear(allAlerts, loc?.lat, loc?.lng).sort(
    (a, b) => Number(b.kind === 'lluvia') - Number(a.kind === 'lluvia') || b.created_at.localeCompare(a.created_at),
  );
  const level = effectiveLevel(summary?.level ?? null, alerts);
  const ctx: RainContext = {
    forecast,
    stale: wx.status === 'fulfilled' ? wx.value.stale : false,
    summary,
    forecastError:
      wx.status === 'rejected' && loc ? 'No pudimos obtener el pronóstico. Revisa tu conexión e inténtalo de nuevo.' : null,
    alerts,
    alertsError: al.status === 'rejected' ? (al.reason as Error).message : null,
    level,
    raisedByAlert: !!(level && summary && LEVEL_ORDER[level] > LEVEL_ORDER[summary.level]),
  };
  if (loc) checkAndNotify(level, loc.name, alerts.filter((a) => a.kind === 'ayuda'));
  return ctx;
}
