// Arranque: rutas, configuración, sesión, campana de avisos, cuenta, pie de página y modo sin conexión.
import { html, mount, on, timeAgo, toast, $ } from './dom';
import { icon } from './icons';
import { api, type Me, type PublicConfig } from './api';
import { isStaff, setConfig, setSession, setUnread, state, subscribe } from './state';
import { links } from './links';
import { dataSaver, pollEvery, saverPref, setSaver, slowNetwork, watchNetwork } from './saver';
import { render, route, startRouter, type View } from './router';
import { inicioView } from './views/inicio';
import { necesidadesView, donacionesView } from './views/lista';
import { necesidadView, donacionView } from './views/ficha';

// Las pantallas menos visitadas (y el mapa, con Leaflet) se cargan al abrirlas: la portada pesa menos.
const lazy =
  <M>(load: () => Promise<M>, pick: (m: M) => View): View =>
  async (ctx) =>
    pick(await load())(ctx);

const publicar = () => import('./views/publicar');
const organizaciones = () => import('./views/organizaciones');
const entrega = () => import('./views/entrega');
const centro = () => import('./views/centro');
const inventario = () => import('./views/inventario');
const mensajes = () => import('./views/mensajes');
const zonas = () => import('./views/zonas');
const cuenta = () => import('./views/cuenta');

route('/', 'inicio', '', inicioView);
// Con ahorro de datos, el mapa (Leaflet y sus imágenes) no se descarga: se muestra una lista de lo cercano.
// Si se pide ver un punto concreto o el mapa a propósito (?ver=mapa), se abre igual.
route('/mapa', 'mapa', 'Mapa', async (ctx) => {
  const wantsMap = ['ver', 'necesidad', 'donacion', 'centro'].some((k) => ctx.query.has(k));
  if (dataSaver() && !wantsMap) return (await import('./views/cerca')).cercaView(ctx);
  return (await import('./views/mapa')).mapaView(ctx);
});
route('/necesidades', 'necesidades', 'Necesidades', necesidadesView);
route('/donaciones', 'donaciones', 'Donaciones', donacionesView);
route('/necesidad/:id', 'necesidades', 'Necesidad', necesidadView);
route('/zonas', 'necesidades', 'Por zona', lazy(zonas, (m) => m.zonasView));
route('/zona/:prov/:canton', 'necesidades', 'Zona', lazy(zonas, (m) => m.zonaView));
route('/donacion/:id', 'donaciones', 'Donación', donacionView);
route('/publicar', 'publicar', 'Publicar', lazy(publicar, (m) => m.publicarView));
route('/publicar/necesidad', 'publicar', 'Publicar una necesidad', lazy(publicar, (m) => m.publicarNecesidadView));
route('/publicar/donacion', 'publicar', 'Publicar una donación', lazy(publicar, (m) => m.publicarDonacionView));
route('/gestionar/:tipo/:id', 'mi', 'Gestionar', lazy(() => import('./views/gestionar'), (m) => m.gestionarView));
route('/ofrecer/:id', 'necesidades', 'Quiero ayudar', lazy(() => import('./views/ofrecer'), (m) => m.ofrecerView));
route('/pedir/:id', 'donaciones', 'Pedir una donación', lazy(() => import('./views/pedir'), (m) => m.pedirView));
route('/entrega/nueva', 'mi', 'Programar entrega', lazy(entrega, (m) => m.nuevaEntregaView));
route('/entrega/:id', 'mi', 'Entrega', lazy(entrega, (m) => m.entregaView));
route('/llamar', 'publicar', 'Hacer un llamado', lazy(() => import('./views/llamados'), (m) => m.llamarView));
route('/llamado/:id', 'llamados', 'Llamado', lazy(() => import('./views/llamados'), (m) => m.llamadoView));
route('/llamados', 'llamados', 'Llamados', lazy(() => import('./views/llamados'), (m) => m.llamadosView));
route('/marcar', 'publicar', 'Marcar una entrega', lazy(() => import('./views/marcar'), (m) => m.marcarView));
route('/marca/:id', 'mapa', 'Entrega marcada', lazy(() => import('./views/marcar'), (m) => m.marcaView));
route('/seguimiento', 'seguimiento', 'Seguir una entrega', lazy(() => import('./views/seguimiento'), (m) => m.seguimientoView));
route('/seguimiento/:code', 'seguimiento', 'Seguimiento', lazy(() => import('./views/seguimiento'), (m) => m.seguimientoView));
route('/organizaciones', 'organizaciones', 'Organizaciones', lazy(organizaciones, (m) => m.organizacionesView));
route('/organizaciones/nueva', 'organizaciones', 'Registrar organización', lazy(organizaciones, (m) => m.organizacionFormView));
route('/organizacion/:id', 'organizaciones', 'Organización', lazy(organizaciones, (m) => m.organizacionView));
route('/organizacion/:id/editar', 'organizaciones', 'Editar organización', lazy(organizaciones, (m) => m.organizacionFormView));
route('/centro/nuevo', 'mapa', 'Agregar centro', lazy(centro, (m) => m.centroFormView));
route('/centro/:id', 'mapa', 'Centro', lazy(centro, (m) => m.centroView));
route('/centro/:id/editar', 'mapa', 'Editar centro', lazy(centro, (m) => m.centroFormView));
route('/centro/:id/inventario', 'mapa', 'Inventario', lazy(inventario, (m) => m.inventarioView));
route('/centro/:id/entrada', 'mapa', 'Registrar entrada', lazy(inventario, (m) => m.entradaView));
route('/centro/:id/salida', 'mapa', 'Registrar salida', lazy(inventario, (m) => m.salidaView));
route('/estadisticas', 'estadisticas', 'Estadísticas', lazy(() => import('./views/estadisticas'), (m) => m.estadisticasView));
route('/voluntariado', 'voluntariado', 'Voluntariado', lazy(() => import('./views/voluntariado'), (m) => m.voluntariadoView));
route('/mensajes', 'mensajes', 'Mensajes', lazy(mensajes, (m) => m.mensajesView));
route('/mensajes/:id', 'mensajes', 'Mensajes', lazy(mensajes, (m) => m.hiloView));
route('/avisos', 'avisos', 'Avisos', lazy(() => import('./views/avisos'), (m) => m.avisosView));
route('/entrar', 'mi', 'Entrar', lazy(cuenta, (m) => m.entrarView));
route('/mi', 'mi', 'Mi espacio', lazy(cuenta, (m) => m.miView));
route('/coordinacion', 'coordinacion', 'Coordinación', lazy(() => import('./views/coordinacion'), (m) => m.coordinacionView));
route('/privacidad', 'privacidad', 'Privacidad', lazy(() => import('./views/privacidad'), (m) => m.privacidadView));

