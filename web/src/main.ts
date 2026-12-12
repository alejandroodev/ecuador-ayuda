// Arranque: rutas, configuración, sesión, botón de ubicación, pie de página y modo sin conexión.
import { html, mount, $ } from './dom';
import { icon } from './icons';
import { api, type PublicConfig, type SessionUser } from './api';
import { setConfig, setUser, state, subscribe } from './state';
import { route, startRouter, type View } from './router';
import { openLocationSheet } from './locationSheet';
import { inicioView } from './views/inicio';
import { lluviaView } from './views/lluvia';
import { pedidosView, nuevoPedidoView } from './views/pedidos';
import { donarView, nuevaDonacionView } from './views/donar';
import { seguimientoView } from './views/seguimiento';

// El mapa (Leaflet) y el panel se cargan solo cuando se abren: la portada pesa menos en celulares.
const lazy =
  (load: () => Promise<View>): View =>
  async (ctx) =>
    (await load())(ctx);

route('/', 'inicio', '', inicioView);
route('/lluvia', 'lluvia', 'Lluvia', lluviaView);
route('/pedidos', 'pedidos', 'Pedidos de ayuda', pedidosView);
route('/pedidos/nuevo', 'pedidos', 'Pedir ayuda', nuevoPedidoView);
route('/donar', 'donar', 'Donar', donarView);
route('/donar/nuevo', 'donar', 'Ofrecer una donación', nuevaDonacionView);
route('/mapa', 'mapa', 'Mapa', lazy(async () => (await import('./views/mapa')).mapaView));
route('/seguimiento', 'seguimiento', 'Seguir una entrega', seguimientoView);
route('/seguimiento/:code', 'seguimiento', 'Seguimiento', seguimientoView);
route('/panel', 'panel', 'Panel', lazy(async () => (await import('./views/panel')).panelView));

function renderLocButton() {
  const btn = $('#loc-btn')!;
  const name = state.location?.name;
  mount(btn, html`${icon('pin')}<span>${name ?? 'Elegir ubicación'}</span>`);
  btn.setAttribute('aria-label', name ? `Ubicación: ${name}. Cambiar` : 'Elegir ubicación');
}

function renderFooter() {
  const c = state.config;
  mount(
    $('#foot')!,
    html`<p>El pronóstico es automático (Open-Meteo) y no reemplaza los avisos oficiales. Sigue siempre a
        <a href="${c.officialAlertsUrl}" target="_blank" rel="noopener">${c.officialAlertsName}</a>.</p>
      <div class="foot-links">
        <a href="tel:${c.emergencyPhone}">Emergencias: <b>${c.emergencyPhone}</b></a>
        <a href="#/seguimiento">Seguir una entrega</a>
        <a href="#/panel">Acceso coordinadores</a>
      </div>`,
  );
}

function watchConnection() {
  const banner = $('#offline')!;
  const update = () => {
    banner.hidden = navigator.onLine;
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

renderLocButton();
renderFooter();
watchConnection();
subscribe('location', renderLocButton);
subscribe('config', renderFooter);
$('#loc-btn')!.addEventListener('click', () => openLocationSheet());

api
  .get<PublicConfig>('/config')
  .then(setConfig)
  .catch(() => setConfig(null));
api
  .get<{ user: SessionUser | null }>('/auth/me')
  .then((r) => r.user && setUser(r.user))
  .catch(() => undefined);

startRouter();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
