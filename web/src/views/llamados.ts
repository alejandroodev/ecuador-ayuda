// Llamados: hacer un llamado (minga de limpieza, se necesitan manos, reparto), su página con «Voy» y
// compartir por WhatsApp, y la lista de los próximos.
import { BRING_ITEMS, BRING_LABELS, CALL_KINDS, CATEGORIES, CATEGORY_LABELS, type BringItem, type Category } from '../../../src/shared/constants';
import { getProvince, placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, directionsUrl, html, listen, mount, on, toast, whatsappTo, whatsappUrl } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type Call, type CallDetail } from '../api';
import { askDialog, backLink, bindCopy, bindReport, catIcon, emptyState, errorBox, loadInto, pageHead, reportButton, shareRow, skeletonRows } from '../components';
import { bindPlace, choiceGroup, honeypot, locationField, mountTurnstile, placeFields, provinceOptions, readForm, showFormError } from '../forms';
import { callIcon, callKindLabel, callRow, callStatusTag, dayLabel, deviceKey, fullWhenText, goingText, myGoing, setMyGoing, whenText } from '../calls';
import { saveLink } from '../links';
import { rememberData, rememberOff, savedData } from '../remember';
import { state, whenConfigLoaded, whenSessionLoaded } from '../state';
import { navigate, type ViewContext } from '../router';

