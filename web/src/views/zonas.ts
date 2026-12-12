// Por zona: dónde falta ayuda, cantón por cantón, y ayudar a varias necesidades de un sector en un
// solo envío (una donación con lo que se da, repartida entre las necesidades que se eligen).
import { MAX_PHOTOS, needsPhoto } from '../../../src/shared/constants';
import { getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, fmtNum, html, listen, mount, on, timeAgo, toast, whatsappUrl, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type Call, type Given, type MyInventory, type Pub, type PubItem } from '../api';
import { callRow } from '../calls';
import { givenRow } from '../given';
import {
  backLink,
  bindCopy,
  catIcon,
  emptyState,
  errorBox,
  invalidate,
  loadInto,
  manageLinkCard,
  pageHead,
  processSteps,
  qtyText,
  skeletonRows,
  unitLabel,
  urgencyTag,
} from '../components';
import { mountTurnstile, photoPicker, photoRetry, provinceOptions, readForm, showFormError, uploadPhotos, type PreparedPhoto } from '../forms';
import { applyStock, bindDonor, donorDefaults, donorFields, donorPayload, loadMyInventories, rememberDonor, sourceChoice, stockKey } from '../donor';
import { links, manageUrl, saveLink } from '../links';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

export interface Zone {
  province_code: string;
  canton_code: string;
  needs: number;
  critical: number;
  high: number;
  people: number;
  items: { product_id: string | null; label: string; category: string; unit: string; pending: number; needs: number }[];
}

/** Nombre del cantón con su provincia: "Durán, Guayas". */
export const zoneName = (prov: string, canton: string) => placeLabel(prov, canton);
const MAX_NEEDS = 10;

/** Fila de una zona: cuántas necesidades, cuántas críticas y lo que más se repite. */
export function zoneRow(z: Zone): Html {
  const urgent = [z.critical ? `${fmtNum(z.critical)} ${z.critical === 1 ? 'crítica' : 'críticas'}` : '', z.high ? `${fmtNum(z.high)} ${z.high === 1 ? 'alta' : 'altas'}` : '']
    .filter(Boolean)
    .join(' · ');
  return html`<li><a class="row-link" href="#/zona/${z.province_code}/${z.canton_code}">
    <span class="ico">${icon('pin')}</span>
    <span class="row-main">
      <span class="row-title">${zoneName(z.province_code, z.canton_code)}</span>
      <span class="row-sub">${fmtNum(z.needs)} ${z.needs === 1 ? 'necesidad' : 'necesidades'}${z.people ? ` · ${fmtNum(z.people)} personas` : ''}</span>
      ${z.items.length ? html`<span class="row-sub">Falta: ${z.items.slice(0, 3).map((it) => `${it.label.toLowerCase()} (${qtyText(it.pending, it.unit)})`).join(', ')}</span>` : ''}
      ${urgent ? html`<span class="row-tags"><span class="tag ${z.critical ? 'urg-critica' : 'urg-alta'}">Urgencia: ${urgent}</span></span>` : ''}
    </span>
    ${icon('chevron', 'chev')}
  </a></li>`;
}

// ---------- Lista de zonas ----------
export function zonasView({ root, query }: ViewContext) {
  const province = query.get('province') ?? '';
  mount(
    root,
    html`${backLink('#/necesidades', 'Necesidades')}
      ${pageHead('Por zona', 'Dónde falta ayuda, cantón por cantón. Entra a una zona para ayudar a varias necesidades en un solo envío.')}
      <form class="card filters-card" data-zone-filter role="search">
        <label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions(province, 'Todo el país')}</select></label>
      </form>
      <section class="card flush" aria-label="Zonas"><div data-zones></div></section>`,
  );
  const box = $('[data-zones]', root)!;
  loadInto(
    box,
    () => api.get<{ items: Zone[] }>(`/zones${province ? `?province=${province}` : ''}`),
    (r) =>
      mount(
        box,
        r.items.length
          ? html`<ul class="rows">${r.items.map(zoneRow)}</ul>`
          : emptyState('check', 'No hay necesidades abiertas', province ? 'En esta provincia no hay necesidades abiertas ahora.' : 'Cuando alguien publique una necesidad aparecerá aquí, en su cantón.'),
      ),
    5,
  );
  return on(root, 'change', 'select[name=province]', (_e, sel) => {
    const v = (sel as HTMLSelectElement).value;
    navigate(v ? `/zonas?province=${v}` : '/zonas');
  });
}

