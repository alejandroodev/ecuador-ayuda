---
name: Alertas Lluvias
description: App del clima para la temporada de lluvias en Ecuador que dice primero el peligro de tu zona y lleva a una acción.
colors:
  mist-gray: "#f3f4f6"
  card-white: "#ffffff"
  card-recess: "#f9fafb"
  night-ink: "#111827"
  slate-ink: "#374151"
  muted-ink: "#6b7280"
  hairline: "#e5e7eb"
  hairline-strong: "#d1d5db"
  action-blue: "#2563eb"
  action-blue-deep: "#1d4ed8"
  action-blue-wash: "#dbeafe"
  confirm-green: "#15803d"
  confirm-green-wash: "#dcfce7"
  fault-red: "#b91c1c"
  fault-red-wash: "#fee2e2"
  level-verde: "#15803d"
  level-verde-wash: "#ecfdf3"
  level-verde-text: "#14532d"
  level-amarillo: "#facc15"
  level-amarillo-ink: "#422006"
  level-amarillo-wash: "#fefce8"
  level-amarillo-text: "#713f12"
  level-naranja: "#c2410c"
  level-naranja-wash: "#fff4ec"
  level-naranja-text: "#7c2d12"
  level-rojo: "#dc2626"
  level-rojo-wash: "#fef2f2"
  level-rojo-text: "#7f1d1d"
  whatsapp-green: "#0f7a40"
  whatsapp-green-deep: "#0b6434"
  point-acopio: "#2563eb"
  point-albergue: "#7c3aed"
  point-reparto: "#475569"
  point-salud: "#0e7490"
  rain-trace: "#e5e7eb"
  rain-light: "#93c5fd"
  rain-moderate: "#60a5fa"
  rain-steady: "#3b82f6"
  rain-heavy: "#1d4ed8"
  rain-torrential: "#1e3a8a"
typography:
  display:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "44px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  level-headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  body-small:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.2
  code:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.06em"
    fontFeature: "tnum"
rounded:
  tag: "6px"
  sm: "10px"
  md: "12px"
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
  button-secondary-hover:
    backgroundColor: "{colors.card-recess}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.action-blue-deep}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "{spacing.tap}"
  button-ghost-hover:
    backgroundColor: "{colors.action-blue-wash}"
  button-call:
    backgroundColor: "{colors.level-rojo}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-call-hover:
    backgroundColor: "{colors.fault-red}"
  button-whatsapp:
    backgroundColor: "{colors.whatsapp-green}"
    textColor: "{colors.card-white}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "{spacing.tap}"
  button-whatsapp-hover:
    backgroundColor: "{colors.whatsapp-green-deep}"
  button-small:
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "{spacing.tap-min}"
    typography: "{typography.body-small}"
  card:
    backgroundColor: "{colors.card-white}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
  weather-card-rojo:
    backgroundColor: "{colors.level-rojo-wash}"
    textColor: "{colors.level-rojo-text}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
  chip-level-verde:
    backgroundColor: "{colors.level-verde}"
    textColor: "{colors.card-white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "26px"
  chip-level-amarillo:
    backgroundColor: "{colors.level-amarillo}"
    textColor: "{colors.level-amarillo-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "26px"
  chip-level-naranja:
    backgroundColor: "{colors.level-naranja}"
    textColor: "{colors.card-white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "26px"
  chip-level-rojo:
    backgroundColor: "{colors.level-rojo}"
    textColor: "{colors.card-white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "26px"
  tag:
    backgroundColor: "{colors.card-recess}"
    textColor: "{colors.slate-ink}"
    rounded: "{rounded.tag}"
    padding: "0 8px"
    height: "24px"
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
  toast:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.mist-gray}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
  toast-error:
    backgroundColor: "{colors.fault-red}"
    textColor: "{colors.card-white}"
  tab-bar:
    backgroundColor: "{colors.card-white}"
    textColor: "{colors.muted-ink}"
    height: "60px"
---

# Design System: Alertas Lluvias

## Overview

**Creative North Star: "El pronóstico que avisa"**