const LAST = 'ea.call.last';
const TITLE_HINT: Record<string, string> = {
  limpieza: 'Ej.: Minga para sacar el lodo de la escuela',
  manos: 'Ej.: Se necesita gente para clasificar donaciones',
  reparto: 'Ej.: Reparto de kits de comida en la casa comunal',
  otro: 'Ej.: Reunión del barrio para organizar la ayuda',
};
const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// ---------- Hacer un llamado ----------
export async function llamarView({ root, query }: ViewContext) {
  mount(root, skeletonRows(4));
  await Promise.all([whenConfigLoaded(), whenSessionLoaded()]);
  const saved = savedData();
  const kind0 = (CALL_KINDS as readonly string[]).includes(query.get('tipo') ?? '') ? query.get('tipo')! : '';
  const byLast = (() => {
    try {
      return String((JSON.parse(localStorage.getItem(LAST) ?? '{}') as { by_label?: string }).by_label ?? '');
    } catch {
      return '';
    }
  })();
  const today = new Date();

  mount(
    root,
    html`${backLink('#/publicar', 'Publicar')}
      ${pageHead('Hacer un llamado', 'Convoca a una minga, pide manos o avisa de un reparto. Se ve en el mapa y se comparte por WhatsApp.')}
      <form class="card form form-page" data-call novalidate>
        ${choiceGroup(
          'kind',
          '¿Qué tipo de llamado?',
          CALL_KINDS.map((k) => ({ value: k, label: callKindLabel(k), icon: callIcon(k) })),
          kind0,
          true,
          'group-title',
        )}
        <div class="field"><label for="cl-title">Título</label>
          <input class="input" id="cl-title" name="title" maxlength="120" required placeholder="${TITLE_HINT[kind0] ?? TITLE_HINT.limpieza}" /></div>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Cuándo?</legend>
          <div class="call-when-fields">
            <div class="field"><label for="cl-day">Día</label><input class="input" id="cl-day" name="day" type="date" required min="${localDay(today)}" value="${localDay(today)}" /></div>
            <div class="field"><label for="cl-from">Desde</label><input class="input" id="cl-from" name="from" type="time" required /></div>
            <div class="field"><label for="cl-to">Hasta <span class="hint">(opcional)</span></label><input class="input" id="cl-to" name="to" type="time" /></div>
          </div>
        </fieldset>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Dónde se encuentran?</legend>
          <div data-loc></div>
          <div class="field"><label for="cl-meet">Punto de encuentro</label>
            <input class="input" id="cl-meet" name="meeting_point" maxlength="200" required placeholder="Ej.: frente a la Escuela Fiscal 23" /></div>
          ${placeFields({ province: query.get('prov') || saved.province_code || null, canton: query.get('canton') || saved.canton_code || null, id: 'cl' })}
          <div class="field"><label for="cl-loc">Barrio, comunidad o recinto <span class="hint">(opcional)</span></label>
            <input class="input" id="cl-loc" name="locality" maxlength="120" /></div>
          <p class="notice">${icon('info')}<span>El punto se muestra exacto en el mapa para que la gente llegue. Elige un lugar público (escuela, parque, iglesia, casa comunal), no una casa.</span></p>
        </fieldset>
        <div class="stack-tight" data-for="people" ${kind0 === 'reparto' ? 'hidden' : ''}>
          <div class="field"><label for="cl-n">¿Cuántas personas hacen falta? <span class="hint">(opcional)</span></label>
            <input class="input num call-n" id="cl-n" name="people_needed" type="number" inputmode="numeric" min="1" max="10000" placeholder="20" /></div>
          <fieldset>
            <legend class="label">¿Qué deben llevar? <span class="hint">(opcional)</span></legend>
            <div class="choices">${BRING_ITEMS.map(
              (b) => html`<label class="choice"><input type="checkbox" name="bring" value="${b}" /><span>${BRING_LABELS[b]}</span></label>`,
            )}</div>
          </fieldset>
        </div>
        <div class="stack-tight" data-for="reparto" ${kind0 === 'reparto' ? '' : 'hidden'}>
          <fieldset>
            <legend class="label">¿Qué se reparte?</legend>
            <div class="choices">${CATEGORIES.map(
              (c) => html`<label class="choice"><input type="checkbox" name="cat" value="${c}" /><span>${catIcon(c)}${CATEGORY_LABELS[c]}</span></label>`,
            )}</div>
          </fieldset>
          <div class="field"><label for="cl-who">¿Para quién? <span class="hint">(opcional)</span></label>
            <input class="input" id="cl-who" name="for_whom" maxlength="200" placeholder="Ej.: familias afectadas del sector" /></div>
        </div>
        <details class="more" ${byLast ? 'open' : ''}>
          <summary>Agregar una descripción, quién convoca o un teléfono <span class="hint">(opcional)</span></summary>
          <div class="stack-tight">
            <div class="field"><label for="cl-desc">Descripción</label>
              <textarea class="textarea" id="cl-desc" name="description" maxlength="1000" rows="3" placeholder="Qué se va a hacer, cuánto dura, si hay comida o transporte…"></textarea></div>
            <div class="field"><label for="cl-by">Quién convoca</label>
              <input class="input" id="cl-by" name="by_label" maxlength="80" placeholder="Ej.: Junta parroquial, vecinos del barrio" value="${byLast}" /></div>
            <div class="field"><label for="cl-ph">Teléfono para preguntas</label>
              <input class="input" id="cl-ph" name="contact_phone" inputmode="tel" maxlength="24" placeholder="09…" />
              <span class="hint">Se mostrará a todos para que pregunten por WhatsApp. Déjalo vacío si prefieres no publicarlo.</span></div>
          </div>
        </details>
        ${honeypot()}
        <div data-turnstile></div>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('send')} Publicar el llamado</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-call]', root)!;
  const offLoc = locationField($('[data-loc]', form)!, {
    label: 'Punto de encuentro en el mapa',
    hint: 'Usa tu ubicación si estás ahí, o toca el lugar en el mapa.',
    required: true,
    center: () => {
      if (state.location) return { ...state.location, zoom: 15 };
      const p = getProvince($<HTMLSelectElement>('select[name=province_code]', form)?.value);
      return p ? { lat: p.lat, lng: p.lng, zoom: 10 } : null;
    },
  });
  const turnstile = await mountTurnstile($('[data-turnstile]', form)!);

  const offs = [
    offLoc,
    bindPlace(form),
    listen(form, 'change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.name !== 'kind') return;
      $('[data-for=people]', form)!.hidden = t.value === 'reparto';
      $('[data-for=reparto]', form)!.hidden = t.value !== 'reparto';
      $<HTMLInputElement>('#cl-title', form)!.placeholder = TITLE_HINT[t.value] ?? TITLE_HINT.otro;
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const v = readForm(form);
      const bring = $$<HTMLInputElement>('input[name=bring]:checked', form).map((i) => i.value);
      const cats = $$<HTMLInputElement>('input[name=cat]:checked', form).map((i) => i.value);
      const start = v.day && v.from ? new Date(`${v.day}T${v.from}`) : null;
      const end = v.day && v.to ? new Date(`${v.day}T${v.to}`) : null;
      const problem = !v.kind
        ? { text: 'Elige qué tipo de llamado es.', focus: 'input[name=kind]' }
        : (v.title ?? '').trim().length < 5
          ? { text: 'Escribe un título corto que diga qué se va a hacer.', focus: '#cl-title' }
          : !start
            ? { text: 'Elige el día y la hora de inicio.', focus: v.day ? '#cl-from' : '#cl-day' }
            : end && end <= start
              ? { text: 'La hora de fin tiene que ser después de la de inicio.', focus: '#cl-to' }
              : !v.lat || !v.lng
                ? { text: 'Marca el punto de encuentro: usa tu ubicación o tócalo en el mapa.', focus: '[data-loc-gps]' }
                : (v.meeting_point ?? '').trim().length < 3
                  ? { text: 'Escribe el punto de encuentro (por ejemplo, frente a qué lugar).', focus: '#cl-meet' }
                  : !v.province_code || !v.canton_code
                    ? { text: 'Elige la provincia y el cantón.', focus: 'select[name=province_code]' }
                    : v.kind === 'reparto' && !cats.length
                      ? { text: 'Toca qué se reparte.', focus: 'input[name=cat]' }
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
          '/calls',
          {
            kind: v.kind,
            title: v.title.trim(),
            description: v.description || undefined,
            province_code: v.province_code,
            canton_code: v.canton_code,
            locality: v.locality || undefined,
            meeting_point: v.meeting_point.trim(),
            lat: Number(v.lat),
            lng: Number(v.lng),
            starts_at: start!.toISOString(),
            ends_at: end ? end.toISOString() : null,
            people_needed: v.kind !== 'reparto' && v.people_needed ? Number(v.people_needed) : null,
            bring: v.kind !== 'reparto' ? bring : [],
            categories: v.kind === 'reparto' ? cats : [],
            for_whom: v.kind === 'reparto' ? v.for_whom || undefined : undefined,
            by_label: v.by_label || undefined,
            contact_phone: v.contact_phone || '',
            turnstile_token: turnstile(),
            website: v.website,
          },
          { key: sendKey(form) },
        );
        if (r.manage_token) saveLink({ kind: 'call', id: r.id, token: r.manage_token, title: v.title.trim() });
        localStorage.setItem(LAST, JSON.stringify({ by_label: v.by_label ?? '' }));
        if (!rememberOff()) rememberData({ province_code: v.province_code, canton_code: v.canton_code }, true);
        navigate(`/llamado/${r.id}?nuevo=1`);
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo publicar. Revisa tu conexión e inténtalo de nuevo: no se duplica.');
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}

// ---------- Un llamado ----------
function shareText(c: Call): string {
  const lines = [
    `${callKindLabel(c.kind)}: ${c.title}`,
    fullWhenText(c),
    `${c.meeting_point}, ${placeLabel(c.province_code, c.canton_code, c.locality)}`,
    c.people_needed ? `Hacen falta ${c.people_needed} personas.` : '',
    c.bring.length ? `Llevar: ${c.bring.map((b) => BRING_LABELS[b as BringItem]?.toLowerCase() ?? b).join(', ')}.` : '',
    c.kind === 'reparto' ? `Se reparte: ${c.categories.map((x) => CATEGORY_LABELS[x as Category]?.toLowerCase() ?? x).join(', ')}.` : 'Si vas, avísalo aquí:',
  ];
  return lines.filter(Boolean).join('\n');
}

export function llamadoView({ root, params, query }: ViewContext) {
  const id = params.id;
  const fresh = query.get('nuevo') === '1';
  let offs: (() => void)[] = [];

  const draw = (c: CallDetail) => {
    offs.forEach((o) => o());
    document.title = `${c.title} · Ecuador Ayuda`;
    const url = `${location.origin}/#/llamado/${c.id}`;
    const mine = myGoing(c.id);
    const canGo = c.kind !== 'reparto' && c.status !== 'cancelado' && !c.ended;
    const pct = c.people_needed ? Math.min(100, (c.going / c.people_needed) * 100) : 0;
    const wa = whatsappUrl(`${shareText(c)}\n${url}`);

    const goCard = canGo
      ? html`<section class="card act-card" aria-labelledby="h-go">
          <h2 class="sec-title" id="h-go">${mine ? 'Vas a ir' : '¿Vas a ir?'}</h2>
          <p class="num"><b>${goingText(c)}</b>${c.status === 'completo' ? ' · ya hay suficiente gente' : ''}</p>
          ${c.people_needed ? html`<div class="meter" aria-hidden="true"><i class="m-done" style="width:${pct}%"></i></div>` : ''}
          ${mine
            ? html`<p>Avisaste que van ${mine === 1 ? '1 persona' : `${mine} personas`} desde este teléfono.</p>
              <div class="btn-row"><button class="btn btn-secondary btn-sm" type="button" data-change>Cambiar cuántos van</button>
                <button class="btn btn-ghost btn-sm" type="button" data-not-going>Ya no voy</button></div>`
            : ''}
          <div class="call-go" data-go ${mine ? 'hidden' : ''}>
            <span class="label" id="go-n">¿Cuántos van, contándote?</span>
            <div class="call-stepper" role="group" aria-labelledby="go-n">
              <button class="step-btn" type="button" data-n="-1" aria-label="Uno menos">${icon('minus')}</button>
              <input class="input num" type="number" inputmode="numeric" min="1" max="30" value="${mine || 1}" data-people aria-labelledby="go-n" />
              <button class="step-btn" type="button" data-n="1" aria-label="Uno más">${icon('plus')}</button>
            </div>
            <button class="btn btn-primary btn-block" type="button" data-going>${icon('check')} ${mine ? 'Guardar' : 'Voy'}</button>
            <span class="hint">No pedimos tu nombre: solo cuenta cuántos llegan.</span>
          </div>
        </section>`
      : '';

    mount(
      root,
      html`${backLink('#/llamados', 'Llamados')}
        ${fresh && !c.ended
          ? html`<div class="notice ok mark-done" role="status">${icon('check')}<div><b>Listo: tu llamado está publicado.</b>
              <span>Compártelo en tus grupos de WhatsApp: así llega a más gente.</span>
              <a class="btn btn-wa btn-sm" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')} Compartir por WhatsApp</a></div></div>`
          : ''}
        ${c.status === 'cancelado' ? html`<p class="notice bad-notice" role="status">${icon('alert')}<span><b>Este llamado se canceló.</b> ${c.status_note}</span></p>` : ''}
        ${c.ended && c.status !== 'cancelado' ? html`<p class="notice">${icon('clock')}<span>Este llamado ya terminó.</span></p>` : ''}
        <header class="detail-head">
          <div class="row-tags"><span class="tag call">${callIcon(c.kind)} ${callKindLabel(c.kind)}</span>${callStatusTag(c)}</div>
          <h1>${c.title}</h1>
          <p class="muted">${icon('pin', 'inline-ico')} ${placeLabel(c.province_code, c.canton_code, c.locality)}</p>
        </header>
        <div class="cols">
          <div class="stack">
            <section class="card call-facts" aria-label="Cuándo y dónde">
              <div class="call-fact">${icon('calendar')}<div><span class="label">Cuándo</span><b>${whenText(c)}</b></div></div>
              <div class="call-fact">${icon('pin')}<div><span class="label">Punto de encuentro</span><b>${c.meeting_point}</b>
                <span class="muted small">${placeLabel(c.province_code, c.canton_code, c.locality)}</span></div></div>
              <div class="btn-row">
                <a class="btn btn-secondary btn-sm" href="${directionsUrl(c.lat, c.lng)}" target="_blank" rel="noopener">${icon('route')} Cómo llegar</a>
                <a class="btn btn-secondary btn-sm" href="#/mapa?llamado=${c.id}&capas=calls,needs">${icon('map')} Ver en el mapa</a>
              </div>
            </section>
            ${goCard}
            ${c.bring.length
              ? html`<section class="card" aria-labelledby="h-bring"><h2 class="sec-title" id="h-bring">Qué llevar</h2>
                  <ul class="mark-cats call-bring">${c.bring.map((b) => html`<li>${BRING_LABELS[b as BringItem] ?? b}</li>`)}</ul></section>`
              : ''}
            ${c.kind === 'reparto'
              ? html`<section class="card" aria-labelledby="h-rep"><h2 class="sec-title" id="h-rep">Qué se reparte</h2>
                  <ul class="mark-cats">${c.categories.map((x) => html`<li>${catIcon(x)}${CATEGORY_LABELS[x as Category] ?? x}</li>`)}</ul>
                  ${c.for_whom ? html`<p><span class="muted">Para:</span> ${c.for_whom}</p>` : ''}
                  <p class="small muted">Comparte este reparto con quien lo necesite.</p></section>`
              : ''}
            ${c.description ? html`<section class="card" aria-labelledby="h-desc"><h2 class="sec-title" id="h-desc">Más detalles</h2><p class="prewrap">${c.description}</p></section>` : ''}
          </div>
          <div class="stack">
            <section class="card stack-tight" aria-labelledby="h-by"><h2 class="sec-title" id="h-by">Quién convoca</h2>
              <p>${c.by_label || html`<span class="muted">No lo dijo</span>`}</p>
              ${c.contact_phone
                ? html`<div><a class="btn btn-wa btn-sm" href="${whatsappTo(c.contact_phone, `Hola, vi el llamado «${c.title}» en Ecuador Ayuda.`)}" target="_blank" rel="noopener">${icon('whatsapp')} Preguntar por WhatsApp</a></div>`
                : ''}
            </section>
            <section class="card"><h2 class="sec-title">Compartir</h2>${shareRow(url, shareText(c))}</section>
            ${c.can_manage && c.status !== 'cancelado' && !c.ended
              ? html`<section class="card stack-tight" aria-labelledby="h-own"><h2 class="sec-title" id="h-own">Este llamado es tuyo</h2>
                  ${c.kind !== 'reparto' ? html`<p class="small muted">Cuando haya suficiente gente, avísalo: el llamado sigue visible, pero ya no pide más.</p>` : ''}
                  <div class="btn-row">
                    ${c.kind !== 'reparto'
                      ? c.status === 'completo'
                        ? html`<button class="btn btn-secondary btn-sm" type="button" data-status="abierto">Volver a pedir gente</button>`
                        : html`<button class="btn btn-secondary btn-sm" type="button" data-status="completo">${icon('check')} Ya hay suficiente gente</button>`
                      : ''}
                    <button class="btn btn-ghost btn-sm muted-btn" type="button" data-cancel>Cancelar el llamado</button>
                  </div></section>`
              : ''}
            <div>${reportButton('call', c.id, 'Denunciar este llamado')}</div>
          </div>
        </div>`,
    );

    const people = $<HTMLInputElement>('[data-people]', root);
    const clamp = (n: number) => Math.min(30, Math.max(1, Math.round(n) || 1));
    offs = [
      bindCopy(root),
      bindReport(root),
      on(root, 'click', '[data-n]', (_e, btn) => {
        if (people) people.value = String(clamp(Number(people.value) + Number(btn.dataset.n)));
      }),
      on(root, 'click', '[data-change]', () => {
        const box = $('[data-go]', root);
        if (box) box.hidden = false;
        people?.focus();
      }),
      on(root, 'click', '[data-going]', async (_e, btn) => {
        const n = clamp(Number(people?.value));
        busy(btn as HTMLButtonElement);
        try {
          await api.post(`/calls/${c.id}/going`, { device: deviceKey(), people: n });
          setMyGoing(c.id, n);
          toast(n === 1 ? '¡Gracias! Te esperan.' : `¡Gracias! Esperan a ${n} personas.`);
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-not-going]', async (_e, btn) => {
        busy(btn as HTMLButtonElement);
        try {
          await api.post(`/calls/${c.id}/not-going`, { device: deviceKey() });
          setMyGoing(c.id, 0);
          toast('Listo, ya no cuentas para este llamado.');
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-status]', async (_e, btn) => {
        busy(btn as HTMLButtonElement);
        try {
          await api.post(`/calls/${c.id}/status`, { status: btn.dataset.status });
          toast(btn.dataset.status === 'completo' ? 'Listo: se muestra que ya hay suficiente gente.' : 'Listo: vuelve a pedir gente.');
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
      on(root, 'click', '[data-cancel]', async (_e, btn) => {
        const note = await askDialog({ title: 'Cancelar el llamado', text: 'Quienes pensaban ir verán el motivo en el llamado.', field: '¿Por qué se cancela?', required: true, confirm: 'Cancelar el llamado', danger: true });
        if (!note) return;
        busy(btn as HTMLButtonElement);
        try {
          await api.post(`/calls/${c.id}/status`, { status: 'cancelado', note });
          toast('Llamado cancelado.');
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
    ];
  };

  const load = async () => {
    try {
      draw(await api.get<CallDetail>(`/calls/${id}`));
    } catch (err) {
      mount(root, html`${backLink('#/llamados', 'Llamados')}${errorBox(err)}`);
      $('[data-retry]', root)?.addEventListener('click', () => void load(), { once: true });
    }
  };
  mount(root, skeletonRows(4));
  void load();
  return () => offs.forEach((o) => o());
}

// ---------- La lista ----------
export function llamadosView({ root, query }: ViewContext) {
  const kind = (CALL_KINDS as readonly string[]).includes(query.get('tipo') ?? '') ? query.get('tipo')! : '';
  const prov = /^\d{2}$/.test(query.get('prov') ?? '') ? query.get('prov')! : '';
  mount(
    root,
    html`${pageHead(
        'Llamados',
        'Mingas, manos que hacen falta y repartos de ayuda. Toca uno y di «Voy» para que sepan cuántos llegan.',
        html`<a class="btn btn-primary btn-sm" href="#/llamar">${icon('plus')} Hacer un llamado</a>`,
      )}
      <form class="list-filters call-filters" data-cfilters>
        <div class="chips" role="group" aria-label="Tipo de llamado">
          ${[{ k: '', l: 'Todos' }, ...CALL_KINDS.map((k) => ({ k, l: callKindLabel(k) }))].map(
            (o) => html`<button class="chip" type="button" data-kind="${o.k}" aria-pressed="${String(kind === o.k)}">${o.l}</button>`,
          )}
        </div>
        <label class="field"><span class="sr">Provincia</span><select class="select" name="prov">${provinceOptions(prov, 'Todo el país')}</select></label>
      </form>
      <div data-calls></div>`,
  );
  const box = $('[data-calls]', root)!;
  const p = new URLSearchParams({ cancelled: '1' });
  if (kind) p.set('kind', kind);
  if (prov) p.set('province', prov);
  void loadInto(
    box,
    () => api.get<{ items: Call[] }>(`/calls?${p}`),
    (r) => {
      if (!r.items.length) {
        mount(
          box,
          html`<div class="card">${emptyState(
            'broom',
            kind || prov ? 'No hay llamados con estos filtros' : 'No hay llamados por ahora',
            '¿Organizas una minga, necesitas manos o vas a repartir ayuda? Haz un llamado y compártelo por WhatsApp.',
            html`<a class="btn btn-primary btn-sm" href="#/llamar">Hacer un llamado</a>`,
          )}</div>`,
        );
        return;
      }
      // Agrupados por día: hoy, mañana y después.
      const days = new Map<string, Call[]>();
      for (const c of r.items) {
        const d = new Date(c.starts_at).getTime() < Date.now() ? 'Hoy' : dayLabel(c.starts_at);
        if (!days.has(d)) days.set(d, []);
        days.get(d)!.push(c);
      }
      mount(
        box,
        html`${[...days.entries()].map(
          ([d, list]) => html`<section class="card flush" aria-label="${d}"><h2 class="sec-title">${d.charAt(0).toUpperCase()}${d.slice(1)}</h2>
            <ul class="rows">${list.map(callRow)}</ul></section>`,
        )}`,
      );
    },
    4,
  );
  const form = $<HTMLFormElement>('[data-cfilters]', root)!;
  const go = (k: string, pv: string) => {
    const q = new URLSearchParams();
    if (k) q.set('tipo', k);
    if (pv) q.set('prov', pv);
    navigate(`/llamados${q.size ? `?${q}` : ''}`);
  };
  const offs = [
    on(form, 'click', '[data-kind]', (_e, btn) => go(btn.dataset.kind ?? '', readForm(form).prov ?? '')),
    listen(form, 'change', () => go(kind, readForm(form).prov ?? '')),
  ];
  return () => offs.forEach((o) => o());
}


