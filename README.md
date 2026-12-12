<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/readme-vertical-oscuro.png">
    <img src="brand/readme-vertical.png" alt="Ecuador Ayuda" width="180">
  </picture>
</h1>

**Coordinación de ayuda humanitaria en Ecuador.** Una plataforma para que la ayuda llegue a quien la necesita, sin duplicar ni prometer de más:

- **Necesidades y donaciones con productos y cantidades**: agua, alimentos, salud, higiene, abrigo, alojamiento, transporte… del catálogo o escritos a mano, con provincia, cantón, parroquia y una zona aproximada en el mapa.
- **Publicar sin cuenta**: quien publica recibe un **enlace de gestión** secreto (se guarda en su teléfono y puede enviárselo por WhatsApp). Con una cuenta, además tiene historial, mensajes y paneles.
- **Coincidencias**: cada necesidad muestra las donaciones compatibles (producto, cantidad, distancia, urgencia, fechas) y al revés.
- **Compromisos honestos**: ofrecer, aceptar o rechazar por producto; comprometido no es entregado, y nunca se compromete más de lo disponible (también con dos ofertas a la vez).
- **Entregas con seguimiento**: en uno o varios viajes, con recepción parcial, evidencias privadas, voluntariado que se ofrece a trasladar y un código público (`ENT-XXXXXX`) sin datos personales.
- **Mapa**: necesidades por urgencia, cubiertas, donaciones, entregas en tránsito y centros de acopio, con filtros y vista de lista.
- **Organizaciones** con su equipo, **centros de acopio**, **voluntariado**, **mensajes**, **avisos** y **estadísticas públicas** (solo cuenta lo que quien recibe confirmó).
- **Verificación y moderación**: nadie verifica lo suyo; denuncias; historial de cada acción; administración de cuentas y catálogo.

Se instala como app en el celular (PWA) y muestra los últimos datos públicos guardados cuando no hay señal.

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

Sin `DATABASE_URL`, los datos se guardan en SQLite (`data/alertas.db`) y las fotos en `data/uploads`.

**Primer acceso del equipo**: entra con *Acceso del equipo* (al pie de la página) usando `ADMIN_EMAIL` y `ADMIN_PASSWORD`. Mientras no exista ninguna cuenta de administración, ese primer ingreso la crea. Después, desde *Coordinación → Cuentas*, puedes dar el rol de verificación o administración a otras cuentas. Cambia la contraseña inicial y, si quieres, borra `ADMIN_PASSWORD` del entorno.

No hay envío de correos: si alguien olvida su contraseña, la administración puede ponerle una nueva desde *Coordinación → Cuentas*.

### Pruebas

```bash
npm test          # API completa contra SQLite y contra Postgres (PGlite)
npm run typecheck
```

## Desplegar en Cloudflare (Workers + D1 + R2)

Todo corre en Cloudflare: la página, la API, la base de datos D1 y, si quieres fotos, el almacén R2. El plan gratuito alcanza para empezar.

1. Inicia sesión: `npx wrangler login`
2. Crea la base de datos:
   ```bash
   npx wrangler d1 create ecuador-ayuda
   ```
   Copia el `database_id` que aparece y pégalo en `wrangler.toml` (reemplaza `00000000-…`).
3. Crea las tablas: `npm run cf:migrate`
4. Fotos (opcional): crea el almacén y quita el `#` de la sección `[[r2_buckets]]` de `wrangler.toml`:
   ```bash
   npx wrangler r2 bucket create ecuador-ayuda-archivos
   ```
   Sin R2 todo funciona igual, solo que sin fotos.
5. Guarda los secretos (te pedirá cada valor):
   ```bash
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put ADMIN_EMAIL
   npx wrangler secret put ADMIN_PASSWORD
   ```
6. Revisa los valores públicos en la sección `[vars]` de `wrangler.toml`.
7. Publica: `npm run deploy:cf`