// ---------- Una zona: sus necesidades y ayudar a varias ----------
/** Llamados de la zona (mingas, manos, repartos). Solo se muestra si hay alguno. */
function loadCalls(root: HTMLElement, prov: string, canton: string) {
  const sec = $<HTMLElement>('[data-zone-calls]', root);
  if (!sec) return;
  api
    .get<{ items: Call[] }>(`/calls?province=${prov}&canton=${canton}&limit=6`)
    .then((r) => {
      if (!r.items.length) return;
      mount($('[data-calls-list]', sec)!, html`<ul class="rows">${r.items.map(callRow)}</ul>`);
      sec.hidden = false;
    })
    .catch(() => undefined);
}

const callsSection = (prov: string, canton: string): Html =>
  html`<section class="card flush" aria-labelledby="h-zcalls" data-zone-calls hidden>
    <h2 class="sec-title" id="h-zcalls">Llamados en esta zona<a href="#/llamar?prov=${prov}&canton=${canton}">Hacer un llamado</a></h2>
    <div data-calls-list></div>
  </section>`;

/** "Ya se entregó aquí" en la zona (30 días): marcas y entregas confirmadas. Se carga aparte, sin frenar la página. */
function givenSection(prov: string, canton: string): Html {
  return html`<section class="card flush" aria-labelledby="h-given">
    <h2 class="sec-title" id="h-given">Ya se entregó aquí <span class="muted small">últimos 30 días</span></h2>
    <div data-given></div>
    <div class="pad"><a class="btn btn-secondary btn-sm" href="#/marcar?prov=${prov}&canton=${canton}">${icon('pin')} Marcar una entrega aquí</a></div>
  </section>`;
}

function loadGiven(root: HTMLElement, prov: string, canton: string) {
  const box = $('[data-given]', root);
  if (!box) return;
  void loadInto(
    box,
    () => api.get<{ items: Given[] }>(`/marks?province=${prov}&canton=${canton}`),
    (r) =>
      mount(
        box,
        r.items.length
          ? html`<ul class="rows">${r.items.slice(0, 6).map(givenRow)}</ul>
              ${r.items.length > 6 ? html`<p class="pad small"><a href="#/mapa?capas=given,needs&province=${prov}">Ver las ${r.items.length} en el mapa</a></p>` : ''}`
          : html`<p class="pad muted small">Nadie marcó entregas en esta zona en los últimos 30 días. Si llevaste ayuda, márcala: así otros saben a dónde ir.</p>`,
      ),
    2,
  );
}