function renderAccount() {
  const a = $<HTMLAnchorElement>('#account')!;
  const u = state.user;
  a.href = u ? '#/mi' : links().length ? '#/mi' : '#/entrar';
  mount(a, html`${icon('user')}<span class="account-label">${u ? u.name.split(' ')[0] : links().length ? 'Mi espacio' : 'Entrar'}</span>`);
  a.setAttribute('aria-label', u ? `Mi espacio (${u.name})` : links().length ? 'Mi espacio' : 'Entrar o crear cuenta');
}

function renderBell() {
  const b = $<HTMLAnchorElement>('#bell')!;
  const n = state.unread;
  b.hidden = !state.user && !links().length;
  mount(b, html`${icon('bell')}${n ? html`<span class="bell-badge num">${n > 99 ? '99+' : n}</span>` : ''}`);
  b.setAttribute('aria-label', n ? `Avisos: ${n} sin leer` : 'Avisos');
}

// Pie de página: emergencia primero, luego las secciones en dos grupos, el ahorro de datos y la firma.
function renderFooter() {
  const c = state.config;
  mount(
    $('#foot')!,
    html`<section class="foot-emergency" aria-labelledby="foot-emergency-title">
        <span class="ico" aria-hidden="true">${icon('phone')}</span>
        <div class="foot-emergency-body">
          <h2 class="foot-emergency-title" id="foot-emergency-title">¿Hay riesgo para la vida?</h2>
          <p>Llama al <b class="num">${c.emergencyPhone}</b>. Esta página coordina ayuda comunitaria; no reemplaza a los servicios de emergencia.</p>
          <a class="btn btn-secondary btn-sm" href="tel:${c.emergencyPhone}">Llamar al ${c.emergencyPhone}</a>
        </div>
      </section>
      <nav class="foot-nav" aria-label="Más secciones">
        <div class="foot-group">
          <h2 class="foot-head" id="foot-participa">Participa</h2>
          <ul aria-labelledby="foot-participa">
            <li><a href="#/voluntariado">Voluntariado</a></li>
            <li><a href="#/organizaciones">Organizaciones</a></li>
            <li><a href="#/seguimiento">Seguir una entrega</a></li>
          </ul>
        </div>
        <div class="foot-group">
          <h2 class="foot-head" id="foot-pagina">Sobre esta página</h2>
          <ul aria-labelledby="foot-pagina">
            <li><a href="#/estadisticas">Estadísticas</a></li>
            <li><a href="#/privacidad">Privacidad</a></li>
            <li>${isStaff() ? html`<a href="#/coordinacion">Coordinación</a>` : html`<a href="#/entrar?next=${encodeURIComponent('/coordinacion')}">Acceso del equipo</a>`}</li>
          </ul>
        </div>
      </nav>
      <div class="saver-row">
        <button class="saver-toggle" type="button" data-saver-toggle aria-pressed="${String(dataSaver())}" aria-describedby="saver-hint"><span>Ahorro de datos</span><span class="switch" aria-hidden="true"></span></button>
        <p class="saver-hint" id="saver-hint">${dataSaver()
          ? saverPref() === 'auto'
            ? 'Activado porque tu señal es lenta: lista en lugar del mapa y fotos solo al tocarlas.'
            : 'Activado: lista en lugar del mapa y fotos solo al tocarlas.'
          : 'Úsalo si tu señal es lenta o te quedan pocos datos.'}</p>
      </div>
      <p class="foot-sign">Ecuador Ayuda · Coordinación de ayuda humanitaria</p>`,
  );
}

