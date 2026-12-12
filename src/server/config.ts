// Configuración leída de variables de entorno (process.env en Node/Vercel, env en Cloudflare).

export interface PublicConfig {
  appName: string;
  regionName: string;
  officialAlertsName: string;
  officialAlertsUrl: string;
  emergencyPhone: string;
  turnstileSiteKey: string;
  tileUrl: string;
  tileAttribution: string;
  defaultLat: number | null;
  defaultLng: number | null;
  defaultZoom: number;
}

export interface AppConfig {
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
  pbkdf2Iterations: number;
  turnstileSecret: string;
  public: PublicConfig;
}

type EnvLike = Record<string, unknown>;

const str = (env: EnvLike, key: string, fallback = ''): string => {
  const v = env[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : fallback;
};

const num = (env: EnvLike, key: string, fallback: number | null): number | null => {
  const v = str(env, key);
  if (!v) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function configFromEnv(env: EnvLike): AppConfig {
  return {
    jwtSecret: str(env, 'JWT_SECRET'),
    adminEmail: str(env, 'ADMIN_EMAIL').toLowerCase(),
    adminPassword: str(env, 'ADMIN_PASSWORD'),
    // Cloudflare Workers admite como máximo 100 000 iteraciones de PBKDF2.
    pbkdf2Iterations: Math.min(100_000, Math.max(10_000, num(env, 'PBKDF2_ITERATIONS', 100_000) ?? 100_000)),
    turnstileSecret: str(env, 'TURNSTILE_SECRET'),
    public: {
      appName: str(env, 'APP_NAME', 'Alertas Lluvias'),
      regionName: str(env, 'REGION_NAME'),
      officialAlertsName: str(env, 'OFFICIAL_ALERTS_NAME', 'INAMHI y la Secretaría de Gestión de Riesgos'),
      officialAlertsUrl: str(env, 'OFFICIAL_ALERTS_URL', 'https://www.inamhi.gob.ec'),
      emergencyPhone: str(env, 'EMERGENCY_PHONE', '911'),
      turnstileSiteKey: str(env, 'TURNSTILE_SITE_KEY'),
      tileUrl: str(env, 'MAP_TILE_URL', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
      tileAttribution: str(
        env,
        'MAP_TILE_ATTRIBUTION',
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      ),
      defaultLat: num(env, 'DEFAULT_LAT', null),
      defaultLng: num(env, 'DEFAULT_LNG', null),
      defaultZoom: num(env, 'DEFAULT_ZOOM', 12) ?? 12,
    },
  };
}
