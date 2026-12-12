# Ecuador Ayuda

**Coordinación de ayuda humanitaria en Ecuador.** Una página para la temporada de lluvias que une a quien necesita ayuda, a quien puede donar y a quien coordina las entregas:

- **Peligro de lluvia en tu zona**: nivel verde, amarillo, naranja o rojo según el pronóstico de las próximas 24 horas en la ubicación de cada visitante (GPS o búsqueda de ciudad), con recomendaciones de qué hacer.
- **Avisos de los coordinadores**: alertas de lluvia o avisos de ayuda para una zona. Si son más graves que el pronóstico, suben el nivel.
- **Pedidos de ayuda**: las familias publican lo que necesitan. En público nunca se muestran nombres, teléfonos ni la ubicación exacta.
- **Donaciones**: quien quiere ayudar ofrece lo que tiene, para un pedido concreto o en general.
- **Entregas con seguimiento**: el coordinador une un pedido con una donación y se genera un código (`ENT-XXXXXX`) para seguir la entrega sin datos personales.
- **Mapa**: centros de acopio, albergues, puntos de reparto y de salud, y los pedidos en una zona aproximada.
- **Panel de coordinación**: verificar pedidos y donaciones, gestionar entregas, puntos, alertas y cuentas.

Se instala como app en el celular (PWA) y muestra los últimos datos guardados cuando no hay señal.

