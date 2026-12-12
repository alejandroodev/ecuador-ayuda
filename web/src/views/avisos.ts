// Avisos: ofrecimientos, aceptaciones, entregas, mensajes y revisiones que te conciernen.
import { $, busy, html, mount, on, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { api, type Notification } from '../api';
import { emptyState, loadInto, pageHead } from '../components';
import { links } from '../links';
import { setUnread, state, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

const KIND_ICON: Record<string, string> = {
  propuesta: 'handshake',
  aceptado: 'check',
  rechazado: 'x',
  cancelado: 'x',
  entrega: 'truck',
  mensaje: 'chat',
  verificacion: 'shield',
  organizacion: 'building',
  denuncia: 'flag',
  vigencia: 'clock',
};

export async function avisosView({ root }: ViewContext) {
  mount(
    root,
    html`${pageHead('Avisos', 'Lo que pasó con tus publicaciones, entregas y mensajes.', html`<button class="btn btn-secondary btn-sm" type="button" data-read-all hidden>${icon('check')} Marcar todo como leído</button>`)}
      <div data-notifs></div>`,
  );
  await whenSessionLoaded();
  const box = $('[data-notifs]', root)!;
  if (!state.user && !links().length) {
    mount(
      box,
      emptyState('bell', 'No tienes avisos', 'Cuando publiques algo o coordines una entrega, aquí verás las novedades.', html`<a class="btn btn-secondary btn-sm" href="#/publicar">Publicar</a>`),
    );
    return;
  }
  const load = () =>
    loadInto(
      box,
      () => api.get<{ items: Notification[]; unread: number }>('/notifications'),
      (r) => {
        setUnread(r.unread);
        $('[data-read-all]', root)!.hidden = !r.unread;
        mount(
          box,
          r.items.length
            ? html`<div class="card flush"><ul class="rows">${r.items.map(
                (n) => html`<li><a class="row-link notif ${n.read_at ? '' : 'unread'}" href="${n.link || '#/mi'}" data-notif="${n.id}">
                  <span class="ico">${icon(KIND_ICON[n.kind] ?? 'bell')}</span>
                  <span class="row-main"><span class="row-title">${n.title}</span>${n.body ? html`<span class="row-sub">${n.body}</span>` : ''}
                    <span class="row-sub">${timeAgo(n.created_at)}</span></span>
                  ${n.read_at ? '' : html`<span class="dot-unread" aria-label="Sin leer"></span>`}
                  ${icon('chevron', 'chev')}</a></li>`,
              )}</ul></div>`
            : emptyState('bell', 'No tienes avisos', 'Cuando alguien ofrezca, acepte o te escriba, lo verás aquí.'),
        );
      },
      4,
    );
  void load();
  const offs = [
    on<MouseEvent>(root, 'click', '[data-notif]', (e, a) => {
      e.preventDefault();
      const href = a.getAttribute('href') ?? '#/mi';
      if (a.classList.contains('unread')) {
        void api
          .post<{ unread?: number }>('/notifications/read', { ids: [a.dataset.notif] })
          .then(() => setUnread(Math.max(0, state.unread - 1)))
          .catch(() => undefined);
      }
      navigate(href.replace(/^#/, ''));
    }),
    on(root, 'click', '[data-read-all]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await api.post('/notifications/read', {});
        setUnread(0);
        void load();
      } catch (err) {
        toast((err as Error).message, 'error');
      } finally {
        busy(btn as HTMLButtonElement, false);
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}
