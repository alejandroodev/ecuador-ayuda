---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: ["web/src"]
---

# Superficie: aplicación web Alertas Lluvias (todas las pantallas públicas y el panel)

- Alcance: `web/` completo. Inicio, Lluvia, Pedidos, Donar, Mapa, Seguimiento y Panel de coordinación.
- Modo: Operate.
- Público: familias afectadas en Ecuador, que usan celulares de gama baja con poca señal; también donantes y coordinadores (ver PRODUCT.md).
- Tarea principal: saber si hay peligro en mi zona y actuar (pedir ayuda, ir a un albergue, donar o seguir una entrega).
- Prueba: datos reales de Open-Meteo para la ubicación y datos reales de la API. No se inventan cifras ni organizaciones.
- Restricciones:
  - mobile-first, a 390 px de ancho
  - sin fuentes web (stack del sistema, por la conexión)
  - WCAG AA
  - los colores de nivel se reservan para el riesgo
  - el pronóstico no es oficial; remite a INAMHI y a Gestión de Riesgos
- Referencias de calidad (elegidas por el usuario): las apps del clima de Google y de iPhone.

## Direction contract

THESIS: Una app del clima de nivel Google o iPhone en la que la tarjeta del tiempo dice, antes que nada, el nivel de peligro de mi zona y lleva a una acción. Rechaza el panel de emergencia gris con una alerta roja suelta, que asusta sin orientar.

OWN-WORLD:
- Fondo gris frío claro (#F3F4F6) con tarjetas blancas de radio 16 y sombra suave desplazada hacia abajo; tinta #111827.
- Un solo azul de acción, #2563EB, para los botones primarios, la selección y los enlaces.
- La tarjeta del tiempo toma un tinte suave del nivel, con un chip de nivel sólido (verde, amarilla, naranja o roja) que siempre lleva el nombre.
- La lluvia por hora se muestra en la tira de horas con la escala de azules.
- Íconos SVG de trazo uniforme; tipografía del sistema con números tabulares. Tema oscuro equivalente para la noche y los cortes de luz.

STORY: El visitante abre la app y ve su ubicación, el nivel, la temperatura y la lluvia de las próximas horas. Lee qué hacer ahora y, con un toque, pide ayuda, encuentra el albergue más cercano, dona o sigue una entrega. Los coordinadores entran al Panel desde el pie de página.

FIRST VIEWPORT:
- Encabezado blanco con "Alertas Lluvias" y la ubicación a la derecha.
- Tarjeta del tiempo: ícono grande, temperatura de 44 px, condición, mm de hoy y chip de nivel.
- Tira horizontal de horas (hora, ícono, mm), desplazable, marcada desde "Ahora".
- Cuadrícula de 2×2 con Pedir ayuda, Donar, Mapa y Seguimiento.
- Lista de los puntos más cercanos con su distancia.
- Barra inferior: Inicio, Lluvia, Pedidos, Donar, Mapa.
- La acción principal es "Pedir ayuda": primera tarjeta de la cuadrícula, en azul.

FORM: estándar de la categoría (la salida fija que eligió el usuario) · seed:f1dd0eaf705099cd

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