// ---------- Señal lenta: se muestra lo guardado y se ofrece actualizar cuando llega lo nuevo ----------
let staleSince: string | null = null;
let freshReady = false;

function staleNote(): HTMLElement {
  let note = $('#stale-note');
  if (!note) {
    note = document.createElement('div');
    note.id = 'stale-note';
    note.className = 'stale-note';
    note.setAttribute('role', 'status');
    note.hidden = true;
    $('#offline')!.after(note);
  }
  return note;
}

function renderStale() {
  const note = staleNote();
  // Sin señal ya avisa la franja de "Sin señal".
  note.hidden = !staleSince || !navigator.onLine;
  if (note.hidden) return;
  mount(
    note,
    freshReady
      ? html`<span>Ya llegó lo más reciente.</span><button class="btn btn-ghost btn-sm" type="button" data-fresh-load>${icon('refresh')} Actualizar</button>`
      : html`<span>La señal está lenta: te mostramos lo guardado ${timeAgo(staleSince!)}. Lo nuevo está en camino.</span>`,
  );
}

/** Aviso, una vez por visita, de que el ahorro se activó solo porque la señal es lenta. */
function renderSaverNote() {
  let note = $('#saver-note');
  if (!note) {
    note = document.createElement('div');
    note.id = 'saver-note';
    note.className = 'saver-note';
    note.setAttribute('role', 'status');
    $('#offline')!.after(note);
  }
  const show = saverPref() === 'auto' && slowNetwork() && !sessionStorage.getItem('ea.saver-note');
  note.hidden = !show;
  if (show)
    mount(
      note,
      html`<span>Tu señal es lenta: activamos el ahorro de datos (lista en lugar del mapa, fotos al tocarlas).</span>
        <button class="btn btn-ghost btn-sm" type="button" data-saver-off>Desactivar</button>
        <button class="btn btn-ghost btn-sm" type="button" data-saver-ok>Entendido</button>`,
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

// Campana: se consulta cada minuto mientras la página está visible y hay algo que vigilar.
async function pollUnread() {
  if (document.visibilityState !== 'visible' || (!state.user && !links().length)) return;
  try {
    const r = await api.get<{ unread: number }>('/notifications/count');
    setUnread(r.unread);
  } catch {
    /* sin señal: se reintenta luego */
  }
}

renderAccount();
renderBell();
renderFooter();
watchConnection();
watchNetwork();
renderSaverNote();
/** Botón de ahorro de datos en la barra superior del celular. */
function renderSaverTop() {
  const b = $<HTMLButtonElement>('#saver-top')!;
  b.setAttribute('aria-pressed', String(dataSaver()));
  b.setAttribute('aria-label', `Ahorro de datos: ${dataSaver() ? 'activado' : 'desactivado'}`);
  b.title = b.getAttribute('aria-label')!;
}
renderSaverTop();
window.addEventListener('ea:saver', () => {
  renderFooter();
  renderSaverNote();
  renderSaverTop();
});
on(document, 'click', '[data-saver-top]', () => {
  setSaver(!dataSaver());
  toast(dataSaver() ? 'Ahorro de datos activado: lista en lugar del mapa y fotos solo al tocarlas.' : 'Ahorro de datos desactivado.');
});
on(document, 'click', '[data-saver-toggle]', () => setSaver(!dataSaver()));
window.addEventListener('ea:stale', (e) => {
  const { savedAt } = (e as CustomEvent<{ savedAt: string }>).detail;
  // Si varias partes de la pantalla llegaron de la copia, se cuenta la más vieja.
  if (!staleSince || savedAt < staleSince) staleSince = savedAt;
  freshReady = false;
  renderStale();
});
navigator.serviceWorker?.addEventListener('message', (e) => {
  if ((e.data as { type?: string } | null)?.type !== 'ea:fresh' || !staleSince) return;
  freshReady = true;
  renderStale();
});
on(document, 'click', '[data-fresh-load]', () => {
  staleSince = null;
  freshReady = false;
  renderStale();
  void render();
});
window.addEventListener('hashchange', () => {
  staleSince = null;
  freshReady = false;
  renderStale();
});
window.addEventListener('online', renderStale);
window.addEventListener('offline', renderStale);
on(document, 'click', '[data-saver-off]', () => {
  sessionStorage.setItem('ea.saver-note', '1');
  setSaver(false);
});
on(document, 'click', '[data-saver-ok]', () => {
  sessionStorage.setItem('ea.saver-note', '1');
  renderSaverNote();
});
// Fotos con ahorro de datos: se descargan al tocar «Ver foto» (la miniatura; la grande, si se toca otra vez).
on(document, 'click', '[data-photo-src]', (e, btn) => {
  e.preventDefault();
  const img = document.createElement('img');
  img.src = btn.dataset.photoSrc!;
  img.alt = btn.dataset.photoAlt ?? '';
  img.decoding = 'async';
  const full = btn.dataset.photoFull;
  if (full) {
    const a = document.createElement('a');
    a.href = full;
    a.target = '_blank';
    a.rel = 'noopener';
    a.append(img);
    btn.replaceWith(a);
  } else {
    btn.replaceWith(img);
  }
});
subscribe('user', () => {
  renderAccount();
  renderBell();
  renderFooter();
  void pollUnread();
});
subscribe('unread', renderBell);
subscribe('config', renderFooter);
window.addEventListener('hashchange', () => {
  renderAccount();
  renderBell();
});
window.addEventListener('ea:links', () => {
  renderAccount();
  renderBell();
});
document.addEventListener('visibilitychange', () => void pollUnread());
// Cada minuto (cada 3 con ahorro de datos).
const pollLoop = () => setTimeout(() => void pollUnread().finally(pollLoop), pollEvery(60_000, 180_000));
pollLoop();

api
  .get<PublicConfig>('/config')
  .then(setConfig)
  .catch(() => setConfig(null));
api
  .get<Me>('/auth/me')
  .then((me) => setSession(me))
  .catch(() => setSession(null));

startRouter();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
