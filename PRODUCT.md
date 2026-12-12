# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TypeScript en un solo proyecto: API con Hono (portátil entre runtimes), página con Vite + TypeScript sin framework, mapas con Leaflet + OpenStreetMap, pronóstico de Open-Meteo desde el navegador. Debe desplegarse sin cambios en Cloudflare Workers + D1, en Vercel + Supabase o en una máquina propia con Node.js (SQLite o Postgres). Lo pidió el usuario.

## Users

- **Personas y familias afectadas por las lluvias en Ecuador.** Usan un celular, muchas veces con poca señal o pocos datos, con prisa o con miedo. Quieren saber si hay peligro en su zona, pedir ayuda (agua, alimentos, abrigo, medicinas) y saber dónde hay un albergue o un centro de acopio.
- **Donantes** (vecinos, comercios, grupos) que quieren ofrecer algo concreto y que llegue a quien lo necesita.
- **Coordinadores y voluntarios.** Verifican los pedidos, los emparejan con donaciones, registran entregas y publican alertas y avisos de ayuda.

## Product Purpose

Un solo lugar para la temporada de lluvias que reúne tres cosas:
1. **Advertencia de lluvia según la ubicación del visitante**: pronóstico automático más las alertas que publican los coordinadores.
2. **Pedidos de ayuda y ofertas de donación**, conectados entre sí.
3. **Seguimiento de cada entrega** con un código público.

El éxito es que la ayuda llegue a quien la pidió, que se sepa en qué estado está y que la gente se entere a tiempo cuando hay riesgo en su zona.

## Positioning

Une el aviso del clima con la logística de la ayuda en la misma página. La alerta lleva directamente a la acción: pedir, donar, ir al albergue o seguir una entrega. El aviso es local al visitante, no nacional. La privacidad es parte del diseño: los teléfonos y las ubicaciones exactas de quien pide ayuda nunca se publican.

## Operating Context

- **Aún no está definido quién la administra.** Empezará comunitaria, ganará confianza mediante la verificación y más adelante podría pasar a un municipio o una ONG. La página debe funcionar con un responsable neutro, y "verificado" importa como señal de confianza.
- **Vocabulario de Ecuador**: aguacero, deslave, crecida de ríos, quebradas, aluvión, albergue, mochila de emergencia, "invierno" como temporada lluviosa en la Costa.
- **Fuentes oficiales**: INAMHI (pronóstico y alertas meteorológicas) y la Secretaría de Gestión de Riesgos. Emergencias: ECU 911.
- La gente se pasa la información por WhatsApp.

## Capabilities and Constraints

- **Público, sin cuenta**:
  - ver el nivel de lluvia de su ubicación (verde, amarilla, naranja o roja) y las alertas y avisos cercanos
  - pedir ayuda y ofrecer donaciones; ambos quedan "sin verificar" hasta que los revise un coordinador
  - seguir una entrega por su código (ENT-XXXXXX)
  - ver puntos de acopio, albergues, repartos y atención de salud en un mapa
- **Coordinador**: verificar u ocultar publicaciones, ver los contactos, crear entregas y cambiar su estado, y gestionar puntos y alertas.
- **Admin**: además gestiona las cuentas.
- **Restricciones**:
  - el pronóstico es automático y **no oficial**; siempre se remite a INAMHI y a Gestión de Riesgos
  - los umbrales de alerta son genéricos y configurables
  - la página es instalable (PWA) y debe tolerar mala conexión
- **Sin decidir**: el nombre del responsable o la organización, los datos de contacto institucionales y si se usará Turnstile anti-spam.

## Brand Commitments

- Nombre: "Ecuador Ayuda", con el subtítulo "Coordinación de ayuda humanitaria" (antes "Alertas Lluvias"). Se evita "Nacional" u otras palabras que hagan pensar en una página oficial del Gobierno. No hay logo, colores ni tipografías previos: se crea una identidad propia.
- El tono es claro, directo y en español de Ecuador, con tuteo, sin alarmismo ni tecnicismos.
- **Preferencia de estilo (elegida por el usuario, 2026-12-12)**: el estándar de las apps de servicios y del clima, hecho con calidad, sin rarezas. La vara de calidad son las apps del clima de Google y de iPhone.

## Evidence on Hand

No hay datos reales todavía: ni pedidos, ni puntos de acopio, ni testimonios, ni cifras. No se deben inventar organizaciones, cifras de ayuda ni testimonios. Los datos de demostración deben marcarse como de ejemplo.

## Product Principles

1. **El peligro primero.** Al abrir la página se ve si hay riesgo en mi zona y qué hacer ahora.
2. **Toda alerta lleva a una acción**: pedir ayuda, donar, ir a un punto o compartir el aviso.
3. **Confianza que se gana**: lo verificado se distingue de lo que no, y los datos personales se protegen siempre.
4. **Hecha para la peor conexión y la peor pantalla**: liviana, legible bajo la lluvia y con una mano.
5. **Neutral y transferible**: sirve igual a vecinos, a una ONG o a un municipio.

## Accessibility & Inclusion

Pensada para personas mayores, para gente con poca experiencia digital y para celulares de gama baja con la pantalla expuesta al sol o a la lluvia. Requisitos: alto contraste (WCAG 2.2 AA como mínimo), objetivos táctiles grandes, texto que no dependa solo del color (los niveles llevan nombre además de color), lenguaje simple y funcionamiento con conexión intermitente.
