// Marcar una entrega: "aquí ya se entregó ayuda", aunque no se haya coordinado en la plataforma.
// Es corto a propósito (dónde, qué, para cuántos, cuándo) porque quien reparte puede marcar varias
// entregas seguidas el mismo día: "Marcar otra" recuerda lo de la anterior.
import { CATEGORIES, CATEGORY_LABELS, type Category } from '../../../src/shared/constants';
import { cantonName, getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, html, listen, mount, on, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type AidMark } from '../api';
import { categoriesText, dayText, shiftDay, todayEc } from '../given';
import { askDialog, backLink, bindReport, catIcon, errorBox, pageHead, photoGallery, reportButton, shareRow, bindCopy, skeletonRows } from '../components';
import { bindPlace, honeypot, locationField, mountTurnstile, photoPicker, placeFields, readForm, showFormError, uploadPicked } from '../forms';
import { forgetLink, saveLink } from '../links';
import { rememberData, rememberOff, savedData } from '../remember';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

const LAST = 'ea.mark.last';
interface LastMark {
  categories?: string[];
  people_unit?: string;
  by_label?: string;
  when?: string;
  day?: string;
}
const lastMark = (): LastMark => {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? '{}') as LastMark;
  } catch {
    return {};
  }
};

// ---------- El formulario ----------
export async function marcarView({ root, query }: ViewContext) {
  mount(root, skeletonRows(4));
  await Promise.all([whenConfigLoaded(), whenSessionLoaded()]);
  const saved = savedData();
  const last = lastMark();
  const again = query.get('otra') === '1';
  const province = query.get('prov') || saved.province_code || null;
  const canton = query.get('canton') || saved.canton_code || null;
  // Al marcar otra seguida se repite lo de la anterior (qué, unidad, quién y el día).
  const cats = new Set(again ? (last.categories ?? []) : []);
  const today = todayEc();
  const when = again && last.day ? (last.day === today ? 'hoy' : last.day === shiftDay(today, -1) ? 'ayer' : 'otro') : 'hoy';
  const photos = state.config.photos;

  mount(
    root,
    html`${backLink('#/publicar', 'Publicar')}
      ${pageHead('Marcar una entrega', 'Cuenta dónde ya llegó ayuda. Así otros ven qué lugares ya recibieron y llevan lo suyo a donde todavía falta.')}
      <form class="card form form-page" data-mark novalidate>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Dónde se entregó?</legend>
          <div data-loc></div>
          ${placeFields({ province, canton, id: 'mk' })}
          <div class="field"><label for="mk-loc">Barrio, comunidad o recinto <span class="hint">(opcional)</span></label>
            <input class="input" id="mk-loc" name="locality" maxlength="120" placeholder="Ej.: Recinto La Esperanza" /></div>
        </fieldset>
        <fieldset>
          <legend class="group-title">¿Qué se entregó?</legend>
          <p class="hint">Toca todo lo que corresponda.</p>
          <div class="choices">${CATEGORIES.map(
            (c) => html`<label class="choice"><input type="checkbox" name="cat" value="${c}" ${cats.has(c) ? 'checked' : ''} /><span>${catIcon(c)}${CATEGORY_LABELS[c]}</span></label>`,
          )}</div>
        </fieldset>
        <fieldset>
          <legend class="group-title">¿Para cuántos? <span class="hint">(aprox., opcional)</span></legend>
          <div class="mark-people">
            <label class="sr" for="mk-n">Cuántos</label>
            <input class="input num" id="mk-n" name="people_count" type="number" inputmode="numeric" min="1" max="100000" placeholder="40" />
            <div class="choices" role="radiogroup" aria-label="Familias o personas">${(['familias', 'personas'] as const).map(
              (u) => html`<label class="choice"><input type="radio" name="people_unit" value="${u}" ${(last.people_unit ?? 'familias') === u ? 'checked' : ''} /><span>${u === 'familias' ? 'Familias' : 'Personas'}</span></label>`,
            )}</div>
          </div>
        </fieldset>
        <fieldset>
          <legend class="group-title">¿Cuándo?</legend>
          <div class="choices">${[
            { v: 'hoy', l: 'Hoy' },
            { v: 'ayer', l: 'Ayer' },
            { v: 'otro', l: 'Otro día' },
          ].map((o) => html`<label class="choice"><input type="radio" name="when" value="${o.v}" ${when === o.v ? 'checked' : ''} /><span>${o.l}</span></label>`)}</div>
          <div class="field" data-day ${when === 'otro' ? '' : 'hidden'}><label for="mk-day">Fecha</label>
            <input class="input" id="mk-day" name="day" type="date" min="${shiftDay(today, -60)}" max="${today}" value="${when === 'otro' && last.day ? last.day : ''}" /></div>
        </fieldset>
        <details class="more" ${again && last.by_label ? 'open' : ''}>
          <summary>Agregar quién entregó, una nota${photos ? ' o fotos' : ''} <span class="hint">(opcional)</span></summary>
          <div class="stack-tight">
            <div class="field"><label for="mk-by">Quién entregó</label>
              <input class="input" id="mk-by" name="by_label" maxlength="80" placeholder="Ej.: Parroquia San José, vecinos del barrio" value="${again ? (last.by_label ?? '') : ''}" />
              <span class="hint">Se muestra en el mapa. Déjalo vacío si prefieres no decirlo.</span></div>
            <div class="field"><label for="mk-note">Nota</label>
              <input class="input" id="mk-note" name="note" maxlength="300" placeholder="Ej.: kits de comida y agua en la casa comunal" /></div>
            ${photos ? html`<div data-photos></div>` : ''}
          </div>
        </details>
        <p class="privacy">${icon('lock')}<span>En el mapa se ve la zona aproximada (cerca de 1 km), no el punto exacto. No escribas nombres de familias ni teléfonos.</span></p>
        ${honeypot()}
        <div data-turnstile></div>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('check')} Marcar la entrega</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-mark]', root)!;
  const offLoc = locationField($('[data-loc]', form)!, {
    label: 'Lugar de la entrega',
    hint: 'Usa tu ubicación si estás ahí, o toca el lugar en el mapa.',
    required: true,
    // Donde está el teléfono o, si no se sabe, la provincia elegida.
    center: () => {
      if (state.location) return { ...state.location, zoom: 14 };
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)?.value);
      return p ? { lat: p.lat, lng: p.lng, zoom: 10 } : null;
    },
  });
  const picker = photos ? photoPicker($('[data-photos]', form)!, 3, 'Agregar fotos') : null;
  const turnstile = await mountTurnstile($('[data-turnstile]', form)!);

  const offs = [
    offLoc,
    bindPlace(form),
    listen(form, 'change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.name === 'when') {
        $('[data-day]', form)!.hidden = t.value !== 'otro';
        if (t.value === 'otro') $<HTMLInputElement>('#mk-day', form)?.focus();
      }
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const v = readForm(form);
      const categories = $$<HTMLInputElement>('input[name=cat]:checked', form).map((i) => i.value);
      const lat = Number(v.lat);
      const lng = Number(v.lng);
      const day = v.when === 'ayer' ? shiftDay(today, -1) : v.when === 'otro' ? v.day : today;
      const problem = !v.lat || !v.lng
        ? { text: 'Marca dónde se entregó: usa tu ubicación o tócalo en el mapa.', focus: '[data-loc-gps]' }
        : !v.province_code || !v.canton_code
          ? { text: 'Elige la provincia y el cantón.', focus: 'select[name=province_code]' }
          : !categories.length
            ? { text: 'Toca qué se entregó (puede ser más de una cosa).', focus: 'input[name=cat]' }
            : !day
              ? { text: 'Elige la fecha de la entrega.', focus: '#mk-day' }
              : null;
      if (problem) {
        showFormError(form, problem.text);
        $<HTMLElement>(problem.focus, form)?.focus();
        return;
      }
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        const r = await api.post<{ id: string; manage_token: string | null }>(
          '/marks',
          {
            province_code: v.province_code,
            canton_code: v.canton_code,
            locality: v.locality || undefined,
            lat,
            lng,
            categories,
            people_count: v.people_count ? Number(v.people_count) : null,
            people_unit: v.people_unit || 'familias',
            delivered_on: day,
            by_label: v.by_label || undefined,
            note: v.note || undefined,
            turnstile_token: turnstile(),
            website: v.website,
          },
          { key: sendKey(form) },
        );
        if (r.manage_token) saveLink({ kind: 'mark', id: r.id, token: r.manage_token, title: `Entrega en ${v.locality || cantonName(v.canton_code)}` });
        localStorage.setItem(LAST, JSON.stringify({ categories, people_unit: v.people_unit, by_label: v.by_label, day } satisfies LastMark));
        if (!rememberOff()) rememberData({ province_code: v.province_code, canton_code: v.canton_code }, true);
        if (picker?.blobs().length) await uploadPicked(picker, 'mark', r.id, null);
        navigate(`/marca/${r.id}?nueva=1`);
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo marcar. Revisa tu conexión e inténtalo de nuevo: no se duplica.');
      }
    }),
  ];
  return () => {
    offs.forEach((o) => o());
    picker?.destroy?.();
  };
}

// ---------- Una marca ----------
export function marcaView({ root, params, query }: ViewContext) {
  const id = params.id;
  const fresh = query.get('nueva') === '1';
  let offs: (() => void)[] = [];

  const draw = (m: AidMark) => {
    offs.forEach((o) => o());
    const place = m.locality || cantonName(m.canton_code);
    document.title = `Entrega en ${place} · Ecuador Ayuda`;
    const url = `${location.origin}/#/marca/${m.id}`;
    const share = `Aquí ya llegó ayuda (${categoriesText(m.categories).toLowerCase()}, ${dayText(m.delivered_on).toLowerCase()}): ${placeLabel(m.province_code, m.canton_code, m.locality)}. Mira el mapa y lleva lo tuyo a donde todavía falta:`;
    mount(
      root,
      html`${backLink('#/mapa?capas=given,needs', 'Mapa')}
        ${fresh
          ? html`<div class="notice ok mark-done" role="status">${icon('check')}<div><b>Listo: ya se ve en el mapa.</b>
              <span>¿Entregaste en otro lugar? Márcalo igual; se recuerda lo de esta.</span>
              <a class="btn btn-primary btn-sm" href="#/marcar?otra=1">${icon('plus')} Marcar otra entrega</a></div></div>`
          : ''}
        <header class="detail-head">
          <div class="row-tags"><span class="tag ok">${icon('box')} Ya se entregó aquí</span>${m.hidden ? html`<span class="tag bad">Quitada del mapa</span>` : ''}</div>
          <h1>Entrega en ${place}</h1>
          <p class="muted">${icon('pin', 'inline-ico')} ${placeLabel(m.province_code, m.canton_code, m.locality)} · zona aproximada</p>
        </header>
        <div class="cols">
          <div class="stack">
            <section class="card" aria-labelledby="h-what">
              <h2 class="sec-title" id="h-what">Qué se entregó</h2>
              <ul class="mark-cats">${m.categories.map((c) => html`<li>${catIcon(c)}${CATEGORY_LABELS[c as Category] ?? c}</li>`)}</ul>
              <dl class="facts">
                ${m.people_count ? html`<div><dt>Para</dt><dd>Unas ${m.people_count} ${m.people_unit}</dd></div>` : ''}
                <div><dt>Cuándo</dt><dd>${dayText(m.delivered_on)}</dd></div>
                <div><dt>Quién entregó</dt><dd>${m.by_label || html`<span class="muted">No lo dijo</span>`}</dd></div>
              </dl>
              ${m.note ? html`<p class="quote">${m.note}</p>` : ''}
              ${photoGallery(m.photos, 'Foto de la entrega')}
            </section>
            <div class="btn-row">
              <a class="btn btn-secondary" href="#/mapa?marca=${m.id}&capas=given,needs">${icon('map')} Ver en el mapa</a>
              <a class="btn btn-secondary" href="#/zona/${m.province_code}/${m.canton_code}">${icon('pin')} Ver la zona</a>
            </div>
          </div>
          <div class="stack">
            <section class="card"><h2 class="sec-title">Compartir</h2>${shareRow(url, share)}</section>
            ${m.can_manage
              ? html`<section class="card stack-tight" aria-labelledby="h-own">
                  <h2 class="sec-title" id="h-own">Esta marca es tuya</h2>
                  ${state.config.photos && !m.hidden ? html`<div data-own-photos></div><div><button class="btn btn-secondary btn-sm" type="button" data-own-upload>${icon('camera')} Subir fotos elegidas</button></div>` : ''}
                  ${!m.hidden ? html`<div><button class="btn btn-ghost btn-sm muted-btn" type="button" data-remove>${icon('trash')} Quitar del mapa</button></div>` : ''}
                </section>`
              : ''}
            <div>${reportButton('mark', m.id, 'Denunciar esta marca')}</div>
          </div>
        </div>`,
    );
    const ownBox = $('[data-own-photos]', root);
    const ownPicker = ownBox ? photoPicker(ownBox, Math.max(0, 3 - m.photos.length), 'Agregar fotos') : null;
    offs = [
      bindCopy(root),
      bindReport(root),
      on(root, 'click', '[data-own-upload]', async (_e, btn) => {
        if (ownPicker && (await uploadPicked(ownPicker, 'mark', m.id, btn as HTMLButtonElement))) {
          toast('Fotos agregadas.');
          void load();
        }
      }),
      on(root, 'click', '[data-remove]', async (_e, btn) => {
        const ok = await askDialog({ title: 'Quitar del mapa', text: 'Dejará de verse en el mapa y en la zona.', confirm: 'Quitar', danger: true });
        if (ok === null) return;
        busy(btn as HTMLButtonElement);
        try {
          await api.del(`/marks/${m.id}`);
          forgetLink(m.id);
          toast('Quitada del mapa.');
          navigate('/mapa');
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      () => ownPicker?.destroy?.(),
    ];
  };

  const load = async () => {
    try {
      draw(await api.get<AidMark>(`/marks/${id}`));
    } catch (err) {
      mount(root, html`${backLink('#/mapa', 'Mapa')}${errorBox(err)}`);
      $('[data-retry]', root)?.addEventListener('click', () => void load(), { once: true });
    }
  };
  mount(root, skeletonRows(4));
  void load();
  return () => offs.forEach((o) => o());
}