> El pronóstico es automático ([Open-Meteo](https://open-meteo.com)) y **no reemplaza los avisos oficiales** del INAMHI y la Secretaría de Gestión de Riesgos. La página lo dice en todas las pantallas.

## Requisitos

- Node.js 22.13 o superior (probado con Node 26).
- Para desplegar: una cuenta de Cloudflare, **o** de Vercel y Supabase, **o** una máquina propia (con Node o Docker).

## Probar en tu computadora

```bash
npm install
cp .env.example .env      # en Windows: copy .env.example .env
```

Completa en `.env` al menos `JWT_SECRET` (una cadena larga y aleatoria), `ADMIN_EMAIL` y `ADMIN_PASSWORD`. Después:

```bash
npm run dev               # página con recarga automática en http://localhost:5173
```

o, para probar lo mismo que se publica:

```bash
npm run build
npm start                 # http://localhost:8787
```

Sin `DATABASE_URL`, los datos se guardan en SQLite (`data/alertas.db`).

**Primer acceso**: entra a *Acceso coordinadores* (al pie de la página, o `#/panel`) con `ADMIN_EMAIL` y `ADMIN_PASSWORD`. La primera vez se crea la cuenta de administración; después puedes crear cuentas de coordinador desde la pestaña *Usuarios*. Cambia la contraseña inicial y, si quieres, borra `ADMIN_PASSWORD` del entorno: ya no se usa cuando existe algún usuario.

### Pruebas

```bash
npm test          # API completa contra SQLite y contra Postgres (PGlite), niveles de lluvia y distancias
npm run typecheck
```

## Desplegar en Cloudflare (Workers + D1)

Todo corre en Cloudflare: la página, la API y la base de datos D1. El plan gratuito alcanza para empezar.

1. Inicia sesión: `npx wrangler login`
2. Crea la base de datos:
   ```bash
   npx wrangler d1 create ecuador-ayuda
   ```
   Copia el `database_id` que aparece y pégalo en `wrangler.toml` (reemplaza `00000000-…`).
3. Crea las tablas: `npm run cf:migrate`
4. Guarda los secretos (te pedirá cada valor):
   ```bash
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put ADMIN_EMAIL
   npx wrangler secret put ADMIN_PASSWORD
   ```
5. Revisa los valores públicos en la sección `[vars]` de `wrangler.toml` (nombre de la zona, fuente oficial, teléfono de emergencias).
6. Publica: `npm run deploy:cf`

Para actualizar después: `npm run deploy:cf` (y `npm run cf:migrate` si hay migraciones nuevas).

Para probarlo en tu computadora con el mismo entorno de Cloudflare: crea `.dev.vars` con `JWT_SECRET`, `ADMIN_EMAIL` y `ADMIN_PASSWORD`, y ejecuta `npm run cf:migrate:local` y `npm run cf:dev`. En Windows, el emulador local de Cloudflare necesita el [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). Para publicar no hace falta.

## Desplegar en Vercel + Supabase

La página y la API van en Vercel; los datos, en Postgres de Supabase.

1. En [Supabase](https://supabase.com), crea un proyecto. En *Project Settings → Database → Connection string*, copia la cadena del **Transaction pooler** (puerto **6543**).
2. Crea las tablas, de una de estas dos formas:
   - En el **SQL Editor** de Supabase, pega y ejecuta el contenido de `migrations/postgres/0001_init.sql`.
   - O desde tu computadora: pon `DATABASE_URL=...` en `.env` y ejecuta `npm run migrate:pg`.

   Las tablas tienen Row Level Security activado y sin políticas: solo la API (con la cadena de conexión) puede leerlas. La clave pública de Supabase no da acceso a los datos.
3. En [Vercel](https://vercel.com), importa el repositorio. `vercel.json` ya indica cómo compilar.
4. En *Settings → Environment Variables*, define:
   - `DATABASE_URL`: la cadena del paso 1
   - `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
   - opcionales: `REGION_NAME`, `OFFICIAL_ALERTS_NAME`, `OFFICIAL_ALERTS_URL`, `EMERGENCY_PHONE`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`
5. Publica (*Deploy*). Cada cambio en la rama principal se publica solo.

## Máquina propia

### Con Node

```bash
npm ci
npm run build
npm start
```

Usa SQLite en `data/alertas.db` (haz copia de esa carpeta). Si defines `DATABASE_URL`, usa Postgres. Las migraciones se aplican solas al arrancar. Pon un proxy con HTTPS delante (Caddy, Nginx): el GPS del navegador y la instalación como app solo funcionan con HTTPS.

### Con Docker

```bash
docker compose up -d --build
```

Lee la configuración de `.env` y guarda la base de datos en el volumen `datos`.

## Configuración

| Variable | Para qué |
|---|---|
| `JWT_SECRET` | Firma las sesiones. Obligatoria. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Primera cuenta de administración (solo si aún no hay usuarios). |
| `DATABASE_URL` | Postgres/Supabase. Sin ella (máquina propia) se usa SQLite. |
| `SQLITE_PATH` | Archivo SQLite (por defecto `data/alertas.db`). |
| `REGION_NAME` | Nombre de tu zona. |
| `OFFICIAL_ALERTS_NAME`, `OFFICIAL_ALERTS_URL` | Fuente oficial que la página recomienda seguir (por defecto INAMHI y SGR). |
| `EMERGENCY_PHONE` | Teléfono de emergencias (por defecto 911). |
| `DEFAULT_LAT`, `DEFAULT_LNG`, `DEFAULT_ZOOM` | Centro del mapa si el visitante no comparte su ubicación. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Anti-spam opcional de [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/) en los formularios públicos (funciona en cualquier hosting). |
| `MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION` | Otro proveedor de mapas, si hace falta. |
| `PBKDF2_ITERATIONS` | Costo del cifrado de contraseñas (máximo 100 000 por el límite de Cloudflare). |

## Niveles de lluvia

Se calculan con la lluvia prevista para las próximas 24 horas y la hora más intensa:

| Nivel | Acumulado 24 h | o intensidad máxima |
|---|---|---|
| Verde | menos de 10 mm | menos de 5 mm/h |
| Amarillo | 10 mm o más | 5 mm/h o más |
| Naranja | 30 mm o más | 10 mm/h o más |
| Rojo | 60 mm o más | 20 mm/h o más |

Los umbrales están en `src/shared/alertLevels.ts`. Ajústalos con el criterio de quien coordine en tu zona.

## Privacidad y seguridad

- La ubicación del visitante se queda en su teléfono; el pronóstico se pide directo a Open-Meteo.
- La API pública nunca entrega nombres ni teléfonos, y redondea las coordenadas a unos 1 km. Solo los coordinadores ven los contactos.
- Los formularios públicos tienen límite de envíos por hora, un campo trampa contra bots y Turnstile opcional.
- Sesiones con cookie HttpOnly y protección CSRF; contraseñas con PBKDF2-SHA256.
- El seguimiento de entregas por código no muestra datos personales.

## Estructura

```
src/server/        API (Hono): rutas, autenticación, privacidad, base de datos (D1, Postgres, SQLite)
src/entries/       Punto de entrada para Cloudflare y para Node; api/index.ts es el de Vercel
src/shared/        Niveles de lluvia, categorías y textos compartidos
migrations/        SQL para SQLite/D1 y para Postgres
web/               La página (TypeScript sin framework, Vite, Leaflet)
tests/             Pruebas (Vitest)
```
