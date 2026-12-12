// "Quiero ayudar": ofrecer productos a una necesidad sin haber publicado antes una donación.
// Si el teléfono ya conoce el lugar y el contacto, se muestran resumidos (con "Cambiar") y ofrecer es
// elegir cantidades, foto y enviar.
import { MAX_PHOTOS, needsPhoto } from '../../../src/shared/constants';
import { $, $$, busy, html, listen, mount, on, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type MyInventory, type PubDetail } from '../api';
import { backLink, bindCopy, errorBox, invalidate, manageLinkCard, pageHead, placeOf, processSteps, skeletonRows, unitLabel, urgencyTag } from '../components';
import { mountTurnstile, photoPicker, photoRetry, readForm, showFormError, uploadPhotos, type PreparedPhoto } from '../forms';
import { manageUrl, saveLink } from '../links';
import { applyStock, bindDonor, donorDefaults, donorFields, donorPayload, loadMyInventories, rememberDonor, sourceChoice, stockKey } from '../donor';
import { clearDraft, debounce, draftNotice, loadDraft, readFields, saveDraft, writeFields } from '../drafts';
import { navigate } from '../router';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import type { ViewContext } from '../router';

export async function ofrecerView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(5));
  let need: PubDetail;
  try {
    [need] = await Promise.all([api.get<PubDetail>(`/needs/${id}`), whenConfigLoaded(), whenSessionLoaded()]);
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  document.title = `Ayudar: ${need.title} · Ecuador Ayuda`;
  const pending = need.items.filter((it) => (it.qty_pending ?? 0) > 0);
  const open = ['abierta', 'parcialmente_cubierta'].includes(need.status);

  if (need.viewer.owner || !open || !pending.length) {
    mount(
      root,
      html`${backLink(`#/necesidad/${id}`, 'Volver a la necesidad')}
        <div class="card">${need.viewer.owner
          ? html`<p>Esta necesidad es tuya. Puedes gestionarla desde <a href="#/gestionar/necesidad/${id}">Gestionar</a>.</p>`
          : html`<p>Esta necesidad ya no tiene productos pendientes. ¡Gracias! Mira otras <a href="#/necesidades">necesidades</a>.</p>`}</div>`,
    );
    return;
  }

  const donor = donorDefaults();
  const draftId = `offer.${id}`;
  const draft = loadDraft(draftId);

  mount(
    root,
    html`${backLink(`#/necesidad/${id}`, 'Volver a la necesidad')}
      ${pageHead('Ofrecer ayuda', html`Para «${need.title}» · ${placeOf(need)}`)}
      <p class="row-tags">${urgencyTag(need.urgency)}</p>
      <form class="card form form-page" data-offer novalidate>
        ${draft ? draftNotice(draft) : ''}
        <p class="muted">Quien publicó verá lo que ofreces y aceptará lo que le sirva. Después coordinan la entrega.</p>
        <div data-source></div>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Qué puedes dar?</legend>
          <div class="group-head"><p class="hint">Escribe cuánto das de cada producto. Deja en 0 lo que no tengas.</p>
            <button class="btn btn-ghost btn-sm" type="button" data-fill-all>Poner todo lo que falta</button></div>
          ${pending.map(
            (it) => html`<label class="offer-line">
              <span><b>${it.label}</b><span class="row-sub" data-sub="Faltan ${it.qty_pending} ${unitLabel(it.unit)}">Faltan ${it.qty_pending} ${unitLabel(it.unit)}</span></span>
              <span class="qty-field"><input class="input num" type="number" min="0" max="${it.qty_pending}" step="1" value="0" inputmode="numeric" data-item="${it.id}" data-key="${stockKey(it)}" data-pending="${it.qty_pending}" aria-label="Cantidad de ${it.label}" /> <span>${unitLabel(it.unit)}</span></span>
            </label>`,
          )}
        </fieldset>
        <div class="stack" data-new-only>
        ${state.config.photos
          ? html`<fieldset class="stack-tight">
              <legend class="group-title">Foto de lo que ofreces</legend>
              <p class="hint" data-photo-intro></p>
              <div data-photos></div>
            </fieldset>`
          : ''}
        ${donorFields(donor, { next: `/ofrecer/${id}`, messageLabel: 'Mensaje para quien publicó', messagePlaceholder: 'Ej.: Puedo llevarlo el sábado en la mañana.' })}
        </div>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('heart')} Enviar ofrecimiento</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-offer]', root)!;
  const turnstile = mountTurnstile($('[data-turnstile]', form)!);
  const pbox = $('[data-photos]', form);
  const picker = pbox ? photoPicker(pbox, MAX_PHOTOS, 'Agregar foto') : null;
  const unitOf = new Map(pending.map((it) => [it.id, it.unit]));
  const readLines = () =>
    $$<HTMLInputElement>('input[data-item]', form)
      .map((inp) => ({ need_item_id: inp.dataset.item!, qty: Number(inp.value) }))
      .filter((l) => Number.isInteger(l.qty) && l.qty > 0);
  // Ofrecer bienes pide al menos una foto; solo transporte, horas o espacio, no.
  // Antes de escribir cantidades se decide por lo que falta en la necesidad.
  const photoRequired = () => {
    if (!picker) return false;
    const lines = readLines();
    return needsPhoto(lines.length ? lines.map((l) => ({ unit: unitOf.get(l.need_item_id) ?? '' })) : pending);
  };
  const refreshPhotoIntro = () => {
    const intro = $('[data-photo-intro]', form);
    if (intro)
      intro.textContent = photoRequired()
        ? 'Obligatoria para productos: al menos una foto de lo que vas a dar. Así quien publicó sabe qué recibe y en qué estado.'
        : 'Opcional para transporte, horas de trabajo o espacio.';
  };
  refreshPhotoIntro();
  const fields = bindDonor(form, donor);
  const reveal = fields.reveal;
  // Quien lleva el inventario de un centro puede dar desde ahí (sin foto ni datos nuevos).
  let invs: MyInventory[] = [];
  const source = () => invs.find((i) => i.donation_id === (form.elements.namedItem('source') as RadioNodeList | null)?.value) ?? null;
  void loadMyInventories().then((list) => {
    invs = list.filter((inv) => inv.items.some((s) => pending.some((it) => stockKey(it) === stockKey(s))));
    if (invs.length) mount($('[data-source]', form)!, sourceChoice(invs));
  });

  const offs = [
    listen(form, 'input', (e) => {
      if ((e.target as HTMLElement).matches('input[data-item]')) refreshPhotoIntro();
    }),
    listen(form, 'change', (e) => {
      if ((e.target as HTMLInputElement).name === 'source') applyStock(form, source());
    }),
    on(form, 'click', '[data-fill-all]', () => {
      $$<HTMLInputElement>('input[data-item]', form).forEach((inp) => (inp.value = inp.disabled ? '0' : inp.max));
      refreshPhotoIntro();
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const lines = readLines();
      if (!lines.length) {
        showFormError(form, 'Escribe cuánto puedes dar de al menos un producto.');
        $<HTMLInputElement>('input[data-item]', form)?.focus();
        return;
      }
      const inv = source();
      if (inv) {
        // Desde el inventario: se propone lo que el centro tiene, sin publicar otra donación.
        const btn = $<HTMLButtonElement>('button[type=submit]', form);
        busy(btn);
        try {
          await api.post(
            '/commitments/offer-from',
            { from_donation_id: inv.donation_id, offers: [{ need_id: id, lines }] },
            { key: sendKey(form, 'inv') },
          );
          draftStarted = false;
          saveNow.cancel();
          clearDraft(draftId);
          toast(`Ofrecido desde el inventario de ${inv.point_name}. Te avisamos cuando respondan.`);
          navigate(`/gestionar/donacion/${inv.donation_id}`);
        } catch (err) {
          busy(btn, false);
          showFormError(form, err instanceof ApiError ? err.message : 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.');
        }
        return;
      }
      if (picker?.preparing()) {
        showFormError(form, 'Espera un momento: estamos preparando la foto.');
        return;
      }
      if (photoRequired() && !picker?.blobs().length) {
        showFormError(form, 'Agrega al menos una foto de lo que vas a dar.');
        picker?.focus();
        return;
      }
      if (!fields.validate()) return;
      const v = readForm(form);
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        const token = (await turnstile)();
        const r = await api.post<{ donation_id: string; manage_token: string | null }>(
          '/commitments/offer',
          { need_id: id, lines, ...donorPayload(v), turnstile_token: token },
          { key: sendKey(form) },
        );
        const title = `Aporte para: ${need.title}`.slice(0, 120);
        if (r.manage_token) saveLink({ kind: 'donation', id: r.donation_id, token: r.manage_token, title });
        rememberDonor(v);
        // Las fotos se suben después (con el enlace ya guardado, que autoriza la subida).
        let failed: PreparedPhoto[] = [];
        const blobs = picker?.blobs() ?? [];
        if (blobs.length) {
          btn!.textContent = blobs.length === 1 ? 'Subiendo la foto…' : `Subiendo ${blobs.length} fotos…`;
          failed = await uploadPhotos('donation', r.donation_id, blobs);
        }
        invalidate('stats:');
        draftStarted = false;
        saveNow.cancel();
        clearDraft(draftId);
        mount(
          root,
          html`<div class="card success">
              <div class="ok-mark">${icon('check')}</div>
              <h2 tabindex="-1">¡Gracias! Enviamos tu ofrecimiento</h2>
              <p>Quien publicó la necesidad decidirá si lo acepta. Te avisamos en la campana de arriba cuando responda.</p>
              ${failed.length ? html`<div data-photo-retry-box></div>` : ''}
              <div class="btn-row success-actions">
                <a class="btn btn-primary" href="#/necesidades">${icon('heart')} Ayudar a otra necesidad</a>
                <a class="btn btn-secondary" href="#/gestionar/donacion/${r.donation_id}">Ver mi ofrecimiento</a>
              </div>
            </div>
            ${r.manage_token ? manageLinkCard(manageUrl('donation', r.donation_id, r.manage_token), title) : ''}
            <section class="card" aria-labelledby="h-next-steps">
              <h2 class="sec-title" id="h-next-steps">Qué pasa ahora</h2>
              ${processSteps('offer', 1)}
            </section>`,
        );
        offs.push(bindCopy(root));
        const box = $('[data-photo-retry-box]', root);
        if (box) offs.push(photoRetry(box, 'donation', r.donation_id, failed, `#/gestionar/donacion/${r.donation_id}`));
        window.scrollTo(0, 0);
        $<HTMLElement>('.success h2', root)?.focus({ preventScroll: true });
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.');
      }
    }),
  ];
  // Borrador: cantidades, forma de entrega, lugar, contacto y mensaje, por si se cae la señal.
  let draftStarted = false;
  const saveNow = debounce(() => {
    const lines = Object.fromEntries($$<HTMLInputElement>('input[data-item]', form).map((i) => [i.dataset.item!, i.value]));
    const fields = readFields(form);
    if (!Object.values(lines).some((v) => Number(v) > 0) && !fields.message) return;
    const opened = $$<HTMLElement>('[data-part]', form).filter((p) => !p.hidden).map((p) => p.dataset.part!);
    saveDraft(draftId, { key: sendKey(form), lines, fields, opened, photos: picker?.blobs().length ?? 0 });
  });
  offs.push(
    listen(form, 'input', () => {
      draftStarted = true;
      saveNow();
    }),
    listen(form, 'change', (e) => {
      if (!e.isTrusted) return;
      draftStarted = true;
      saveNow();
    }),
    on(form, 'click', '[data-fill-all]', () => {
      draftStarted = true;
      saveNow();
    }),
    on(form, 'click', '[data-draft-clear]', () => {
      draftStarted = false;
      saveNow.cancel();
      clearDraft(draftId);
      navigate(`/ofrecer/${id}`);
    }),
  );
  if (draft) {
    for (const part of draft.opened ?? []) reveal(part);
    writeFields(form, draft.fields);
    for (const inp of $$<HTMLInputElement>('input[data-item]', form)) {
      const v = draft.lines?.[inp.dataset.item!];
      if (v) inp.value = String(Math.min(Number(v), Number(inp.max)));
    }
    if (draft.key) form.dataset.sendKey = draft.key;
    refreshPhotoIntro();
    draftStarted = true;
  }

  return () => {
    if (draftStarted) saveNow.flush();
    offs.forEach((o) => o());
    picker?.destroy();
    fields.destroy();
  };
}
