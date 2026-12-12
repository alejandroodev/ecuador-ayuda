// Cuenta: entrar o registrarse, y el panel personal (mis publicaciones, entregas, perfil, organizaciones).
import { $, $$, busy, html, listen, mount, on, timeAgo, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, type DeliveryListRow, type Me, type MyPub } from '../api';
import {
  askDialog,
  deliveryStatusTag,
  emptyState,
  itemsSummary,
  loadInto,
  pageHead,
  placeOf,
  pubStatusTag,
  skeletonRows,
  staleTag,
  verificationTag,
} from '../components';
import { consentField, honeypot, mountTurnstile, readForm, showFormError } from '../forms';
import { kindPath, links } from '../links';
import { isStaff, setSession, setUnread, state, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

const safeNext = (v: string | null) => (v && /^\/[\w\-/?=&%.]*$/.test(v) && !v.startsWith('//') ? v : '/mi');

async function refreshSession() {
  const me = await api.get<Me>('/auth/me').catch(() => null);
  setSession(me);
}

export async function entrarView({ root, query }: ViewContext) {
  const next = safeNext(query.get('next'));
  const tab = query.get('modo') === 'registro' ? 'registro' : 'entrar';
  await whenSessionLoaded();
  if (state.user) {
    navigate(next);
    return;
  }
  const pending = links().length;
  mount(
    root,
    html`<div class="auth-wrap">
      ${pageHead('Tu cuenta', 'No necesitas cuenta para pedir u ofrecer ayuda. Con una cuenta ves todo en un lugar, recibes mensajes y puedes representar a una organización.')}
      <div class="seg seg-wide" role="tablist" aria-label="Entrar o registrarse">
        <button class="seg-btn" type="button" role="tab" id="t-in" aria-controls="p-in" aria-selected="${String(tab === 'entrar')}" data-tab="entrar">Entrar</button>
        <button class="seg-btn" type="button" role="tab" id="t-reg" aria-controls="p-reg" aria-selected="${String(tab === 'registro')}" data-tab="registro">Crear cuenta</button>
      </div>
      <form class="card form" id="p-in" role="tabpanel" aria-labelledby="t-in" data-login ${tab === 'entrar' ? '' : 'hidden'}>
        <div class="field"><label for="l-email">Correo</label><input class="input" id="l-email" name="email" type="email" autocomplete="username" required /></div>
        <div class="field"><label for="l-pass">Contraseña</label><input class="input" id="l-pass" name="password" type="password" autocomplete="current-password" required /></div>
        <div><button class="btn btn-primary" type="submit">Entrar</button></div>
        <p class="hint">¿Olvidaste tu contraseña? Escribe al equipo de coordinación de tu zona: puede restablecerla.</p>
      </form>
      <form class="card form" id="p-reg" role="tabpanel" aria-labelledby="t-reg" data-register ${tab === 'registro' ? '' : 'hidden'}>
        <div class="field"><label for="r-name">Tu nombre</label><input class="input" id="r-name" name="name" autocomplete="name" required minlength="2" maxlength="80" /></div>
        <div class="field"><label for="r-email">Correo</label><input class="input" id="r-email" name="email" type="email" autocomplete="email" required /></div>
        <div class="field"><label for="r-pass">Contraseña</label><input class="input" id="r-pass" name="password" type="password" autocomplete="new-password" required minlength="8" />
          <span class="hint">Al menos 8 caracteres.</span></div>
        <div class="field"><label for="r-phone">Teléfono <span class="hint">(opcional, privado)</span></label><input class="input" id="r-phone" name="phone" inputmode="tel" autocomplete="tel" maxlength="24" /></div>
        ${consentField()}
        ${honeypot()}
        <div data-turnstile></div>
        <div><button class="btn btn-primary" type="submit">Crear cuenta</button></div>
      </form>
      ${pending ? html`<p class="notice">${icon('link')}<span>Tienes ${pending === 1 ? 'una publicación' : `${pending} publicaciones`} hechas sin cuenta en este teléfono. Al entrar podrás vincularlas.</span></p>` : ''}
    </div>`,
  );
  const login = $<HTMLFormElement>('[data-login]', root)!;
  const reg = $<HTMLFormElement>('[data-register]', root)!;
  let turnstile: Promise<() => string | undefined> | null = null;
  if (tab === 'registro') turnstile = mountTurnstile($('[data-turnstile]', reg)!);

  const done = async () => {
    await refreshSession();
    if (links().length) {
      try {
        const r = await api.post<{ needs: number; donations: number }>('/auth/claim');
        const n = r.needs + r.donations;
        if (n) toast(n === 1 ? 'Vinculamos 1 publicación a tu cuenta.' : `Vinculamos ${n} publicaciones a tu cuenta.`);
      } catch {
        /* se puede vincular luego desde Mi cuenta */
      }
    }
    navigate(next);
  };

  const offs = [
    on(root, 'click', '[data-tab]', (_e, btn) => {
      const t = btn.dataset.tab;
      $$('[data-tab]', root).forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      login.hidden = t !== 'entrar';
      reg.hidden = t !== 'registro';
      if (t === 'registro' && !turnstile) turnstile = mountTurnstile($('[data-turnstile]', reg)!);
      ($(t === 'registro' ? '#r-name' : '#l-email', root) as HTMLInputElement | null)?.focus();
    }),
    listen<SubmitEvent>(login, 'submit', async (e) => {
      e.preventDefault();
      if (!login.reportValidity()) return;
      const btn = $<HTMLButtonElement>('button[type=submit]', login);
      busy(btn);
      showFormError(login, null);
      try {
        await api.post('/auth/login', readForm(login));
        await done();
      } catch (err) {
        busy(btn, false);
        showFormError(login, err instanceof ApiError ? err.message : 'No se pudo entrar.');
      }
    }),
    listen<SubmitEvent>(reg, 'submit', async (e) => {
      e.preventDefault();
      if (!reg.reportValidity()) return;
      const v = readForm(reg);
      const btn = $<HTMLButtonElement>('button[type=submit]', reg);
      busy(btn);
      showFormError(reg, null);
      try {
        const token = turnstile ? (await turnstile)() : undefined;
        await api.post('/auth/register', {
          name: v.name,
          email: v.email,
          password: v.password,
          phone: v.phone,
          consent: v.consent === 'on',
          turnstile_token: token,
          website: v.website,
        });
        await done();
      } catch (err) {
        busy(btn, false);
        showFormError(reg, err instanceof ApiError ? err.message : 'No se pudo crear la cuenta.');
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}

function myPubRow(p: MyPub) {
  const path = kindPath(p.kind);
  return html`<li><a class="row-link" href="#/gestionar/${path}/${p.id}">
    <span class="ico">${icon(p.kind === 'need' ? 'hand' : 'heart')}</span>
    <span class="row-main"><span class="row-title">${p.title}</span>
      <span class="row-sub">${itemsSummary(p.items)}</span>
      <span class="row-sub">${placeOf(p)} · ${timeAgo(p.updated_at)}${p.via === 'enlace' ? ' · con enlace' : p.via === 'organizacion' ? ' · de tu organización' : ''}</span>
      <span class="row-tags">${pubStatusTag(p.kind, p.status)}${p.stale ? staleTag() : ''}${p.hidden ? html`<span class="tag bad">Oculta</span>` : ''}
        ${p.proposals_waiting ? html`<span class="tag warn">${p.proposals_waiting} por responder</span>` : ''}</span></span>
    ${icon('chevron', 'chev')}</a></li>`;
}

export async function miView({ root }: ViewContext) {
  mount(root, skeletonRows(5));
  await whenSessionLoaded();
  const u = state.user;
  const local = links();
  if (!u && !local.length) {
    mount(
      root,
      html`${pageHead('Mi espacio')}
        ${emptyState(
          'user',
          'Aún no publicaste nada desde este teléfono',
          'Lo que publiques aparecerá aquí, con o sin cuenta.',
          html`<div class="btn-row"><a class="btn btn-primary" href="#/publicar">Publicar</a><a class="btn btn-secondary" href="#/entrar">Entrar</a></div>`,
        )}`,
    );
    return;
  }
  mount(
    root,
    html`${pageHead(u ? `Hola, ${u.name.split(' ')[0]}` : 'Mi espacio', u ? undefined : 'Publicaciones hechas sin cuenta en este teléfono.', html`<a class="btn btn-primary" href="#/publicar">${icon('plus')} Publicar</a>`)}
      ${!u
        ? html`<p class="notice">${icon('info')}<span>Estas publicaciones solo se pueden gestionar desde este teléfono (o con su enlace). <a href="#/entrar?modo=registro&next=${encodeURIComponent('/mi')}">Crea una cuenta</a> para tenerlas en cualquier lugar.</span></p>`
        : ''}
      <div class="cols">
        <div class="stack">
          <section class="card flush" aria-labelledby="h-my"><h2 class="sec-title" id="h-my">Mis publicaciones</h2><div data-my></div></section>
          <section class="card flush" aria-labelledby="h-del"><h2 class="sec-title" id="h-del">Mis entregas</h2><div data-mydel></div></section>
        </div>
        <div class="stack">
          ${u
            ? html`<section class="card" aria-labelledby="h-acc"><h2 class="sec-title" id="h-acc">Mi cuenta</h2>
                <dl class="facts"><div><dt>Correo</dt><dd>${u.email}</dd></div>
                  <div><dt>Rol</dt><dd>${u.role === 'admin' ? 'Administración' : u.role === 'verificador' ? 'Equipo de verificación' : 'Persona'}</dd></div>
                  ${u.verification_status ? html`<div><dt>Verificación</dt><dd>${verificationTag(u.verification_status)}</dd></div>` : ''}</dl>
                <div class="btn-row">
                  ${isStaff() ? html`<a class="btn btn-secondary btn-sm" href="#/coordinacion">${icon('shield')} Coordinación</a>` : ''}
                  <a class="btn btn-secondary btn-sm" href="#/voluntariado">${icon('truck')} Voluntariado</a>
                  <button class="btn btn-ghost btn-sm" type="button" data-logout>${icon('logout')} Salir</button>
                </div>
                ${local.length ? html`<button class="btn btn-secondary btn-sm" type="button" data-claim>${icon('link')} Vincular las publicaciones de este teléfono</button>` : ''}
              </section>
              <section class="card flush" aria-labelledby="h-org"><h2 class="sec-title" id="h-org">Mis organizaciones</h2>
                ${state.orgs.length
                  ? html`<ul class="rows">${state.orgs.map(
                      (o) => html`<li><a class="row-link compact" href="#/organizacion/${o.id}"><span class="ico">${icon('building')}</span>
                        <span class="row-main"><span class="row-title">${o.name}</span><span class="row-tags">${verificationTag(o.verification_status)}<span class="tag">${o.role === 'admin' ? 'Administrador' : 'Miembro'}</span></span></span>${icon('chevron', 'chev')}</a></li>`,
                    )}</ul>`
                  : html`<p class="pad small muted">No eres parte de ninguna. <a href="#/organizaciones/nueva">Registrar una</a>.</p>`}
              </section>
              <details class="card"><summary>${icon('edit')} Editar mis datos</summary>
                <form class="form" data-profile>
                  <div class="field"><label for="pf-name">Nombre</label><input class="input" id="pf-name" name="name" required minlength="2" maxlength="80" value="${u.name}" /></div>
                  <div class="field"><label for="pf-phone">Teléfono (privado)</label><input class="input" id="pf-phone" name="phone" inputmode="tel" maxlength="24" value="${u.phone ?? ''}" /></div>
                  <div class="field"><label for="pf-com">Representas a una comunidad <span class="hint">(opcional)</span></label>
                    <input class="input" id="pf-com" name="community_name" maxlength="120" placeholder="Ej.: Comité barrial La Florida" value="${u.community_name ?? ''}" />
                    <span class="hint">Se muestra en tus publicaciones en lugar de «Una persona».</span></div>
                  <div><button class="btn btn-primary btn-sm" type="submit">Guardar</button></div>
                </form>
              </details>
              <details class="card"><summary>${icon('lock')} Cambiar contraseña</summary>
                <form class="form" data-password>
                  <div class="field"><label for="pw-cur">Contraseña actual</label><input class="input" id="pw-cur" name="current_password" type="password" autocomplete="current-password" required /></div>
                  <div class="field"><label for="pw-new">Nueva contraseña</label><input class="input" id="pw-new" name="new_password" type="password" autocomplete="new-password" minlength="8" required /></div>
                  <div><button class="btn btn-primary btn-sm" type="submit">Cambiar</button></div>
                </form>
              </details>
              <details class="card danger-zone"><summary>${icon('trash')} Eliminar mi cuenta</summary>
                <form class="form" data-delete>
                  <p class="small">Borramos tus datos personales y cerramos tus publicaciones abiertas. Lo entregado queda en las estadísticas sin tu nombre. No se puede deshacer.</p>
                  <div class="field"><label for="del-pw">Tu contraseña</label><input class="input" id="del-pw" name="password" type="password" autocomplete="current-password" required /></div>
                  <div><button class="btn btn-danger btn-sm" type="submit">Eliminar mi cuenta</button></div>
                </form>
              </details>`
            : html`<section class="card"><h2 class="sec-title">¿Quieres una cuenta?</h2>
                <p class="small">Con una cuenta ves tus publicaciones en cualquier teléfono, recibes mensajes y puedes hacer voluntariado.</p>
                <div class="btn-row"><a class="btn btn-primary btn-sm" href="#/entrar?modo=registro&next=${encodeURIComponent('/mi')}">Crear cuenta</a>
                  <a class="btn btn-secondary btn-sm" href="#/entrar?next=${encodeURIComponent('/mi')}">Entrar</a></div></section>`}
        </div>
      </div>`,
  );

  const my = $('[data-my]', root)!;
  const loadMy = () =>
    loadInto(
      my,
      () => api.get<{ needs: MyPub[]; donations: MyPub[] }>('/my'),
      (r) => {
        const all = [...r.needs, ...r.donations].sort((a, b) => b.proposals_waiting - a.proposals_waiting || b.updated_at.localeCompare(a.updated_at));
        mount(
          my,
          all.length
            ? html`<ul class="rows">${all.map(myPubRow)}</ul>`
            : html`<div class="pad">${emptyState('box', 'Aún no publicaste nada', 'Publica una necesidad o una donación.', html`<a class="btn btn-primary btn-sm" href="#/publicar">Publicar</a>`)}</div>`,
        );
      },
      3,
    );
  const del = $('[data-mydel]', root)!;
  loadMy();
  loadInto(
    del,
    () => api.get<{ items: DeliveryListRow[] }>('/deliveries?scope=mine'),
    (r) =>
      mount(
        del,
        r.items.length
          ? html`<ul class="rows">${r.items.map(
              (d) => html`<li><a class="row-link compact" href="#/entrega/${d.id}"><span class="ico">${icon('truck')}</span>
                <span class="row-main"><span class="row-title num">${d.code}</span><span class="row-sub">${d.donation_title} → ${d.need_title}</span>
                <span class="row-sub">${timeAgo(d.updated_at)}</span><span class="row-tags">${deliveryStatusTag(d.status)}</span></span>${icon('chevron', 'chev')}</a></li>`,
            )}</ul>`
          : html`<p class="pad muted small">Las entregas que coordines aparecerán aquí.</p>`,
      ),
    2,
  );

  const submit = (sel: string, fn: (v: Record<string, string>, form: HTMLFormElement) => Promise<void>) =>
    on<SubmitEvent>(root, 'submit', sel, async (e, f) => {
      e.preventDefault();
      const form = f as HTMLFormElement;
      if (!form.reportValidity()) return;
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      showFormError(form, null);
      try {
        await fn(readForm(form), form);
      } catch (err) {
        showFormError(form, (err as Error).message);
      } finally {
        busy(btn, false);
      }
    });

  const offs = [
    on(root, 'click', '[data-logout]', async () => {
      await api.post('/auth/logout').catch(() => undefined);
      setSession(null);
      setUnread(0);
      toast('Saliste de tu cuenta.');
      navigate('/');
    }),
    on(root, 'click', '[data-claim]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        const r = await api.post<{ needs: number; donations: number }>('/auth/claim');
        const n = r.needs + r.donations;
        toast(n ? `Vinculamos ${n} ${n === 1 ? 'publicación' : 'publicaciones'}.` : 'Ya estaban vinculadas.');
        loadMy();
      } catch (err) {
        toast((err as Error).message, 'error');
      } finally {
        busy(btn as HTMLButtonElement, false);
      }
    }),
    submit('[data-profile]', async (v) => {
      await api.patch('/auth/me', { name: v.name, phone: v.phone, community_name: v.community_name });
      await refreshSession();
      toast('Datos guardados.');
    }),
    submit('[data-password]', async (v, form) => {
      await api.patch('/auth/me', { current_password: v.current_password, new_password: v.new_password });
      form.reset();
      toast('Contraseña cambiada.');
    }),
    submit('[data-delete]', async (v) => {
      const ok = await askDialog({ title: '¿Eliminar tu cuenta?', text: 'No se puede deshacer.', confirm: 'Sí, eliminar', danger: true });
      if (ok === null) return;
      await api.post('/auth/delete', { password: v.password });
      setSession(null);
      toast('Tu cuenta fue eliminada.');
      navigate('/');
    }),
  ];
  return () => offs.forEach((o) => o());
}
