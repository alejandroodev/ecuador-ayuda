// Mensajes entre las partes (y consultas sobre una publicación). Se actualizan cada 15 s mientras la pantalla está visible.
import { $, busy, fmtDateTime, html, listen, mount, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { pollEvery } from '../saver';
import { api, ApiError, type ConversationRow, type Thread } from '../api';
import { backLink, bindReport, emptyState, errorBox, loadInto, pageHead, reportButton, skeletonRows } from '../components';
import { readForm } from '../forms';
import { links } from '../links';
import { state, whenSessionLoaded } from '../state';
import type { ViewContext } from '../router';

const SIDE_LABEL: Record<string, string> = { beneficiario: 'Quien recibe', donante: 'Quien dona', consulta: 'Consulta', coordinacion: 'Coordinación' };

export async function mensajesView({ root }: ViewContext) {
  mount(root, html`${pageHead('Mensajes', 'Conversaciones con quienes coordinas ayuda.')}<div data-convs></div>`);
  await whenSessionLoaded();
  const box = $('[data-convs]', root)!;
  if (!state.user && !links().length) {
    mount(
      box,
      emptyState(
        'chat',
        'Aún no tienes mensajes',
        'Cuando coordines una entrega o alguien pregunte por tu publicación, las conversaciones aparecerán aquí.',
        html`<a class="btn btn-secondary btn-sm" href="#/entrar?next=${encodeURIComponent('/mensajes')}">Entrar</a>`,
      ),
    );
    return;
  }
  loadInto(
    box,
    () => api.get<{ items: ConversationRow[] }>('/conversations'),
    (r) =>
      mount(
        box,
        r.items.length
          ? html`<div class="card flush"><ul class="rows">${r.items.map(
              (c) => html`<li><a class="row-link" href="#/mensajes/${c.id}">
                <span class="ico">${icon('chat')}</span>
                <span class="row-main"><span class="row-title">${[c.need_title, c.donation_title].filter(Boolean).join(' · ') || 'Conversación'}</span>
                  <span class="row-sub">${c.last_body ?? 'Sin mensajes todavía'}</span>
                  <span class="row-sub">${timeAgo(c.last_message_at)}</span></span>
                ${c.unread ? html`<span class="badge num" aria-label="${c.unread} sin leer">${c.unread}</span>` : ''}
                ${icon('chevron', 'chev')}</a></li>`,
            )}</ul></div>`
          : emptyState('chat', 'Aún no tienes mensajes', 'Cuando coordines una entrega o alguien pregunte por tu publicación, las conversaciones aparecerán aquí.'),
      ),
    4,
  );
}

export function hiloView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(4));
  let thread: Thread | null = null;
  let timer = 0;
  let offs: (() => void)[] = [];
  let lastCount = -1;

  const drawMessages = (t: Thread) => {
    const list = $('[data-msgs]', root);
    if (!list) return;
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    mount(
      list,
      t.messages.length
        ? html`${t.messages.map(
            (m) => html`<li class="msg ${m.mine ? 'mine' : ''}">
              <span class="msg-who small">${m.mine ? 'Tú' : m.sender_label || SIDE_LABEL[m.sender_side] || ''}</span>
              <p class="msg-body pre">${m.body}</p>
              <time class="msg-time small" datetime="${m.created_at}">${fmtDateTime(m.created_at)}</time>
              ${!m.mine ? html`<span class="msg-report">${reportButton('message', m.id, 'Denunciar')}</span>` : ''}
            </li>`,
          )}`
        : html`<li class="muted small center">Escribe el primer mensaje.</li>`,
    );
    if (atBottom || lastCount === -1 || t.messages.length > lastCount) list.scrollTop = list.scrollHeight;
    lastCount = t.messages.length;
  };

  const first = (t: Thread) => {
    thread = t;
    const title = [t.need?.title, t.donation?.title].filter(Boolean).join(' · ') || 'Conversación';
    document.title = `${title} · Mensajes · Ecuador Ayuda`;
    mount(
      root,
      html`${backLink('#/mensajes', 'Mensajes')}
        <div class="card chat">
          <header class="chat-head">
            <h1 class="chat-title">${t.inquiry ? 'Consulta sobre ' : ''}${title}</h1>
            <p class="small muted">${t.need ? html`<a href="#/necesidad/${t.need.id}">Ver necesidad</a>` : ''}${t.need && t.donation ? ' · ' : ''}${t.donation ? html`<a href="#/donacion/${t.donation.id}">Ver donación</a>` : ''}</p>
          </header>
          <ol class="msgs plain" data-msgs aria-live="polite" aria-label="Mensajes"></ol>
          <form class="chat-form" data-send>
            <label class="sr" for="msg-body">Escribe un mensaje</label>
            <textarea class="textarea" id="msg-body" name="body" rows="2" maxlength="1000" required placeholder="Escribe un mensaje…"></textarea>
            <button class="btn btn-primary" type="submit" aria-label="Enviar">${icon('send')}</button>
          </form>
          <p class="hint">${icon('lock', 'inline-ico')} Solo lo ven las partes y, si hay una denuncia, el equipo de verificación. No compartas datos bancarios.</p>
        </div>`,
    );
    drawMessages(t);
    const form = $<HTMLFormElement>('[data-send]', root)!;
    const ta = $<HTMLTextAreaElement>('textarea', form)!;
    offs = [
      bindReport(root),
      listen<SubmitEvent>(form, 'submit', async (e) => {
        e.preventDefault();
        const body = readForm(form).body;
        if (!body) return;
        const btn = $<HTMLButtonElement>('button', form);
        busy(btn);
        try {
          await api.post(`/conversations/${id}/messages`, { body });
          ta.value = '';
          await refresh();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
        } finally {
          busy(btn, false);
          ta.focus();
        }
      }),
      listen<KeyboardEvent>(ta, 'keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit();
      }),
    ];
  };

  const refresh = async () => {
    try {
      const t = await api.get<Thread>(`/conversations/${id}`);
      thread = t;
      drawMessages(t);
    } catch {
      /* se reintenta en el siguiente ciclo */
    }
  };

  const schedule = () => {
    clearInterval(timer);
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, pollEvery(15_000, 60_000));
  };

  void (async () => {
    try {
      first(await api.get<Thread>(`/conversations/${id}`));
      schedule();
    } catch (err) {
      mount(root, html`${backLink('#/mensajes', 'Mensajes')}${errorBox(err)}`);
      if (err instanceof ApiError && err.status === 403 && !state.user) {
        root.insertAdjacentHTML('beforeend', html`<p><a class="btn btn-primary" href="#/entrar?next=${encodeURIComponent(`/mensajes/${id}`)}">Entrar</a></p>`.__html);
      }
    }
  })();
  const onVis = () => document.visibilityState === 'visible' && thread && void refresh();
  document.addEventListener('visibilitychange', onVis);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVis);
    offs.forEach((o) => o());
  };
}