Alertas Lluvias se ve y se toca como una app del clima de primera línea (la vara son las apps del clima de Google y de iPhone): fondo gris frío, tarjetas blancas de esquinas suaves, un solo azul de acción, íconos de trazo y números tabulares. La diferencia está en el orden de lectura: la tarjeta del tiempo dice primero el nivel de peligro de tu zona, en palabras y en color, y solo después la temperatura. El clima es el contexto; el peligro y la acción que sigue son el mensaje.

El sistema está hecho para la peor pantalla y la peor conexión: tipografía del sistema (ninguna fuente web que descargar), objetivos táctiles de 44 a 48 px, contraste AA en claro y en oscuro, y un tema oscuro equivalente para la noche y los cortes de luz. Rechaza el panel de emergencia gris con una alerta roja suelta, que asusta sin orientar, y rechaza el rosa de peligro o el amarillo de advertencia para cosas que no son riesgo (errores de carga, falta de señal).

**Key Characteristics:**
- El nivel de peligro manda: titular de nivel y chip sólido antes que la temperatura.
- Un solo azul de acción (#2563eb) para botones primarios, selección, enlaces y foco.
- Los cuatro colores de nivel son exclusivos del riesgo.
- Tarjetas blancas sobre gris frío, con sombra ambiental suave; claro y oscuro por `prefers-color-scheme`.
- Tipografía del sistema con números tabulares; íconos SVG de trazo uniforme.
- Mobile-first a 390 px; a partir de 900 px, navegación superior y dos columnas.

## Colors

Paleta de app de servicios: neutros grises fríos, un azul de acción y una escala de cuatro niveles de riesgo que solo aparece cuando hay riesgo.

### Primary
- **Azul de acción** (#2563eb): botones primarios, la tarjeta "Pedir ayuda", opciones seleccionadas, pestañas activas, anillo de foco (3 px), pasos completados de una entrega. Texto blanco encima en ambos temas (5,2:1).
- **Azul de acción profundo** (#1d4ed8): hover de botones primarios y texto azul (enlaces, "Ahora" en la tira de horas) en el tema claro. En oscuro el texto azul pasa a #93c5fd.
- **Lavado azul** (#dbeafe; oscuro #172b4d): fondo de la hora actual, ítem activo de la navegación superior, cajas de privacidad, fondo de íconos de fila, chip `lv-info`.

### Secondary
- **Escala de niveles** (verde #15803d, amarilla #facc15 con tinta #422006, naranja #c2410c, roja #dc2626): chips sólidos de nivel y el botón de llamada al 911. Cada nivel trae un lavado (`-wash`) para teñir la tarjeta del tiempo y un tono de texto (`-text`) para su titular. En oscuro la naranja sube a #ea580c y los lavados pasan a tonos casi negros del mismo matiz (#2c1214 para rojo).
- **Verde WhatsApp** (#0f7a40, hover #0b6434): solo el botón "Compartir por WhatsApp".
- **Puntos del mapa**: acopio azul (#2563eb), albergue violeta (#7c3aed), reparto pizarra (#475569), salud cian (#0e7490).

### Tertiary
- **Escala de lluvia** (#e5e7eb, #93c5fd, #60a5fa, #3b82f6, #1d4ed8, #1e3a8a): barras de mm por hora en la tira de horas y en el gráfico de 48 h. En oscuro la base vacía es #233149.

### Neutral
- **Gris niebla** (#f3f4f6; oscuro #0b1220): fondo de la página y `background_color` del manifiesto.
- **Blanco tarjeta** (#ffffff; oscuro #111a2b): tarjetas, barra superior, barra inferior, campos.
- **Tarjeta hundida** (#f9fafb; oscuro #162236): hover de filas, botón de ubicación, aviso sin señal, etiquetas neutras.
- **Tinta noche** (#111827; oscuro #f3f4f6), **tinta pizarra** (#374151; oscuro #d1d5db), **tinta apagada** (#6b7280; oscuro #9ca3af): texto principal, secundario y metadatos.
- **Filete** (#e5e7eb; oscuro #233149) y **filete fuerte** (#d1d5db; oscuro #31415e): separadores de fila y bordes de campos y botones secundarios.
- **Verde de confirmación** (#15803d / lavado #dcfce7) y **rojo de falla** (#b91c1c / lavado #fee2e2): estado verificado, éxito, error de campo, botón destructivo, aviso emergente de error.

### Named Rules
**The Risk-Only Rule.** Verde, amarilla, naranja y roja significan nivel de riesgo y nada más. Los puntos del mapa usan azul, violeta, pizarra y cian; los errores de carga y el aviso sin señal son superficies neutras (blanco o tarjeta hundida con filete), nunca rosa de peligro ni amarillo de advertencia.

**The Tinted Secondary Rule.** Sobre una tarjeta teñida por el nivel, el texto secundario se tiñe con el tono del nivel (`color-mix` del `-text` del nivel al 72-88 %), no gris; con `@supports not (color-mix)` vuelve a los grises de tinta pizarra y apagada.

**The One Blue Rule.** Hay un solo azul de acción. Si algo se puede tocar y es la acción principal, es #2563eb con texto blanco en los dos temas.

## Typography

**Display / Body / Label Fonts:** pila del sistema (system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif) para todo. Es una restricción del producto, no un gusto: cero bytes de fuente en conexiones malas, y la voz familiar de la app del clima de cada teléfono. Todos los números de datos usan `font-variant-numeric: tabular-nums`.

### Hierarchy
- **Display** (700, 44px, 1, -0.02em, tabular): solo la temperatura actual en la tarjeta del tiempo.
- **Headline** (700, 26px, 1.15, -0.02em): título de página (`.page-head h1`).
- **Level headline** (700, 22px, 1.2, -0.01em, `text-wrap: balance`): el titular de peligro de la tarjeta del tiempo, en el tono `-text` del nivel; también títulos de éxito y de inicio de sesión.
- **Title** (700, 18px, -0.01em): títulos de sección dentro de tarjetas; 20px en la hoja de ubicación.
- **Body** (400, 16px, 1.5): texto corrido, botones (600), campos; nunca menos de 16px en campos para evitar el zoom de iOS. Prosa limitada a 60-68ch.
- **Body small** (14px): metadatos, subtítulos de fila, origen del aviso, enlaces de sección.
- **Label** (700, 13px): chips de nivel; etiquetas a 12.5px/600, barra inferior a 12px.
- **Code** (700, 30px, 0.06em, tabular): el código de entrega ENT-XXXXXX; el campo de código usa mayúsculas y 0.08em.

## Layout

Mobile-first a 390 px. Contenedor de 1040px centrado con relleno lateral de 16px. Las vistas son una sola columna en rejilla con 16px de separación (`minmax(0, 1fr)` para que la tira de horas no ensanche la columna). La acción rápida es una cuadrícula 2×2 con 12px de separación y tarjetas de al menos 112px de alto.

Barra superior fija de 60px (marca a la izquierda, botón de ubicación en píldora a la derecha) y, en el celular, barra inferior fija de cinco pestañas de 60px con `safe-area-inset-bottom`. A partir de **900px** la barra inferior desaparece, la navegación pasa a píldoras en la barra superior y el inicio se abre en dos columnas (1.35fr / 1fr). Los formularios pasan a dos columnas a partir de 600px; la hoja de ubicación es hoja inferior por debajo de 600px.

Ritmo de espacio: 6 / 8 / 12 / 16 / 24px. Filas de lista de 64px de alto mínimo con 12px × 16px de relleno; días del pronóstico de 52px.

**The Danger-First Order Rule.** En el celular el inicio va en este orden de DOM: tarjeta del tiempo, acciones 2×2, próximas horas, alertas, consejos, puntos cercanos. Al cambiar de punto de corte se reubican los nodos (no se reordenan con CSS), para que el orden de foco y de lectura coincida con el visual.

**The Thumb Rule.** Ningún objetivo táctil mide menos de 44px; los botones y campos estándar miden 48px.

## Elevation & Depth

Profundidad ambiental y baja: las tarjetas flotan apenas sobre el gris niebla con una sombra suave desplazada hacia abajo, y nada más tiene sombra salvo lo que de verdad flota (avisos emergentes, la hoja de ubicación, el hover de las tarjetas de acción, los pines del mapa). En oscuro la sombra se vuelve negra y más densa porque la superficie ya separa por tono.

**Shadow Vocabulary**
- **card** (`0 1px 2px rgb(17 24 39 / 0.05), 0 4px 14px rgb(17 24 39 / 0.06)`; oscuro `0 1px 2px rgb(0 0 0 / 0.3), 0 4px 14px rgb(0 0 0 / 0.25)`): tarjetas, tarjetas de acción, mapa.
- **lifted** (`0 8px 28px rgb(17 24 39 / 0.14)`; oscuro `0 8px 28px rgb(0 0 0 / 0.45)`): avisos emergentes, hoja de ubicación, hover de tarjetas de acción.
- **focus field** (`0 0 0 3px` lavado azul): campo enfocado.
- **pin** (`0 2px 6px rgb(0 0 0 / 0.35)`) con borde blanco de 2px: pines del mapa.

## Shapes

Esquinas suaves y consistentes: 16px en tarjetas, mapa y tarjetas de acción; 12px en botones, campos, cajas de privacidad y error de formulario, ítems de la tira de horas y avisos emergentes; 10px en botones pequeños; 6px en etiquetas; 20px en la hoja de ubicación (solo arriba en el celular); píldora completa en chips de nivel, opciones, filtros, botón de ubicación y navegación superior. Los bordes son filetes de 1px; las filas se separan con filete superior, no con tarjetas anidadas. La marca es una gota blanca sobre un cuadrado azul de radio 8 (de 32).

## Components

### Buttons
Sólidos, sin degradados, siempre con ícono SVG de trazo de 20px a la izquierda cuando ayuda.
- **Primario**: azul de acción, texto blanco, 48px de alto, 0 18px, radio 12, peso 600. Hover azul profundo; activo escala 0.98; ocupado muestra un giro de 16px y opacidad 0.6; deshabilitado opacidad 0.6.
- **Secundario**: blanco con filete fuerte, tinta noche; hover tarjeta hundida.
- **Fantasma**: transparente, texto azul, hover lavado azul.
- **Peligro (destructivo)**: blanco con texto rojo de falla y filete fuerte.
- **Llamada (911)**: rojo de nivel #dc2626, texto blanco, hover #b91c1c. Es el único botón con color de nivel porque nace del nivel rojo.
- **WhatsApp**: verde #0f7a40, texto blanco, hover #0b6434; la etiqueta es siempre "Compartir por WhatsApp".
- **Pequeño**: 44px, 0 12px, 14px, radio 10.

### Chips and Tags
- **Chip de nivel**: píldora sólida de 26px, 13px/700, siempre con el nombre del nivel ("Alerta roja"), nunca solo color.
- **Etiqueta**: 24px, radio 6, 12.5px/600, neutra con filete; variantes `ok` (verde de confirmación), `warn` (lavado amarillo), `bad` (lavado rojo), `blue` (lavado azul). La urgencia de un pedido toma la escala de niveles (crítica sólida roja, alta lavado naranja, media lavado amarillo).

### Cards
Blanco tarjeta, radio 16, sombra card, 16px de relleno; variante `flush` sin relleno para listas de filas con título interior.

### Weather Card (Signature Component)
La pieza que define el sistema. Lleva arriba el **titular de nivel** (level headline en el tono `-text` del nivel) y el **chip de nivel** a la derecha; debajo, el origen (ubicación, o "aviso de los coordinadores") en texto secundario teñido. Cuando una alerta de los coordinadores subió el nivel, el titular es el título de esa alerta, nunca el genérico de lluvia, y el texto de "Compartir por WhatsApp" usa el mismo titular. Un filete teñido al 14 % separa el bloque del tiempo: ícono de 52px, temperatura display, condición 16/600 y detalle de 24 h en 14px. En nivel rojo el botón **Llamar al 911** vive dentro de la tarjeta. Cierra con la hora de actualización y "Pronóstico automático, no oficial". Fondo: blanco en verde; lavado del nivel en amarilla, naranja y roja.

### Action Tiles
Cuadrícula 2×2 de tarjetas de acción (112px mínimo, ícono de 28px arriba, título 16/700 y subtítulo 13px abajo). La primera, "Pedir ayuda", es azul de acción con texto blanco. Hover sombra lifted; activo escala 0.98.

### Hours Strip
Tira horizontal desplazable con encaje suave; cada hora en 56px (hora, ícono de 30px, temperatura 15/600, barra de 8×36px rellena con la escala de lluvia, mm). La hora actual lleva lavado azul y su etiqueta en azul.

### Inputs
48px, filete fuerte, radio 12, 10px 14px, 16px. Hover filete tinta apagada; foco borde azul más halo de 3px lavado azul; inválido borde rojo de falla y mensaje de 14px en rojo debajo. Las opciones son píldoras de 44px que, seleccionadas, pasan a azul de acción con texto blanco.

### Navigation
Barra inferior blanca de cinco pestañas (Inicio, Lluvia, Pedidos, Donar, Mapa), íconos de 24px trazo 1.8; la activa en azul, 700, trazo 2.2. En escritorio, píldoras de 15px en la barra superior con la activa sobre lavado azul. Pestañas del panel con subrayado azul de 3px.

### States
- **Sin señal**: franja en tarjeta hundida, tinta pizarra 600, centrada: "Sin señal. Mostramos los últimos datos guardados."
- **Error de carga**: caja blanca con filete fuerte, título en tinta noche y botón para reintentar.
- **Vacío**: centrado, ícono de 44px en tinta apagada, título 17px y texto de 40ch.
- **Carga**: esqueletos con brillo de tarjeta hundida a filete.
- **Seguimiento**: tres pasos (Registrada, En camino, Entregada) con barras de 6px que se llenan de azul; Cancelada en rojo de falla.

## Do's and Don'ts

### Do:
- **Do** abrir la tarjeta del tiempo con el titular de nivel (22px/700 en el tono del nivel) y el chip sólido con su nombre; la temperatura de 44px va después.
- **Do** usar el título de la alerta de los coordinadores como titular cuando esa alerta subió el nivel, y repetir ese mismo titular en el texto para WhatsApp.
- **Do** poner el botón "Llamar al 911" (rojo #dc2626, texto blanco) dentro de la tarjeta del tiempo en nivel rojo.
- **Do** mantener el orden de DOM del inicio igual al visual en cada punto de corte (900px), reubicando nodos en vez de reordenar con CSS.
- **Do** usar texto blanco sobre #2563eb en los dos temas, #0f7a40 para WhatsApp y #b91c1c para el aviso emergente de error.
- **Do** teñir el texto secundario de las tarjetas de nivel con `color-mix` y dejar el respaldo gris en `@supports not`.
- **Do** escribir en "nosotros" y tutear al lector, en español sencillo de Ecuador; nombrar los estados públicos de entrega Registrada, En camino, Entregada, Cancelada.
- **Do** mantener todos los objetivos táctiles en 44px o más (48px por defecto) y los campos en 16px.
- **Do** ofrecer siempre el tema oscuro equivalente desde los mismos tokens.

### Don't:
- **Don't** usar verde, amarillo, naranja o rojo de nivel para tipos de punto, errores, falta de señal o decoración.
- **Don't** pintar un error de carga o el aviso sin señal con rosa de peligro o amarillo de advertencia: son superficies neutras.
- **Don't** titular "Lluvia intensa" cuando la causa es otra (por ejemplo, el desborde de un río).
- **Don't** mostrar nombres, teléfonos ni coordenadas exactas en pantallas públicas; las ubicaciones de pedidos son aproximadas (~1 km).
- **Don't** dejar que el service worker guarde respuestas marcadas con `X-Private: 1`.
- **Don't** cargar fuentes web ni íconos como glifos de fuente; los íconos son SVG de trazo.
- **Don't** introducir un segundo color de acción ni texto gris sobre fondos teñidos por el nivel.
- **Don't** presentar el pronóstico como oficial; siempre "Pronóstico automático, no oficial" con remisión a INAMHI y Gestión de Riesgos.
