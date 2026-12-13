---
name: Ecuador Ayuda
description: Plataforma de coordinación de ayuda humanitaria en Ecuador, con el acabado de una app de servicios de primera línea.
colors:
  mist-gray: "#f3f4f6"
  card-white: "#ffffff"
  card-recess: "#f9fafb"
  night-ink: "#111827"
  slate-ink: "#374151"
  muted-ink: "#636b78"
  hairline: "#e5e7eb"
  hairline-strong: "#d1d5db"
  action-blue: "#2563eb"
  action-blue-deep: "#1d4ed8"
  action-blue-wash: "#dbeafe"
  confirm-green: "#15803d"
  confirm-green-wash: "#dcfce7"
  caution-wash: "#fef3c7"
  caution-text: "#78350f"
  fault-red: "#b91c1c"
  fault-red-wash: "#fee2e2"
  urgency-critica: "#dc2626"
  urgency-alta: "#ea580c"
  urgency-alta-wash: "#ffedd5"
  urgency-alta-text: "#7c2d12"
  urgency-media: "#d97706"
  urgency-media-wash: "#fef3c7"
  urgency-media-text: "#78350f"
  urgency-baja: "#64748b"
  marker-covered: "#15803d"
  marker-donation: "#2563eb"
  marker-transit: "#7c3aed"
  marker-point: "#334155"
  whatsapp-green: "#0f7a40"
  whatsapp-green-deep: "#0b6434"
  logo-yellow: "#fdd115"
  logo-blue: "#012f9f"
  logo-blue-on-dark: "#3f6fe6"
  logo-red: "#d4122a"
  logo-navy: "#0c2247"
typography:
  hero:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  stat:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  step-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  emphasis:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  body-compact:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  body-small:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  meta:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  tag:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 600
    lineHeight: 1.2
  tab-label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.2
  badge:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "tnum"
rounded:
  hairline: "2px"
  meter: "4px"
  tag: "6px"
  inner: "8px"
  segment: "9px"
  sm: "10px"
  md: "12px"
  bubble: "14px"
  card: "16px"
  sheet: "20px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  pad: "16px"
  lg: "24px"
  tap-min: "44px"
  tap: "48px"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.card-white}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-primary-hover:
    backgroundColor: "{colors.action-blue-deep}"
  button-secondary:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.action-blue-deep}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "{spacing.tap}"
  button-danger:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.fault-red}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-whatsapp:
    backgroundColor: "{colors.whatsapp-green}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-small:
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "{spacing.tap-min}"
    typography: "{typography.body-small}"
  card:
    backgroundColor: "{colors.card-white}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
  tag:
    backgroundColor: "{colors.card-recess}"
    textColor: "{colors.slate-ink}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "0 8px"
    height: "24px"
  tag-urgency-critica:
    backgroundColor: "{colors.urgency-critica}"
    textColor: "{colors.card-white}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
  tag-urgency-alta:
    backgroundColor: "{colors.urgency-alta-wash}"
    textColor: "{colors.urgency-alta-text}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
  progress-meter:
    backgroundColor: "{colors.hairline}"
    rounded: "{rounded.meter}"
    height: "8px"
  action-tile:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
    height: "112px"
  action-tile-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
    height: "112px"
  need-cta:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.card-white}"
    typography: "{typography.step-title}"
    padding: "14px 16px"
    height: "84px"
  door-row:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    padding: "8px 16px"
    height: "60px"
  stat-tile:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    typography: "{typography.stat}"
    rounded: "{rounded.card}"
    padding: "14px 16px"
  input:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
    height: "{spacing.tap}"
  choice-pill:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "{spacing.tap-min}"
  choice-pill-selected:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.card-white}"
  map-layer-chip:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "40px"
  message-mine:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.bubble}"
    padding: "8px 12px"
  toast:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.mist-gray}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
  tab-bar:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.muted-ink}"
    height: "60px"
---

# Design System: Ecuador Ayuda

## Overview

**Creative North Star: "La app de servicios que coordina"**

Ecuador Ayuda se ve y se toca como una app de servicios de primera línea (la vara son las apps del clima de Google y de iPhone): fondo gris frío, tarjetas blancas de esquinas suaves, un solo azul de acción, íconos de trazo y números tabulares. Lo que la distingue es el orden: lo urgente y lo cercano arriba, cada producto con su barra de avance (recibido, comprometido, falta) y cada entrega con su línea de tiempo.

