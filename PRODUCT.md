# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript en un solo proyecto: API con Hono (portátil entre runtimes), página con Vite + TypeScript sin framework, mapas con Leaflet + OpenStreetMap. Fotos en un almacén de archivos según el destino (Cloudflare R2, Supabase Storage o una carpeta del servidor). Debe desplegarse sin cambios en Cloudflare Workers + D1, en Vercel + Supabase o en una máquina propia con Node.js (SQLite o Postgres). Lo pidió el usuario.

## Users

- **Personas, familias y comunidades afectadas** por una emergencia en Ecuador (lluvias, deslaves, inundaciones, sismos). Usan un celular, muchas veces con poca señal o pocos datos, con prisa o con miedo. Publican lo que les falta (agua, alimentos, abrigo, medicinas, transporte) y siguen lo que viene en camino.
- **Donantes** (vecinos, comercios, grupos) que ofrecen algo concreto con cantidades y quieren saber que llegó.
- **Organizaciones** (fundaciones, iglesias, colectivos, empresas, juntas parroquiales) que publican, reciben y coordinan en equipo.
- **Voluntariado** con o sin vehículo que se ofrece para trasladar.
- **Equipo de verificación y administración**: confirma que las publicaciones son reales, atiende denuncias y modera.

## Product Purpose

Coordinar la ayuda humanitaria de punta a punta: necesidades y donaciones con productos y cantidades, coincidencias por producto, zona y urgencia, compromisos que no prometen más de lo que hay, entregas en uno o varios viajes con recepción parcial, y un seguimiento público por código.

El éxito es que la ayuda llegue a quien la necesita, sin duplicar ni prometer de más, y que cada parte sepa en qué va su entrega.

## Positioning

Una sola página para pedir, ofrecer, coordinar y comprobar. Se puede publicar sin cuenta (con un enlace secreto de gestión). La privacidad es parte del diseño: nombres, teléfonos y ubicaciones exactas nunca se publican; el contacto solo se comparte con la contraparte de un compromiso aceptado, si quien publicó lo autoriza.

## Operating Context

- **Aún no está definido quién la administra.** Empieza comunitaria, gana confianza con la verificación y más adelante podría pasar a un municipio o una ONG. "Verificado" importa como señal de confianza.
- **Territorio**: 24 provincias y 223 cantones de Ecuador (incluye el cantón Borbón, creado en 2026, con código provisional 0809 hasta que el INEC publique el suyo). Parroquia o barrio como texto.
- **Vocabulario de Ecuador**: albergue, centro de acopio, junta parroquial, menestras, botas de caucho, planchas de zinc.
- Emergencias: ECU 911. La gente se pasa la información por WhatsApp.

## Capabilities and Constraints

- **Público, sin cuenta**: ver mapa, necesidades, donaciones, organizaciones, centros y estadísticas; publicar necesidades y donaciones; ofrecer ayuda; seguir una entrega por su código (ENT-XXXXXX); marcar dónde ya se entregó ayuda (aunque no se haya coordinado aquí), para que otros lleven lo suyo a donde todavía falta; hacer un llamado (minga de limpieza, se necesitan manos, reparto de ayuda) y decir «Voy» sin dar datos.
- **Con enlace de gestión o cuenta**: aceptar o rechazar ofrecimientos, programar entregas, confirmar lo recibido (también en parte), mensajes, avisos y confirmar que la publicación sigue vigente.
- **Cuenta**: historial, organizaciones y su equipo, perfil de voluntariado y traslados.
- **Verificación**: revisa publicaciones, organizaciones y cuentas; nadie verifica lo suyo; todo queda registrado. **Administración**: además cuentas, catálogo e historial.
- **Fuera de alcance**: detección de duplicados, zonas con baja cobertura, API pública e integraciones con otros sistemas, correos o SMS automáticos, recuperación de contraseña por correo (la administración la restablece) y mensajería en tiempo real (se consulta cada 15 s).
- La página es instalable (PWA) y debe tolerar mala conexión; nunca guarda datos privados sin señal.

## Brand Commitments

- Nombre: "Ecuador Ayuda", con el subtítulo "Coordinación de ayuda humanitaria". Se evita "Nacional" u otras palabras que hagan pensar en una página oficial del Gobierno. Identidad propia: una gota/corazón blanco sobre un cuadrado azul.
- El tono es claro, directo y en español de Ecuador, con tuteo, sin alarmismo ni tecnicismos.
- **Preferencia de estilo (elegida por el usuario, 2026-12-12)**: el estándar de las apps de servicios, hecho con calidad, sin rarezas. La vara de calidad son las apps del clima de Google y de iPhone.

## Evidence on Hand

No hay datos reales todavía: ni necesidades, ni centros de acopio, ni organizaciones, ni cifras. No se deben inventar organizaciones, cifras de ayuda ni testimonios. Los datos de demostración deben marcarse como de ejemplo.

## Product Principles

1. **Lo urgente primero.** Lo crítico y lo cercano se ve antes que lo demás.
2. **Cantidades honestas.** Comprometido no es entregado; nada se promete por encima de lo disponible.
3. **Confianza que se gana**: lo verificado se distingue de lo que no, y los datos personales se protegen siempre.
4. **Hecha para la peor conexión y la peor pantalla**: liviana, legible y con una mano.
5. **Neutral y transferible**: sirve igual a vecinos, a una ONG o a un municipio.

## Accessibility & Inclusion

Pensada para personas mayores, para gente con poca experiencia digital y para celulares de gama baja. Requisitos: WCAG 2.2 AA como mínimo, objetivos táctiles de 44 px o más, nada que dependa solo del color (la urgencia y los marcadores del mapa llevan palabra o forma), lenguaje simple y funcionamiento con conexión intermitente.