Para actualizar después: `npm run deploy:cf` (y `npm run cf:migrate` si hay migraciones nuevas).

Para probarlo en tu computadora con el mismo entorno de Cloudflare: crea `.dev.vars` con `JWT_SECRET`, `ADMIN_EMAIL` y `ADMIN_PASSWORD`, y ejecuta `npm run cf:migrate:local` y `npm run cf:dev`. En Windows, el emulador local de Cloudflare necesita el [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). Para publicar no hace falta.

## Desplegar en Vercel + Supabase

La página y la API van en Vercel; los datos, en Postgres de Supabase, y las fotos, en Supabase Storage.

1. En [Supabase](https://supabase.com), crea un proyecto. En *Project Settings → Database → Connection string*, copia la cadena del **Transaction pooler** (puerto **6543**).
2. Crea las tablas, de una de estas dos formas:
   - En el **SQL Editor** de Supabase, pega y ejecuta, en orden, cada archivo de `migrations/postgres/` (`0001_init.sql`, `0002_catalog.sql`, `0003_thumbnails.sql`…). Todos se pueden repetir sin daño.
   - O desde tu computadora: pon `DATABASE_URL=...` en `.env` y ejecuta `npm run migrate:pg`.

   Las tablas tienen Row Level Security activado y sin políticas: solo la API (con la cadena de conexión) puede leerlas. La clave pública de Supabase no da acceso a los datos.
3. Fotos (opcional): en *Project Settings → API* copia la **Project URL** y la clave **service_role**. La API crea sola un bucket **privado** (`evidencias` por defecto) la primera vez que alguien sube una foto. La clave service_role es secreta: va solo en Vercel, nunca en la página.
4. En [Vercel](https://vercel.com), importa el repositorio. `vercel.json` ya indica cómo compilar.
5. En *Settings → Environment Variables*, define:
   - `DATABASE_URL`: la cadena del paso 1
   - `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
   - para fotos: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y, si quieres otro nombre, `SUPABASE_BUCKET`
   - opcionales: `EMERGENCY_PHONE`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `DEFAULT_LAT`, `DEFAULT_LNG`, `DEFAULT_ZOOM`
6. Publica (*Deploy*). Cada cambio en la rama principal se publica solo.

## Máquina propia

### Con Node

```bash
npm ci
npm run build
npm start
```

Usa SQLite en `data/alertas.db` y guarda las fotos en `data/uploads` (cámbialo con `UPLOADS_DIR`). Si defines `DATABASE_URL`, usa Postgres. Las migraciones se aplican solas al arrancar. Pon un proxy con HTTPS delante (Caddy, Nginx): el GPS del navegador y la instalación como app solo funcionan con HTTPS.

### Con Docker

```bash
docker compose up -d --build
```

Lee la configuración de `.env` y guarda la base de datos y las fotos en el volumen `datos`.

## Copias de seguridad

- **Máquina propia**: copia la carpeta `data/` completa (base SQLite y fotos). Con SQLite en uso, primero `sqlite3 data/alertas.db ".backup data/respaldo.db"` o detén el servidor un momento.
- **Cloudflare**: `npx wrangler d1 export ecuador-ayuda --remote --output respaldo.sql`. Las fotos de R2 se pueden copiar con `rclone` o desde el panel.
- **Supabase**: los planes de pago hacen copias diarias; en el gratuito, `pg_dump` con la cadena de conexión directa (puerto 5432). Las fotos están en Storage.

## Configuración

| Variable | Para qué |
|---|---|
| `JWT_SECRET` | Firma las sesiones. Obligatoria. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Primera cuenta de administración (solo mientras no exista ninguna). |
| `DATABASE_URL` | Postgres/Supabase. Sin ella (máquina propia) se usa SQLite. |
| `SQLITE_PATH` | Archivo SQLite (por defecto `data/alertas.db`). |
| `UPLOADS_DIR` | Carpeta de fotos en máquina propia (por defecto `data/uploads`). |
| `FILES` | (Cloudflare) binding de R2 para las fotos, en `wrangler.toml`. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | (Vercel) fotos en Supabase Storage. Sin ellas no se pueden subir fotos. |
| `APP_NAME` | Nombre que muestra la página (por defecto "Ecuador Ayuda"). |
| `EMERGENCY_PHONE` | Teléfono de emergencias (por defecto 911). |
| `DEFAULT_LAT`, `DEFAULT_LNG`, `DEFAULT_ZOOM` | Centro del mapa si el visitante no comparte su ubicación (por defecto, todo Ecuador). |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Anti-spam opcional de [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/) en los formularios públicos (funciona en cualquier hosting). |
| `MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION` | Otro proveedor de mapas, si hace falta. |
| `PBKDF2_ITERATIONS` | Costo del cifrado de contraseñas (máximo 100 000 por el límite de Cloudflare). |

## Privacidad y seguridad (LOPDP)

- En público solo se ve una zona aproximada (~1 km), sin nombres, teléfonos, correos ni direcciones.
- El contacto y la dirección se muestran solo a la contraparte de un compromiso aceptado, y solo si quien publicó lo autorizó. El equipo de verificación los ve para confirmar, y cada revisión queda registrada.
- Donar bienes (al publicar una donación o al ofrecer a una necesidad) pide al menos una foto de lo que se da; transporte, horas de trabajo o espacio (unidades viajes, días, horas, m² o personas) no la piden. Quien publicó la necesidad ve esas fotos junto al ofrecimiento antes de aceptarlo. Si la subida falla por la señal, la donación queda publicada y se ofrece reintentar ahí mismo; en «Gestionar» se avisa que falta la foto. Es una regla de la página (el servidor recibe la foto después de crear la donación).
- Las fotos se reducen en el teléfono y se les quitan los datos ocultos (como la ubicación GPS); se verifican por su contenido (JPEG, PNG o WebP). Las evidencias de entrega son privadas.
- Pensada para mala señal y teléfonos lentos: cada foto se sube a 1280 px (WebP, o JPEG donde el navegador no lo codifica, hasta ~500 KB) junto con una miniatura de 360 px (~20 KB) en la misma petición. Las fichas y la gestión muestran la miniatura (`/api/files/:id?min=1`) y la foto completa solo se descarga al abrirla. El logo del encabezado pesa 1-3 KB según la pantalla.
- Los enlaces de gestión y las contraseñas se guardan cifrados (SHA-256 y PBKDF2-SHA256). Sesiones con cookie HttpOnly y protección CSRF.
- Formularios públicos con límite de envíos, campo trampa contra bots y Turnstile opcional.
- El service worker nunca guarda respuestas privadas.
- Aviso de privacidad en `#/privacidad`; cada persona puede editar o eliminar su cuenta.

## Fuera de alcance por ahora

Detección de duplicados, zonas con baja cobertura, API pública e integraciones con otros sistemas, correos y SMS automáticos, recuperación de contraseña por correo y mensajería en tiempo real (los mensajes se actualizan cada 15 segundos).

## Estructura

```
src/server/        API (Hono): rutas, autenticación, privacidad, coincidencias, archivos, base de datos (D1, Postgres, SQLite)
src/entries/       Punto de entrada para Cloudflare y para Node; api/index.ts es el de Vercel
src/shared/        Provincias y cantones, catálogo de productos, estados y textos compartidos
migrations/        SQL para SQLite/D1 y para Postgres
web/               La página (TypeScript sin framework, Vite, Leaflet)
tests/             Pruebas (Vitest)
brand/             Logos originales (horizontal, vertical, corazón y solo texto, 2000 px con fondo transparente)
```

La página usa el logo horizontal en el encabezado y el corazón como ícono de la app, favicon y pantalla de carga (en `web/public/brand` y `web/public/icons`). En modo oscuro usa versiones con el nombre en claro y el azul más luminoso. Más detalles en `DESIGN.md` (sección Brand).