export async function zonaView({ root, params }: ViewContext) {
  const prov = params.prov;
  const canton = params.canton;
  const cantonOk = getProvince(prov)?.cantons.some((c) => c.code === canton);
  if (!cantonOk) {
    navigate('/zonas');
    return;
  }
  const name = zoneName(prov, canton);
  document.title = `${name} · Ecuador Ayuda`;
  mount(root, skeletonRows(5));
  let needs: Pub[];
  try {
    const [r] = await Promise.all([api.get<{ items: Pub[] }>(`/needs?province=${prov}&canton=${canton}&sort=urgencia&limit=100`), whenConfigLoaded(), whenSessionLoaded()]);
    needs = r.items;
  } catch (err) {
    mount(root, errorBox(err));
    $('[data-retry]', root)?.addEventListener('click', () => void zonaView({ root, params, query: new URLSearchParams() }), { once: true });
    return;
  }
  // Las necesidades propias no se ofrecen a sí mismas.
  const mine = new Set(links().filter((l) => l.kind === 'need').map((l) => l.id));
  const ownCount = needs.filter((n) => mine.has(n.id)).length;
  needs = needs.filter((n) => !mine.has(n.id) && n.items.some((it) => (it.qty_pending ?? 0) > 0));

  // Lo que falta en toda la zona, sumado por producto y unidad.
  const totals = new Map<string, { label: string; category: string; unit: string; pending: number; needs: number }>();
  for (const n of needs) {
    for (const it of n.items) {
      if (!it.qty_pending) continue;
      const k = `${it.product_id ?? it.label.toLowerCase()}|${it.unit}`;
      const t = totals.get(k) ?? { label: it.label, category: it.category, unit: it.unit, pending: 0, needs: 0 };
      t.pending += it.qty_pending;
      t.needs += 1;
      totals.set(k, t);
    }
  }
  const missing = [...totals.values()].sort((a, b) => b.needs - a.needs || b.pending - a.pending);
  const shareText = `En ${name} faltan: ${missing
    .slice(0, 5)
    .map((t) => `${t.label.toLowerCase()} (${qtyText(t.pending, t.unit)})`)
    .join(', ')}. Puedes ayudar aquí:\n${location.origin}/#/zona/${prov}/${canton}`;

  if (!needs.length) {
    mount(
      root,
      html`${backLink('#/zonas', 'Zonas')}${pageHead(name)}
        ${emptyState('check', 'No hay necesidades abiertas en esta zona', ownCount ? 'Solo están las tuyas, que se gestionan desde «Mi espacio».' : 'Mira otras zonas o vuelve más tarde.', html`<a class="btn btn-secondary btn-sm" href="#/zonas">Ver otras zonas</a>`)}
        ${callsSection(prov, canton)}
        ${givenSection(prov, canton)}`,
    );
    loadCalls(root, prov, canton);
    loadGiven(root, prov, canton);
    return;
  }

  // Agrupadas por parroquia o barrio (como lo escribió quien publicó).
  const groups = new Map<string, Pub[]>();
  for (const n of needs) {
    const k = n.locality.trim() || 'Sin barrio indicado';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(n);
  }
  const donor = donorDefaults();
  const pendingOf = (it: PubItem) => it.qty_pending ?? 0;

  mount(
    root,
    html`${backLink('#/zonas', 'Zonas')}
      ${pageHead(
        name,
        `${fmtNum(needs.length)} ${needs.length === 1 ? 'necesidad abierta' : 'necesidades abiertas'}${ownCount ? ` (sin contar ${ownCount === 1 ? 'la tuya' : `las ${ownCount} tuyas`})` : ''}.`,
        html`<a class="btn btn-wa btn-sm" href="${whatsappUrl(shareText)}" target="_blank" rel="noopener">${icon('whatsapp')} Compartir la zona</a>`,
      )}
      <section class="card flush zone-missing" aria-labelledby="h-missing">
        <h2 class="sec-title" id="h-missing">Lo que falta en la zona</h2>
        <ul class="rows">${missing.slice(0, 8).map(
          (t) => html`<li class="fact-line">${catIcon(t.category)}<span>${t.label}</span><b class="num">${qtyText(t.pending, t.unit)}</b>
            <span class="muted small">${t.needs === 1 ? '1 necesidad' : `${t.needs} necesidades`}</span></li>`,
        )}</ul>
      </section>
      ${callsSection(prov, canton)}
      ${givenSection(prov, canton)}
      <form class="zone-form" data-zone-help novalidate>
        <div class="stack" data-phase="pick">
          <p class="muted zone-intro">Escribe cuánto das a cada necesidad; deja en 0 lo que no tengas. Al final envías todo junto, una sola vez.</p>
          <div data-source></div>
          ${[...groups.entries()].map(
            ([loc, list]) => html`<section class="stack-tight" aria-label="${loc}">
              <h2 class="zone-loc">${icon('pin')} ${loc}</h2>
              ${list.map(
                (n) => html`<article class="card zone-need" data-need="${n.id}">
                  <header class="zone-need-head">
                    <div class="row-tags">${urgencyTag(n.urgency)}${n.verification_status === 'verificada' ? html`<span class="tag ok">${icon('check')} Verificada</span>` : ''}</div>
                    <a class="row-title" href="#/necesidad/${n.id}">${n.title}</a>
                    <span class="row-sub">${n.people_count ? `${fmtNum(n.people_count)} personas · ` : ''}Publicada ${timeAgo(n.created_at)}</span>
                  </header>
                  <div>${n.items.filter((it) => pendingOf(it) > 0).map(
                    (it) => html`<label class="offer-line">
                      <span><b>${it.label}</b><span class="row-sub" data-sub="Faltan ${fmtNum(pendingOf(it))} ${unitLabel(it.unit)}">Faltan ${fmtNum(pendingOf(it))} ${unitLabel(it.unit)}</span></span>
                      <span class="qty-field"><input class="input num" type="number" min="0" max="${pendingOf(it)}" step="1" value="0" inputmode="numeric" data-item="${it.id}" data-unit="${it.unit}" data-key="${stockKey(it)}" data-pending="${pendingOf(it)}" aria-label="Cuánto das de ${it.label} a ${n.title}" /> <span>${unitLabel(it.unit)}</span></span>
                    </label>`,
                  )}</div>
                  <div><button class="btn btn-ghost btn-sm" type="button" data-fill-need="${n.id}">Dar todo lo que falta aquí</button></div>
                </article>`,
              )}
            </section>`,
          )}
          <div class="zone-bar" data-zone-bar hidden>
            <span class="zone-bar-text" data-zone-count aria-live="polite"></span>
            <button class="btn btn-primary" type="button" data-continue>Continuar ${icon('chevron')}</button>
          </div>
        </div>
        <div class="card form form-page" data-phase="details" hidden>
          <h2 class="step-title" tabindex="-1" data-details-title>Revisa y envía</h2>
          <dl class="review-list" data-zone-review></dl>
          <p class="notice" data-inv-note hidden>${icon('box')}<span data-inv-text></span></p>
          <div class="stack" data-new-only>
          ${state.config.photos
            ? html`<fieldset class="stack-tight">
                <legend class="group-title">Foto de lo que das</legend>
                <p class="hint" data-photo-intro></p>
                <div data-photos></div>
              </fieldset>`
            : ''}
          ${donorFields(donor, { next: `/zona/${prov}/${canton}`, messageLabel: 'Mensaje para quienes publicaron', messagePlaceholder: 'Ej.: Llevo todo el sábado en la mañana en una camioneta.' })}
          </div>
          <div class="wizard-nav">
            <button class="btn btn-secondary" type="button" data-back>${icon('back')} Atrás</button>
            <button class="btn btn-primary" type="submit" data-submit>${icon('heart')} Enviar</button>
          </div>
        </div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-zone-help]', root)!;
  const fields = bindDonor(form, donor);
  const pbox = $('[data-photos]', form);
  const picker = pbox ? photoPicker(pbox, MAX_PHOTOS, 'Agregar foto') : null;
  let turnstile: Promise<() => string | undefined> | null = null;
  const byId = new Map(needs.map((n) => [n.id, n]));
  // Quien lleva el inventario de un centro puede dar desde ahí: las cantidades se ajustan a lo que tiene.
  let invs: MyInventory[] = [];
  const source = () => invs.find((i) => i.donation_id === (form.elements.namedItem('source') as RadioNodeList | null)?.value) ?? null;
  void loadMyInventories().then((list) => {
    invs = list;
    if (invs.length) mount($('[data-source]', form)!, sourceChoice(invs));
  });

  /** Lo elegido, por necesidad. */
  const chosen = () =>
    $$<HTMLElement>('[data-need]', form)
      .map((card) => ({
        need: byId.get(card.dataset.need!)!,
        lines: $$<HTMLInputElement>('input[data-item]', card)
          .map((i) => ({ need_item_id: i.dataset.item!, qty: Math.floor(Number(i.value)), unit: i.dataset.unit!, max: Number(i.max) }))
          .filter((l) => Number.isFinite(l.qty) && l.qty > 0),
      }))
      .filter((o) => o.lines.length);

  const refreshBar = () => {
    const c = chosen();
    const bar = $('[data-zone-bar]', form)!;
    bar.hidden = !c.length;
    const products = c.reduce((s, o) => s + o.lines.length, 0);
    $('[data-zone-count]', form)!.innerHTML = c.length
      ? html`<b>Ayudas a ${c.length === 1 ? '1 necesidad' : `${c.length} necesidades`}</b><span>${products === 1 ? '1 producto' : `${products} productos`}</span>`.__html
      : '';
    for (const card of $$<HTMLElement>('[data-need]', form)) card.classList.toggle('is-chosen', c.some((o) => o.need.id === card.dataset.need));
  };

  const photoRequired = () => Boolean(picker) && needsPhoto(chosen().flatMap((o) => o.lines.map((l) => ({ unit: l.unit }))));
  const refreshPhotoIntro = () => {
    const intro = $('[data-photo-intro]', form);
    if (intro)
      intro.textContent = photoRequired()
        ? 'Obligatoria para productos: al menos una foto de lo que vas a dar. Así quienes publicaron saben qué reciben.'
        : 'Opcional para transporte, horas de trabajo o espacio.';
  };

  const showPhase = (phase: 'pick' | 'details') => {
    $('[data-phase="pick"]', form)!.hidden = phase !== 'pick';
    $('[data-phase="details"]', form)!.hidden = phase !== 'details';
    showFormError(form, null);
    if (phase === 'details') {
      const c = chosen();
      mount(
        $('[data-zone-review]', form)!,
        html`${c.map(
          (o) => html`<div class="review-row"><dt>${o.need.title}</dt>
            <dd>${o.lines.map((l) => html`<span class="review-line">${o.need.items.find((it) => it.id === l.need_item_id)?.label} · ${qtyText(l.qty, l.unit)}</span>`)}</dd>
            <button class="btn btn-ghost btn-sm" type="button" data-back aria-label="Cambiar lo que das a ${o.need.title}">Cambiar</button></div>`,
        )}`,
      );
      const btn = $('[data-submit]', form)!;
      btn.lastChild!.textContent = c.length === 1 ? ' Enviar a 1 necesidad' : ` Enviar a ${c.length} necesidades`;
      refreshPhotoIntro();
      turnstile ??= mountTurnstile($('[data-turnstile]', form)!);
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $<HTMLElement>('[data-details-title]', form)?.focus({ preventScroll: true });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  loadCalls(root, prov, canton);
  loadGiven(root, prov, canton);
  const offs = [
    bindCopy(root),
    listen(form, 'input', (e) => {
      if ((e.target as HTMLElement).matches('input[data-item]')) refreshBar();
    }),
    listen(form, 'change', (e) => {
      if ((e.target as HTMLInputElement).name !== 'source') return;
      const inv = source();
      applyStock(form, inv);
      $('[data-inv-note]', form)!.hidden = !inv;
      if (inv) $('[data-inv-text]', form)!.textContent = `Das desde el inventario de ${inv.point_name}: no hace falta foto ni tus datos.`;
      refreshBar();
    }),
    on(form, 'click', '[data-fill-need]', (_e, btn) => {
      const card = btn.closest('[data-need]')!;
      $$<HTMLInputElement>('input[data-item]', card).forEach((i) => (i.value = i.disabled ? '0' : i.max));
      refreshBar();
    }),
    on(form, 'click', '[data-continue]', () => {
      const c = chosen();
      const bad = c.flatMap((o) => o.lines).find((l) => l.qty > l.max);
      if (bad) {
        showFormError(form, `Escribe como máximo ${bad.max} ${unitLabel(bad.unit)}: es lo que falta.`);
        return;
      }
      if (c.length > MAX_NEEDS) {
        showFormError(form, `Puedes ayudar a ${MAX_NEEDS} necesidades por envío. Quita algunas y envía el resto después.`);
        return;
      }
      showPhase('details');
    }),
    on(form, 'click', '[data-back]', () => showPhase('pick')),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const c = chosen();
      if (!c.length) {
        showPhase('pick');
        return;
      }
      const inv = source();
      if (inv) {
        const btn = $<HTMLButtonElement>('[data-submit]', form);
        busy(btn);
        try {
          await api.post(
            '/commitments/offer-from',
            { from_donation_id: inv.donation_id, offers: c.map((o) => ({ need_id: o.need.id, lines: o.lines.map((l) => ({ need_item_id: l.need_item_id, qty: l.qty })) })) },
            { key: sendKey(form, 'inv') },
          );
          toast(`Ofrecido desde el inventario de ${inv.point_name} a ${c.length === 1 ? '1 necesidad' : `${c.length} necesidades`}.`);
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
      const btn = $<HTMLButtonElement>('[data-submit]', form);
      busy(btn);
      const title = `Aporte para: ${c.length === 1 ? c[0].need.title : `${c.length} necesidades en ${name}`}`.slice(0, 120);
      try {
        const token = turnstile ? (await turnstile)() : undefined;
        const r = await api.post<{ donation_id: string; manage_token: string | null }>(
          '/commitments/offer-many',
          {
            offers: c.map((o) => ({ need_id: o.need.id, lines: o.lines.map((l) => ({ need_item_id: l.need_item_id, qty: l.qty })) })),
            title,
            ...donorPayload(v),
            turnstile_token: token,
          },
          { key: sendKey(form) },
        );
        if (r.manage_token) saveLink({ kind: 'donation', id: r.donation_id, token: r.manage_token, title });
        rememberDonor(v);
        let failed: PreparedPhoto[] = [];
        const blobs = picker?.blobs() ?? [];
        if (blobs.length) {
          btn!.textContent = blobs.length === 1 ? 'Subiendo la foto…' : `Subiendo ${blobs.length} fotos…`;
          failed = await uploadPhotos('donation', r.donation_id, blobs);
        }
        invalidate('stats:');
        mount(
          root,
          html`<div class="card success">
              <div class="ok-mark">${icon('check')}</div>
              <h2 tabindex="-1">¡Gracias! Enviamos tu ofrecimiento a ${c.length === 1 ? '1 necesidad' : `${c.length} necesidades`}</h2>
              <p>Cada quien verá lo que le ofreces y aceptará lo que le sirva. Te avisamos en la campana de arriba cuando respondan.</p>
              ${failed.length ? html`<div data-photo-retry-box></div>` : ''}
              <div class="btn-row success-actions">
                <a class="btn btn-primary" href="#/gestionar/donacion/${r.donation_id}">Ver mi ofrecimiento</a>
                <a class="btn btn-secondary" href="#/zonas">Ver otras zonas</a>
              </div>
            </div>
            ${r.manage_token ? manageLinkCard(manageUrl('donation', r.donation_id, r.manage_token), title) : ''}
            <section class="card" aria-labelledby="h-next-steps">
              <h2 class="sec-title" id="h-next-steps">Qué pasa ahora</h2>
              ${processSteps('offer', 1)}
            </section>`,
        );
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
  refreshBar();

  return () => {
    offs.forEach((o) => o());
    picker?.destroy();
    fields.destroy();
  };
}

/** Para el inicio y otras pantallas: las zonas con más urgencia. */
export function loadZones(province = '') {
  return api.get<{ items: Zone[] }>(`/zones${province ? `?province=${province}` : ''}`);
}