El sistema está hecho para la peor pantalla y la peor conexión: tipografía del sistema (ninguna fuente web), objetivos táctiles de 44 a 48 px, contraste AA en claro y en oscuro, y un tema oscuro equivalente desde los mismos tokens. Rechaza el panel de emergencia gris con una alerta roja suelta y el rosa o amarillo de peligro para cosas que no son urgencia (errores de carga, falta de señal).

**Key Characteristics:**
- Un solo azul de acción (#2563eb) para botones primarios, selección, enlaces, foco, avance recibido y pasos completados.
- La escala de urgencia (crítica, alta, media, baja) es exclusiva de las necesidades y siempre va con su palabra.
- Cada tipo de marcador del mapa tiene forma propia además de color.
- Tarjetas blancas sobre gris frío con sombra ambiental suave; claro y oscuro por `prefers-color-scheme`.
- Mobile-first a 375-390 px; a partir de 960 px, navegación superior con botón Publicar y dos columnas.

## Brand

El logo es un corazón formado por dos manos que se encuentran, con los colores de la bandera de Ecuador (amarillo #fdd115, azul #012f9f, rojo #d4122a), y el nombre en dos líneas en azul noche #0c2247. Los originales (2000 px, fondo transparente) están en `brand/`: horizontal, vertical, solo corazón y solo texto.

- **Encabezado**: logo horizontal a 32px de alto, con un archivo por densidad (`logo-horizontal-1x/2x/3x.png`: 0,9 / 1,8 / 2,9 KB); cada teléfono descarga solo el suyo.
- **Ícono de la app y favicon**: solo el corazón. Los íconos `any` van con fondo transparente; el `maskable` y el de iOS, sobre blanco (el corazón dentro de la zona segura).
- **Carga inicial**: el corazón a 64px (1x y 2x, con `fetchpriority="low"` para no competir con el código) con "Cargando…"; aparece a los 0,6 s (en conexiones rápidas nunca se ve) y late despacio, salvo con movimiento reducido.
- **README**: logo vertical.
- **Modo oscuro**: versiones `-oscuro` con el nombre en #f3f4f6 y el azul del corazón en #3f6fe6, a 3,8:1 (el original queda a 1,6:1 sobre la tarjeta oscura y la mano izquierda desaparece). Se eligen con `<picture>` y `prefers-color-scheme`.
- Los recursos de la página son PNG con paleta reducida (64 colores, 1-3 KB cada uno), no WebP con pérdida (15-20 KB): en colores planos pesan mucho menos. El service worker no los guarda al instalarse: guarda solo el tamaño y la versión (clara u oscura) que el teléfono usa.

**The Flag-Stays-In-The-Logo Rule.** Los colores de la bandera solo viven dentro del logo. La interfaz sigue con un solo azul de acción (#2563eb) y el rojo del logo no es urgencia: nunca se usan para botones, etiquetas, marcadores ni fondos.

## Colors

Paleta de app de servicios: neutros grises fríos, un azul de acción, una escala de urgencia que solo aparece en necesidades y un vocabulario de marcadores para el mapa.

### Primary
- **Azul de acción** (#2563eb): botones primarios, el botón «Pedir ayuda» del inicio, opciones seleccionadas, pestañas activas, anillo de foco (3 px), barra de "recibido", pasos completados, burbujas de mis mensajes. Texto blanco encima en ambos temas (5,2:1).
- **Azul de acción profundo** (#1d4ed8): hover de botones primarios y texto azul (enlaces) en claro; en oscuro el texto azul pasa a #93c5fd.
- **Lavado azul** (#dbeafe; oscuro #172b4d): navegación activa, cajas de privacidad, fondo de íconos de fila, etiqueta `blue`. El tramo "comprometido" de la barra de avance es el azul al 38 % sobre la tarjeta.

### Secondary
- **Escala de urgencia**: crítica #dc2626 (etiqueta sólida, texto blanco), alta #ea580c (lavado #ffedd5, texto #7c2d12), media #d97706 (lavado #fef3c7, texto #78350f), baja #64748b. En oscuro los lavados son tonos casi negros del mismo matiz.
- **Marcadores del mapa**: necesidad abierta = círculo con el color de su urgencia (la crítica, más grande); cubierta = círculo verde #15803d; donación = cuadrado azul #2563eb; en tránsito = cuadrado redondeado violeta #7c3aed con camión; centro = gota pizarra #334155 con el ícono de su tipo. Ubicación aproximada = borde discontinuo.
- **Verde WhatsApp** (#0f7a40, hover #0b6434): solo los botones de WhatsApp.

### Neutral
- **Gris niebla** (#f3f4f6; oscuro #0b1220): fondo de la página.
- **Blanco tarjeta** (#ffffff; oscuro #111a2b): tarjetas, barras, campos, ventanas del mapa.
- **Tarjeta hundida** (#f9fafb; oscuro #162236): hover de filas, editor de productos, cajas de contacto.
- **Tintas**: noche #111827 (oscuro #f3f4f6), pizarra #374151 (oscuro #d1d5db), apagada #636b78 (oscuro #9ca3af; 4,9:1 sobre el gris niebla).
- **Filetes**: #e5e7eb y #d1d5db (oscuro #233149 y #31415e).
- **Confirmación** (#15803d / #dcfce7), **precaución** (#fef3c7 / texto #78350f: sin señal, «¿Sigue vigente?», avisos de revisión) y **falla** (#b91c1c / #fee2e2: errores de formulario, rechazada, destructivo).

### Named Rules
**The Urgency-Only Rule.** Rojo, naranja y ámbar de urgencia solo marcan la urgencia de una necesidad (etiqueta y marcador). Los errores de carga son superficies neutras; la falta de señal usa el lavado de precaución, nunca el rojo.

**The One Blue Rule.** Hay un solo azul de acción. Si algo se puede tocar y es la acción principal, es #2563eb con texto blanco en los dos temas.

**The Shape-Too Rule.** En el mapa, ningún tipo se distingue solo por color: círculo, cuadrado, cuadrado redondeado y gota; las capas se nombran en chips con su muestra.

## Typography

**Fuente:** pila del sistema (system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif) para todo: cero bytes de fuente en conexiones malas. Todos los números de datos usan `tabular-nums`.

### Hierarchy
- **Hero** (700, 28px, -0.02em, `text-wrap: balance`): el titular del inicio.
- **Headline** (700, 26px, 1.15): título de página y de ficha.
- **Stat** (700, 28px, tabular): cifras de las fichas de estadísticas y del panel.
- **Step title** (700, 21px): título de cada paso del asistente para publicar y de los dos lados del inicio («Necesito ayuda», «Quiero ayudar»).
- **Title** (700, 18px): títulos de sección dentro de tarjetas.
- **Emphasis** (700, 17px): título de estados vacíos y de errores; cifras del resumen del inicio.
- **Body** (16px, 1.5): texto corrido, botones (600), campos (nunca menos de 16px en campos). Prosa a 62-68ch, `text-wrap: pretty`.
- **Body compact** (15px): etiquetas de campo, filas de listas internas, tablas en escritorio, navegación superior.
- **Body small** (14px): metadatos, subtítulos de fila, tablas en el celular.
- **Meta** (13px): pistas de campo, leyenda del mapa, etiquetas de cifras.
- **Tag** (600, 12.5px): etiquetas de estado y urgencia. **Tab label** (12px): barra inferior. **Badge** (700, 11px): contador de la campana.

## Layout

Mobile-first a 375-390 px. Contenedor de 1120px con relleno lateral de 16px. Las vistas son una columna en rejilla con 16px de separación y `minmax(0, 1fr)` en cada rejilla de una columna, para que filas desplazables (chips del mapa, tablas) no ensanchen la página.

Barra superior fija de 60px (logo horizontal; campana y cuenta a la derecha) y, en el celular, barra inferior de cinco pestañas (Inicio, Mapa, Necesidades, Donaciones, Llamados) y, encima a la derecha, el botón flotante **Publicar** (píldora azul de 56px con «+» y la palabra, sombra elevada, a 16px de la barra y del borde); se oculta en Publicar, en los asistentes y sobre la barra de una zona, y el cuerpo deja 144px abajo para que no tape el final. En el celular, la barra superior lleva además el botón de **ahorro de datos** (wifi tachado, el mismo trazo de los íconos, 44px, `aria-pressed`; activo en lavado azul) que avisa con un mensaje qué cambia; en escritorio el ahorro sigue solo en el pie. A partir de **960px** la barra inferior desaparece: la navegación pasa a píldoras arriba (Inicio, Mapa, Necesidades, Donaciones, Llamados, Organizaciones, Estadísticas; entre 960 y 1099px con 8px de relleno lateral para que quepan) con el botón Publicar, y las fichas se abren en dos columnas (1.4fr / 1fr). Formularios a dos columnas desde 600px; los diálogos son hoja inferior por debajo de 600px.

Ritmo de espacio: 6 / 8 / 12 / 16 / 24px. Filas de lista de 64px (56px las compactas).

**The Thumb Rule.** Ningún objetivo táctil mide menos de 44px; los botones y campos estándar miden 48px. Los enlaces de los títulos de tarjeta («Ver todas») también miden 44px de alto, con margen negativo para no agrandar la cabecera.

## Elevation & Depth

Profundidad ambiental y baja: las tarjetas flotan apenas sobre el gris niebla; solo lo que de verdad flota lleva sombra elevada (avisos emergentes, diálogos, ventanas y botones sobre el mapa, hover de tarjetas de acción).

- **card** (`0 1px 2px rgb(17 24 39 / 0.05), 0 4px 14px rgb(17 24 39 / 0.06)`; oscuro más denso en negro).
- **lifted** (`0 8px 28px rgb(17 24 39 / 0.14)`; oscuro `rgb(0 0 0 / 0.45)`).
- **focus field** (`0 0 0 3px` lavado azul).
- **marker** (`0 1px 4px rgb(0 0 0 / 0.4)`) con borde blanco de 2px.

## Shapes

16px en tarjetas, mapa, fichas de cifras y tarjetas de acción; 12px en botones, campos, fotos, cajas y avisos; 14px en burbujas de mensaje (la esquina de quien escribe en 4px); 10px en botones pequeños; 9px dentro de los segmentos; 6px en etiquetas; 4px en barras de avance y de tablas (extremo de datos redondeado, base recta); 2px en el indicador de pasos; 20px en diálogos; píldora en opciones, chips de capas y navegación superior. Las filas se separan con filete superior, no con tarjetas anidadas.

## Components

### Buttons
Sólidos, sin degradados, con ícono SVG de trazo de 20px cuando ayuda. Primario azul (hover azul profundo, activo escala 0.98, ocupado con giro de 16px); secundario blanco con filete; fantasma azul; peligro blanco con texto rojo (hover lavado rojo); WhatsApp verde; pequeño de 44px.

### Tags
24px, radio 6, 12.5px/600. Neutra con filete; `ok` (verificada, recibida), `warn` (en revisión, ¿sigue vigente?), `bad` (rechazada, cancelada, con incidencia), `blue` (en curso), y urgencia (crítica sólida roja, alta lavado naranja, media lavado ámbar).

### Progress Meter (Signature Component)
Barra de 8px por producto: recibido en azul lleno, comprometido en azul al 38 %, lo que falta en filete; 2px de separación entre tramos. Encima, el nombre con su ícono de categoría y "Faltan N de M unidad" en texto: la barra nunca es el único dato.

### Delivery Timeline
Lista vertical de seis pasos (Pendiente de coordinación, Coordinada, En preparación, Despachada, En tránsito, Recibida): puntos de 24px, completados en azul con marca, el actual con anillo; la fecha a la derecha. Cancelada o con incidencia se avisa aparte.

### Publish Wizard
Cuatro pasos: **qué** (productos y, en el mismo paso, la foto), **detalles** (urgencia y para quién; o quién la lleva, con las fechas plegadas como opcionales), **dónde** y **Revisa y publica**. Indicador de pasos en barras de 4px (nombres visibles desde 600px), título de paso 21px con "Paso N de M". La barra Atrás / Siguiente queda pegada abajo, sobre la barra de pestañas, mientras el paso es más alto que la pantalla. Los productos se eligen con un toque: una cuadrícula de 2 columnas (3 desde 600px) con los 10 más comunes (botones de 48px con su ícono; el elegido pasa a azul con texto blanco, como las opciones), un buscador que ignora tildes («panal» encuentra «Pañales») y «Ver todos los productos» plegado; si no está, «Agregar «texto»» lo crea a mano. Cada producto elegido es una fila con − cantidad + (44px) y la unidad al lado; al agregarlo, el cursor va a la cantidad. La fecha de caducidad solo aparece para alimentos y salud. Arriba, «¿Lo mismo que la vez pasada?» lista hasta 3 publicaciones anteriores de ese tipo y agrega sus productos sin borrar lo elegido. En escritorio el formulario se limita a 720px.

- **Revisa y publica**: título sugerido a partir de los productos, una lista de resumen (Productos, Urgencia o Entrega, Lugar, Contacto) con «Cambiar» en cada fila, la descripción plegada como opcional y la casilla «Recordar mi lugar y contacto en este teléfono» (marcada por defecto; desmarcarla borra lo guardado).
- **Modo rápido**: si el teléfono ya conoce lugar y contacto, publicar otra donación son dos pasos (qué → revisar) y otra necesidad, tres (la urgencia se elige cada vez). «Cambiar» abre el paso saltado y su botón dice «Volver al resumen».
- **Pantalla final**: «Publicar otra» (primario en donaciones) y «Ver mi publicación» (primario en necesidades), la tarjeta del **enlace de gestión** (borde azul de 2px, copiar, enviarme por WhatsApp, aviso de que no se comparta) y «Qué pasa ahora» con los Process Steps.

### Process Steps
El camino de la ayuda en cuatro pasos (publicar, aceptar, coordinar la entrega, confirmar lo recibido), con el mismo lenguaje que la línea de tiempo: puntos de 28px numerados, filete de 2px entre ellos, hechos en azul con marca y el actual con anillo de lavado azul. Va en «Publicar» (Cómo funciona) y en las pantallas finales (Qué pasa ahora). La numeración se justifica porque el orden es la información.

### Home Doors (Inicio: dos lados)
La portada se entiende en segundos porque cada quien se encuentra en uno de dos lados, con su verbo. Arriba, el titular «Pide ayuda o ayuda a quien la necesita» y una línea con candado: «Pide o dona sin cuenta. Tu teléfono no se publica.» (no promete más: registrar una organización y tomar traslados sí piden cuenta) Si este teléfono ya publicó algo (o hay sesión), antes de los lados va una fila «Ver en qué va lo tuyo» con el título de lo último publicado, para no publicarlo dos veces.

- **Necesito ayuda** (título de 21px fuera de la tarjeta): una tarjeta que abre con «Pedir ayuda» en azul de acción (84px, ícono de mano en cuadro blanco al 16 %, «Agua, comida, abrigo o medicinas» en #eff6ff, 4,7:1) y sigue con filas de 60px: «Ver lo que se está donando», «Albergues y centros de acopio» (el mapa con solo la capa de centros) y «Llamar al 911» (sin chevrón, nunca en rojo).
- **Quiero ayudar**: cuatro filas de 60px con ícono en cuadro de lavado azul: «Donar lo que falta» (necesidades por urgencia), «Tengo algo para donar» (publicar), «Ser voluntario» (Voluntariado: mingas sin cuenta o traslados con cuenta) y «Soy una organización» (Organizaciones).
- **Así funciona**: los Process Steps de cualquier publicación, en columna en el celular y en fila desde 720px (el filete une los puntos en horizontal).

En el celular (390×844) los dos títulos y las ocho filas caben en la primera pantalla. Desde 720px los lados van en dos columnas (desde 960px, 1.4fr / 1fr, como el contenido) Seguir una entrega no va en el inicio (está en el pie de página y en su propia pantalla). Debajo de «Así funciona» solo hay dos tarjetas: **Lo más urgente** (tres necesidades, o las cercanas si el teléfono sabe dónde está; no aparece si no hay ninguna) y **Ahora en Ecuador**, un índice corto donde cada fila es una cifra que lleva a su página: necesidades abiertas (con las críticas), dónde falta más, mingas y repartos, donaciones disponibles, entregas recibidas (con las que van en camino) y organizaciones verificadas (con los centros de acopio). Las listas completas viven en sus pantallas, no en el inicio. Desde 960px van en dos columnas (1.4fr / 1fr); sin necesidades, el índice ocupa media fila. Sin actividad, el índice dice en una frase que todavía no hay cifras y deja solo «Mingas y repartos». Los anillos de foco dentro de tarjetas recortadas van por dentro (`outline-offset: -3px`).

### Next-Step Card ("Lo que te toca ahora")
Primera tarjeta de Gestionar: una lista corta de tareas, cada una con ícono en cuadro de lavado azul, frase en negrita (qué hacer), una línea de contexto y su botón (Responder, Programar entrega, Confirmar lo que llegó, Agregar foto, Sí, sigue vigente). Sin tareas, un estado de espera con su acción secundaria (compartir por WhatsApp o ver necesidades). Los ofrecimientos o pedidos por responder se agrupan por publicación: cantidades editables en una columna, un solo «Aceptar» (lo que queda en 0 se rechaza) y «Rechazar todo».

### Delivery Action Card
Primera tarjeta de una entrega, según quién mira y el estado: «¿Ya salió?» (quien dona, antes del despacho, con cantidades y «Sí, ya salió»), «¿Ya llegó?» (quien recibe, en camino, con «Confirmar lo que llegó»), «Esperando a que salga» (con la confirmación plegada por si ya llegó), «Va en camino» y «Entrega recibida» (marca verde). Las filas de cantidades son una rejilla producto / cantidad para que los números queden en la misma columna.

### Map
Chips de capa con su muestra (forma y color) y `aria-pressed`; filtros en un panel desplegable; segmento Mapa / Lista; botones de leyenda y "Mi ubicación" flotando sobre el mapa con sombra elevada. Las ventanas de los marcadores usan los colores del tema.

### Tables with Bars
Estadísticas en tablas reales: la cifra en texto tabular y, debajo, una barra de 8px de un solo azul (`aria-hidden`) para comparar. Sin leyenda; sin colores por categoría.

### Photos
Miniaturas cuadradas de 96px (132px desde 600px), radio 12, `object-fit: cover`, con `width`/`height`, `loading="lazy"` y `decoding="async"`. Siempre la miniatura (`?min=1`, 360px, ~20 KB); la foto completa (1280px, ~500 KB como máximo) solo al abrirla: en público se abre en otra pestaña y las evidencias privadas se amplían en su lugar al tocarlas. El selector muestra la vista previa desde la miniatura, no desde la foto, y un esqueleto por cada foto que todavía se está reduciendo (una por una, para no agotar la memoria de teléfonos lentos). Donar bienes pide al menos una foto: el texto del paso dice «Obligatoria» u «Opcional» según lo que se dona, y el error lleva el foco al botón de agregar. Si la subida falla, el aviso de éxito ofrece «Reintentar» con las mismas fotos. En los ofrecimientos por responder, las fotos de lo ofrecido van a 72px, una vez por donación.

### Inputs
48px, filete fuerte, radio 12, 16px. Foco: borde azul y halo de 3px lavado azul; error: borde rojo y mensaje en rojo. Opciones como píldoras de 44px que, elegidas, pasan a azul con texto blanco.

### Zones (Por zona)
Una zona es un cantón. **Por zona** lista los cantones con necesidades abiertas (filas con el pin, «3 necesidades · 97 personas», «Falta: agua potable (400 litros)…» y una etiqueta de urgencia con su palabra), ordenados por críticas, altas y cantidad; el inicio muestra las 4 primeras en «Dónde falta más». **La zona** abre con «Lo que falta en la zona» (por producto y unidad, con cuántas necesidades lo piden) y «Compartir la zona» por WhatsApp; debajo, las necesidades agrupadas por parroquia o barrio, cada una en su tarjeta con sus cantidades y «Dar todo lo que falta aquí». La tarjeta elegida toma un borde azul de 2px y una barra flotante abajo dice «Ayudas a 2 necesidades · 4 productos» con «Continuar». El segundo paso es «Revisa y envía»: lo que das a cada necesidad (con «Cambiar»), la foto y los datos de quien da; se envía una sola vez y crea una donación repartida entre todas. En escritorio, la zona se limita a 720px.

### Data Saver (Ahorro de datos)
Se activa solo si el teléfono pide ahorrar datos o la red es 2G, y se puede activar o desactivar con el interruptor del pie de página (una fila de ajuste: «Ahorro de datos» a la izquierda, pista de 40×24px a la derecha, azul de acción cuando está activo, y la explicación debajo). Cuando se activa solo, una franja en lavado de precaución bajo la barra superior lo dice una vez por visita, con «Desactivar» y «Entendido». Con el ahorro activo: el Mapa no descarga Leaflet ni mosaicos y muestra «Lo que hay cerca» (necesidades, zonas y centros, en listas) con «Ver el mapa igual»; las fotos son un recuadro punteado «Ver foto» del tamaño de la miniatura que se descarga al tocarlo; mensajes y avisos se consultan cada 1 y 3 minutos en vez de 15 s y 1 min. Siempre, la parte baja del inicio (estadísticas, zonas, organizaciones) se descarga al llegar a ella.

### Center Inventory (Inventario del centro)
Para la organización de un centro de acopio. Abre con «Lo que te toca ahora» (donaciones que dicen estar en el centro, necesidades que piden, entregas por salir) y dos botones grandes en rejilla: «Registrar entrada» (primario) y «Registrar salida». «Lo que hay» es una lista de filas con el ícono de categoría, el producto, «Vence en N días» o «Vencido» cuando faltan 7 días o menos, y a la derecha lo libre en negrita con lo apartado debajo en gris; lo agotado queda al final en gris. **Registrar entrada** usa el mismo selector de un toque («Toca lo que llegó»), el origen como opciones (vecino, compra, otro) y, al registrar, se vacía para la siguiente y muestra «Registrado ahora» en lavado de confirmación. **Registrar salida**: «Se repartió en el centro» o, para administración, «Pérdida o ajuste» con su motivo; solo puede salir lo libre. El público ve el inventario como una donación «Centro de acopio» (etiqueta azul) con «Hay disponible» en lugar de cantidades. Al ofrecer o ayudar a una zona, quien lleva un inventario elige «¿Desde dónde das?»: con el inventario, cada producto muestra «tienes N» y lo que no hay se apaga; no se pide foto ni datos.

### Delivered Here (Ya se entregó aquí)
Cualquiera marca dónde ya entregó ayuda, con o sin cuenta, aunque no la haya coordinado en la plataforma; las entregas que quien recibe confirmó aquí aparecen solas («Confirmado por quien lo recibió»). **Marcar una entrega** es una sola página corta: el lugar (Usar mi ubicación o tocar el mapa, que abre en la provincia elegida; es obligatorio), provincia, cantón y barrio; «¿Qué se entregó?» como opciones de categoría con su ícono, de elección múltiple; «¿Para cuántos?» con un número y Familias/Personas; «¿Cuándo?» Hoy, Ayer u Otro día; y plegado, quién entregó (se muestra), una nota y hasta 3 fotos. El botón dice «Marcar la entrega» (no «Marcar en el mapa», que es el del lugar). Al terminar, la marca abre con un aviso en lavado de confirmación «Listo: ya se ve en el mapa» y «Marcar otra entrega», que repite lo de la anterior (qué, unidad, quién y el día) y solo pide el lugar nuevo. En el mapa es la capa «Ya entregado» (activa por defecto, últimos 30 días): un rombo verde azulado `--mk-given` con una caja, forma distinta de la necesidad cubierta (círculo verde con ✓, que quiere decir «ya tiene quien dé», no «ya llegó»). En la zona, «Ya se entregó aquí» lista las últimas 6 con «Marcar una entrega aquí». En público se ve la zona aproximada (~1 km). Quien la dejó puede agregar fotos o «Quitar del mapa»; cualquiera puede denunciarla.

### Calls (Llamados: mingas, manos, repartos)
Un llamado convoca gente a un lugar y una hora: «Minga de limpieza» (escoba), «Se necesitan manos» (personas), «Reparto de ayuda» (caja) u «Otro llamado» (campana). Tiene su propio color, magenta (`--mk-call`, `--call-soft`, `--call-text`), que no se confunde con la urgencia: etiqueta `.tag.call`, ícono en `.ico-call` y, en el mapa, una píldora magenta de 32×22px con el ícono del tipo (capa «Llamados», activa por defecto). **Hacer un llamado** es una página: el tipo como opciones con ícono, el título (el ejemplo cambia con el tipo), Día / Desde / Hasta (opcional), el punto de encuentro en el mapa (obligatorio), su descripción escrita, provincia, cantón y barrio; para minga o manos, cuántas personas hacen falta y «¿Qué deben llevar?» (Botas de caucho, Palas, Guantes…); para un reparto, qué se reparte (categorías) y para quién; plegado, descripción, quién convoca y un teléfono que se publica solo si se escribe. El punto de encuentro es un lugar público y se muestra exacto (como un centro de acopio); el formulario lo dice y pide no usar una casa. **El llamado** abre con Cuándo y Punto de encuentro en 17px con «Cómo llegar» y «Ver en el mapa»; la tarjeta «¿Vas a ir?» muestra «Van 3 de 20 personas» con la barra de avance, un contador de 44px «¿Cuántos van, contándote?» y «Voy» a todo el ancho: no pide nombre, cuenta por teléfono, y luego ofrece «Cambiar cuántos van» y «Ya no voy». Lo que se comparte por WhatsApp lleva la fecha completa («Domingo, 13 de diciembre…»), nunca «mañana». Quien convoca puede marcar «Ya hay suficiente gente» (sigue visible, deja de pedir) o «Cancelar el llamado» con un motivo, que se muestra arriba en lavado de peligro. El inicio muestra los 3 próximos en «Llamados: mingas y repartos» (primero los de la provincia que el teléfono recuerda); **Llamados** los lista por día (Hoy, Mañana, la fecha) con filtros por tipo y provincia; la zona los muestra solo si hay alguno. Terminan solos: a la hora de fin o 12 horas después de empezar.

### Footer (Pie de página)
Separado del contenido por un filete superior y ordenado de lo vital a lo accesorio: **emergencia** (ícono de teléfono en cuadro de lavado azul, «¿Hay riesgo para la vida?» en 16px/700, el texto en tinta pizarra y un botón secundario pequeño «Llamar al 911»; nunca en rojo), **las secciones en dos grupos** con título en 14px/700 («Participa»: Voluntariado, Organizaciones, Seguir una entrega; «Sobre esta página»: Estadísticas, Privacidad, Acceso del equipo o Coordinación), cada enlace de 44px sin subrayado (subrayado al pasar), **el ahorro de datos** como fila de ajuste y **la firma** «Ecuador Ayuda · Coordinación de ayuda humanitaria» en 13px. En el celular todo va en una columna y los grupos en dos; desde 720px, la emergencia a la izquierda y los grupos con el ahorro a la derecha; desde 960px, las columnas siguen a las del contenido (1.4fr / 1fr).

### Optional Disclosure
Lo opcional de un formulario (descripción, mensaje, fechas, indicaciones) va plegado en un `details` con un texto azul de 44px de alto y su chevrón: «Agregar una descripción (opcional)». Los grupos de un formulario largo se titulan con una leyenda de 17px/700.

### States
- **Sin señal**: franja en lavado de precaución: "Sin señal. Mostramos los últimos datos guardados…".
- **Error de carga**: caja blanca con filete fuerte, título en tinta noche y botón para reintentar.
- **Borrador recuperado**: aviso neutro arriba del formulario, «Seguimos donde te quedaste (hace 5 min)», con «Empezar de cero» a la derecha. Publicar y ofrecer guardan lo escrito en el teléfono mientras se llena.
- **Señal lenta al leer**: si la red tarda más de 4 s y hay copia guardada, se muestra la copia y una franja en lavado de precaución: «La señal está lenta: te mostramos lo guardado hace 7 min. Lo nuevo está en camino.»; cuando llega, cambia a «Ya llegó lo más reciente.» con «Actualizar». Sin copia, se espera a la red.
- **Señal lenta al enviar**: si no llega respuesta en 30 s, el error dice «La señal está muy lenta y no llegó respuesta. Vuelve a tocar el botón: no se enviará dos veces.» Cada envío lleva su clave y el servidor no repite la acción.
- **Vacío**: centrado, ícono de 44px, título 17px (no es encabezado) y texto de 42ch. En el inicio, una tarjeta sin contenido no se muestra, y las cifras en cero se dicen en una frase («Todavía no hay actividad…»), no en una lista de ceros.
- **Carga**: esqueletos con brillo de tarjeta hundida a filete. Antes de que cargue la página, el corazón del logo (ver Brand).

## Do's and Don'ts

### Do:
- **Do** mostrar cada cantidad en texto además de en la barra ("Faltan 80 de 200 litros").
- **Do** acompañar la urgencia con su palabra y, en el mapa, con forma.
- **Do** usar texto blanco sobre #2563eb en los dos temas y #0f7a40 para WhatsApp.
- **Do** escribir en "nosotros" y tutear, en español sencillo de Ecuador.
- **Do** mantener todos los objetivos táctiles en 44px o más (48px por defecto) y los campos en 16px.
- **Do** ofrecer siempre el tema oscuro equivalente desde los mismos tokens.

### Don't:
- **Don't** usar el rojo, naranja o ámbar de urgencia para errores, falta de señal o decoración.
- **Don't** sumar cantidades de unidades distintas (litros con kits): se comparan por unidad.
- **Don't** mostrar nombres, teléfonos, direcciones ni coordenadas exactas en pantallas públicas; la ubicación pública es aproximada (~1 km).
- **Don't** dejar que el service worker guarde respuestas marcadas con `X-Private: 1` o pedidas con enlace de gestión.
- **Don't** cargar fuentes web ni íconos como glifos de fuente; los íconos son SVG de trazo.
- **Don't** introducir un segundo color de acción.
