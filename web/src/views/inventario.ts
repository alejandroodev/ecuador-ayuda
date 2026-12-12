// Inventario de un centro de acopio (para su organización): lo que hay libre y apartado, lo pendiente,
// registrar entradas (lo que dejan los vecinos, en lote y seguido) y salidas (reparto en el centro o
// pérdidas), recibir donaciones que dicen estar en el centro y el historial con quién hizo qué.
import { placeLabel } from '../../../src/shared/territory';
import { $, $$, busy, fmtDateTime, fmtNum, html, listen, mount, on, timeAgo, toast, type Html } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type InventoryView, type StockItem } from '../api';
import {
  askDialog,
  backLink,
  catIcon,
  emptyState,
  errorBox,
  loadCatalog,
  pageHead,
  qtyText,
  skeletonRows,
  todoCard,
  unitLabel,
  type Todo,
} from '../components';
import { choiceGroup, itemsEditor, readForm, showFormError } from '../forms';
import { navigate, type ViewContext } from '../router';

const DAY = 86_400_000;

/** "Vence en 5 días" / "Vencido", solo cuando falta poco. */
function expiryTag(iso: string | null): Html {
  if (!iso) return html``;
  const days = Math.ceil((Date.parse(iso) - Date.now()) / DAY);
  if (days < 0) return html`<span class="tag bad">Vencido</span>`;
  if (days <= 7) return html`<span class="tag warn">${days === 0 ? 'Vence hoy' : days === 1 ? 'Vence mañana' : `Vence en ${days} días`}</span>`;
  return html``;
}

const MOVE: Record<string, { label: string; ico: string }> = {
  ingreso: { label: 'Entrada', ico: 'plus' },
  reparto: { label: 'Repartido en el centro', ico: 'hand' },
  merma: { label: 'Pérdida o ajuste', ico: 'minus' },
  recepcion: { label: 'Entregado a una necesidad', ico: 'truck' },
  despacho: { label: 'Salió en una entrega', ico: 'truck' },
  compromiso: { label: 'Apartado para una entrega', ico: 'handshake' },
  liberacion: { label: 'Se liberó lo apartado', ico: 'refresh' },
};
const ORIGIN: Record<string, string> = { vecino: 'lo dejó un vecino', donacion: 'donación publicada', compra: 'compra', otro: 'otro origen' };

function stockRow(it: StockItem): Html {
  const out = it.free <= 0 && it.reserved <= 0;
  return html`<li class="stock-row ${out ? 'is-out' : ''}" data-stock="${it.label.toLowerCase()}">
    ${catIcon(it.category)}
    <span class="stock-name"><b>${it.label}</b>${expiryTag(it.expires_at)}</span>
    <span class="stock-qty num">${out ? html`<span class="muted">Agotado</span>` : html`<b>${qtyText(it.free, it.unit)}</b>`}
      ${it.reserved ? html`<span class="muted small">${fmtNum(it.reserved)} apartado${it.reserved === 1 ? '' : 's'}</span>` : ''}</span>
  </li>`;
}

// ---------- El inventario ----------
export function inventarioView({ root, params }: ViewContext) {
  const id = params.id;
  let offs: (() => void)[] = [];

  const draw = (v: InventoryView) => {
    offs.forEach((o) => o());
    const p = v.point;
    document.title = `Inventario · ${p.name} · Ecuador Ayuda`;
    const head = html`${backLink(`#/centro/${id}`, p.name)}${pageHead('Inventario', `${p.name} · ${placeLabel(p.province_code, p.canton_code)}`)}`;

    if (!v.inventory) {
      mount(
        root,
        html`${head}
          <section class="card stack-tight">
            <h2 class="sec-title">Lleva aquí lo que entra y sale del centro</h2>
            <p class="muted">Registra lo que dejan los vecinos sin que tengan que publicar nada, recibe las donaciones que dicen estar aquí y da a las necesidades desde lo que tienes. El público ve qué hay, pero no cuánto.</p>
            ${v.can_admin
              ? html`<div><button class="btn btn-primary" type="button" data-activate>${icon('box')} Activar el inventario</button></div>`
              : html`<p class="notice">${icon('info')}<span>Pide a quien administra la organización del centro que lo active.</span></p>`}
          </section>`,
      );
      offs = [
        on(root, 'click', '[data-activate]', async (_e, btn) => {
          busy(btn as HTMLButtonElement);
          try {
            await api.post(`/points/${id}/inventory`, {});
            toast('Inventario activado.');
            void load();
          } catch (err) {
            toast((err as Error).message, 'error', 6000);
            busy(btn as HTMLButtonElement, false);
          }
        }),
      ];
      return;
    }

    const inv = v.inventory;
    const todos: Todo[] = [];
    if (v.left_here.length)
      todos.push({
        ico: 'box',
        title: v.left_here.length === 1 ? 'Una donación dice estar aquí' : `${v.left_here.length} donaciones dicen estar aquí`,
        text: 'Si ya llegaron, recíbelas: pasan al inventario y avisamos a quien donó.',
        action: html`<button class="btn btn-primary btn-sm" type="button" data-jump="h-left">Recibir</button>`,
      });
    if (v.requests)
      todos.push({
        ico: 'hand',
        title: v.requests === 1 ? 'Una necesidad te pide productos' : `${v.requests} necesidades te piden productos`,
        text: 'Acepta lo que puedas dar; queda apartado para la entrega.',
        action: html`<a class="btn btn-primary btn-sm" href="#/gestionar/donacion/${inv.id}">Responder</a>`,
      });
    if (v.to_dispatch)
      todos.push({
        ico: 'truck',
        title: v.to_dispatch === 1 ? 'Una entrega por salir' : `${v.to_dispatch} entregas por salir`,
        text: 'Avisa cuando salgan para que quien recibe las espere.',
        action: html`<a class="btn btn-secondary btn-sm" href="#/gestionar/donacion/${inv.id}">Ver entregas</a>`,
      });
    const items = [...inv.items].sort((a, b) => Number(b.free > 0 || b.reserved > 0) - Number(a.free > 0 || a.reserved > 0) || a.label.localeCompare(b.label));
    const available = items.filter((i) => i.free > 0).length;

    mount(
      root,
      html`${head}
        ${todoCard(todos, { title: 'Todo al día', text: 'Registra lo que llega y lo que sale. Lo que tienes libre ya aparece para las necesidades.' })}
        <div class="inv-actions">
          <a class="btn btn-primary" href="#/centro/${id}/entrada">${icon('plus')} Registrar entrada</a>
          <a class="btn btn-secondary" href="#/centro/${id}/salida">${icon('minus')} Registrar salida</a>
        </div>
        ${v.today ? html`<p class="muted small">Hoy: ${fmtNum(v.today.in)} ${v.today.in === 1 ? 'entrada' : 'entradas'} y ${fmtNum(v.today.out)} ${v.today.out === 1 ? 'salida' : 'salidas'}.</p>` : ''}
        <section class="card flush" aria-labelledby="h-stock">
          <h2 class="sec-title" id="h-stock">Lo que hay <span class="muted small num">${fmtNum(available)} con algo libre</span></h2>
          ${items.length
            ? html`${items.length > 8
                ? html`<div class="pad-x"><div class="field search-field">${icon('search')}<input class="input" type="search" data-stock-search placeholder="Buscar en el inventario…" aria-label="Buscar en el inventario" /></div></div>`
                : ''}
              <p class="pad-x small muted">Libre para dar · apartado para entregas</p>
              <ul class="stock-list" data-stock-list>${items.map(stockRow)}</ul>`
            : emptyState('box', 'El inventario está vacío', 'Registra lo primero que llegue al centro.', html`<a class="btn btn-primary btn-sm" href="#/centro/${id}/entrada">Registrar entrada</a>`)}
          <div class="pad btn-row">
            <a class="btn btn-secondary btn-sm" href="#/zonas">${icon('pin')} Dar a una zona</a>
            <a class="btn btn-ghost btn-sm" href="#/gestionar/donacion/${inv.id}">Necesidades que puedes cubrir</a>
          </div>
        </section>
        ${v.left_here.length
          ? html`<section class="card flush" aria-labelledby="h-left">
              <h2 class="sec-title" id="h-left" tabindex="-1">Dicen estar aquí</h2>
              <p class="pad-x small muted">Donaciones publicadas como «Está en un centro de acopio» con este centro.</p>
              <ul class="rows">${v.left_here.map(
                (d) => html`<li class="cm-group">
                  <div class="cm-main"><a class="row-title" href="#/donacion/${d.id}">${d.title}</a>
                    <span class="row-sub">${d.items.map((i) => `${i.label} · ${qtyText(i.free, i.unit)}`).join(', ')}</span>
                    <span class="row-sub">Publicada ${timeAgo(d.created_at)}</span></div>
                  <div><button class="btn btn-primary btn-sm" type="button" data-receive="${d.id}">${icon('check')} Recibir en inventario</button></div>
                </li>`,
              )}</ul>
            </section>`
          : ''}
        <details class="card history">
          <summary>${icon('clock')} Historial</summary>
          ${v.history?.length
            ? html`<ul class="plain small history-list">${v.history.map((m) => {
                const k = MOVE[m.kind] ?? { label: m.kind, ico: 'dots' };
                return html`<li><span><b>${k.label}</b> · ${m.label ?? ''} <span class="num">${m.qty > 0 ? '+' : ''}${fmtNum(m.qty)} ${unitLabel(m.unit ?? '')}</span></span>
                  ${m.origin || m.note ? html`<span class="muted">${[ORIGIN[m.origin] ?? '', m.note].filter(Boolean).join(' · ')}</span>` : ''}
                  <span class="muted">${m.actor} · ${fmtDateTime(m.created_at)}</span></li>`;
              })}</ul>`
            : html`<p class="small muted">Aún no hay movimientos.</p>`}
        </details>
        <p class="small muted">${icon('eye', 'inline-ico')} El público ve qué hay, sin cantidades. <a href="#/donacion/${inv.id}">Ver cómo se ve</a>.</p>`,
    );

    offs = [
      on(root, 'click', '[data-jump]', (_e, btn) => {
        const t = document.getElementById(btn.dataset.jump!);
        t?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        t?.focus({ preventScroll: true });
      }),
      on(root, 'input', '[data-stock-search]', (_e, input) => {
        const q = (input as HTMLInputElement).value.trim().toLowerCase();
        for (const li of $$<HTMLElement>('[data-stock]', root)) li.hidden = Boolean(q) && !li.dataset.stock!.includes(q);
      }),
      on(root, 'click', '[data-receive]', async (_e, btn) => {
        const ok = await askDialog({
          title: 'Recibir en el inventario',
          text: 'Lo que no está apartado para una necesidad se suma al inventario y avisamos a quien donó. Si llegó menos, recíbelo y después registra la diferencia como pérdida.',
          confirm: 'Sí, ya llegó',
        });
        if (ok === null) return;
        busy(btn as HTMLButtonElement);
        try {
          await api.post(`/points/${id}/inventory/receive/${btn.dataset.receive}`, {}, { key: sendKey(btn as HTMLElement) });
          toast('Recibido: ya está en el inventario.');
          void load();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          busy(btn as HTMLButtonElement, false);
        }
      }),
    ];
  };

  const load = async () => {
    mount(root, skeletonRows(6));
    try {
      draw(await api.get<InventoryView>(`/points/${id}/inventory`));
    } catch (err) {
      mount(root, errorBox(err));
      $('[data-retry]', root)?.addEventListener('click', () => void load(), { once: true });
    }
  };
  void load();
  return () => offs.forEach((o) => o());
}

// ---------- Registrar entrada ----------
export async function entradaView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(4));
  let v: InventoryView;
  let catalog;
  try {
    [v, catalog] = await Promise.all([api.get<InventoryView>(`/points/${id}/inventory`), loadCatalog()]);
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  if (!v.inventory) {
    navigate(`/centro/${id}/inventario`);
    return;
  }
  const done: string[] = [];
  mount(
    root,
    html`${backLink(`#/centro/${id}/inventario`, 'Inventario')}
      ${pageHead('Registrar entrada', v.point.name)}
      <form class="card form form-page" data-entry novalidate>
        ${choiceGroup(
          'origin',
          '¿De dónde viene?',
          [
            { value: 'vecino', label: 'Lo dejó un vecino' },
            { value: 'compra', label: 'Compra' },
            { value: 'otro', label: 'Otro' },
          ],
          'vecino',
          true,
          'group-title',
        )}
        ${v.left_here.length
          ? html`<p class="notice">${icon('info')}<span>¿Es una donación publicada que dice estar aquí? <a href="#/centro/${id}/inventario">Recíbela desde el inventario</a>: así avisamos a quien donó.</span></p>`
          : ''}
        <div data-items-editor></div>
        <details class="more">
          <summary>Agregar una nota <span class="hint">(opcional)</span></summary>
          <div class="field"><label for="en-note">Nota</label><input class="input" id="en-note" name="note" maxlength="300" placeholder="Ej.: llegó en la camioneta de la parroquia" /></div>
        </details>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('check')} Registrar entrada</button></div>
        <div data-done aria-live="polite"></div>
      </form>`,
  );
  const form = $<HTMLFormElement>('[data-entry]', root)!;
  const editor = itemsEditor($('[data-items-editor]', form)!, catalog, 'donation', [], undefined, {
    first: 'Toca lo que llegó',
    more: '¿Llegó algo más? Toca para agregar',
  });
  const off = listen<SubmitEvent>(form, 'submit', async (e) => {
    e.preventDefault();
    showFormError(form, null);
    const items = editor.read();
    if (typeof items === 'string') {
      showFormError(form, items);
      editor.focusProblem();
      return;
    }
    const f = readForm(form);
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    try {
      await api.post(
        `/points/${id}/inventory/in`,
        {
          origin: f.origin,
          note: f.note || undefined,
          items: items.map((it) => ({
            product_id: it.product_id ?? null,
            ...(it.product_id ? {} : { category: it.category, label: it.label }),
            unit: it.unit,
            qty: it.qty,
            expires_at: it.expires_at ?? null,
          })),
        },
        { key: sendKey(form) },
      );
      // Listo para la siguiente: se vacía, con una clave de envío nueva, y se anota lo registrado.
      const names = items.map((it) => `${(it.product_id ? catalog.products.find((p) => p.id === it.product_id)?.name : it.label) ?? ''} · ${qtyText(it.qty, it.unit)}`);
      done.unshift(`${names.join(', ')}`);
      toast(items.length === 1 ? 'Entrada registrada.' : `Entrada registrada: ${items.length} productos.`);
      editor.setItems([]);
      const noteIn = $<HTMLInputElement>('input[name=note]', form);
      if (noteIn) noteIn.value = '';
      delete form.dataset.sendKey;
      mount(
        $('[data-done]', form)!,
        html`<div class="done-list"><p class="label">Registrado ahora</p><ul class="plain small">${done.slice(0, 6).map((d) => html`<li>${icon('check', 'inline-ico')} ${d}</li>`)}</ul>
          <a class="btn btn-ghost btn-sm" href="#/centro/${id}/inventario">Ver el inventario</a></div>`,
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showFormError(form, err instanceof ApiError ? err.message : 'No se pudo registrar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      busy(btn, false);
    }
  });
  return () => {
    off();
    editor.destroy();
  };
}

// ---------- Registrar salida ----------
export async function salidaView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(4));
  let v: InventoryView;
  try {
    v = await api.get<InventoryView>(`/points/${id}/inventory`);
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  if (!v.inventory) {
    navigate(`/centro/${id}/inventario`);
    return;
  }
  const free = v.inventory.items.filter((i) => i.free > 0);
  mount(
    root,
    html`${backLink(`#/centro/${id}/inventario`, 'Inventario')}
      ${pageHead('Registrar salida', v.point.name)}
      ${free.length
        ? html`<form class="card form form-page" data-exit novalidate>
            ${choiceGroup(
              'kind',
              '¿Qué pasó?',
              [
                { value: 'reparto', label: 'Se repartió en el centro' },
                ...(v.can_admin ? [{ value: 'merma', label: 'Pérdida o ajuste' }] : []),
              ],
              'reparto',
              true,
              'group-title',
            )}
            <p class="hint" data-kind-hint>Lo que la gente se llevó directamente del centro. Cuenta como ayuda entregada.</p>
            <div data-reason hidden>${choiceGroup(
              'reason',
              'Motivo',
              [
                { value: 'vencido', label: 'Vencido' },
                { value: 'danado', label: 'Dañado' },
                { value: 'conteo', label: 'Corrección de conteo' },
                { value: 'otro', label: 'Otro' },
              ],
              undefined,
              false,
            )}</div>
            <fieldset class="stack-tight">
              <legend class="group-title">¿Cuánto salió?</legend>
              <p class="hint">Solo puede salir lo libre; lo apartado sale con su entrega.</p>
              <div>${free.map(
                (it) => html`<label class="offer-line" data-stock="${it.label.toLowerCase()}">
                  <span><b>${it.label}</b><span class="row-sub">Libre: ${qtyText(it.free, it.unit)}</span></span>
                  <span class="qty-field"><input class="input num" type="number" inputmode="numeric" min="0" max="${it.free}" step="1" value="0" data-line="${it.id}" aria-label="Cuánto salió de ${it.label}" /> <span>${unitLabel(it.unit)}</span></span>
                </label>`,
              )}</div>
            </fieldset>
            <details class="more">
              <summary>Agregar una nota <span class="hint">(opcional)</span></summary>
              <div class="field"><label for="ex-note">Nota</label><input class="input" id="ex-note" name="note" maxlength="300" placeholder="Ej.: reparto del sábado a familias del sector" /></div>
            </details>
            <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('check')} Registrar salida</button></div>
          </form>`
        : html`<div class="card">${emptyState('box', 'No hay nada libre', 'Lo que queda está apartado para entregas, o el inventario está vacío.', html`<a class="btn btn-secondary btn-sm" href="#/centro/${id}/inventario">Volver al inventario</a>`)}</div>`}`,
  );
  const form = $<HTMLFormElement>('[data-exit]', root);
  if (!form) return;
  const offs = [
    listen(form, 'change', (e) => {
      if ((e.target as HTMLInputElement).name !== 'kind') return;
      const loss = (e.target as HTMLInputElement).value === 'merma';
      $('[data-reason]', form)!.hidden = !loss;
      $('[data-kind-hint]', form)!.textContent = loss
        ? 'Lo que ya no se puede dar (vencido, dañado) o una corrección después de contar.'
        : 'Lo que la gente se llevó directamente del centro. Cuenta como ayuda entregada.';
    }),
    listen<SubmitEvent>(form, 'submit', async (e) => {
      e.preventDefault();
      showFormError(form, null);
      const f = readForm(form);
      const lines = $$<HTMLInputElement>('input[data-line]', form)
        .map((i) => ({ item_id: i.dataset.line!, qty: Math.floor(Number(i.value)), max: Number(i.max) }))
        .filter((l) => l.qty > 0);
      if (!lines.length) {
        showFormError(form, 'Escribe cuánto salió de al menos un producto.');
        $<HTMLInputElement>('input[data-line]', form)?.focus();
        return;
      }
      const over = lines.find((l) => l.qty > l.max);
      if (over) {
        showFormError(form, `No puede salir más de lo libre (${over.max}).`);
        return;
      }
      if (f.kind === 'merma' && !f.reason) {
        showFormError(form, 'Elige el motivo de la pérdida.');
        return;
      }
      const btn = $<HTMLButtonElement>('button[type=submit]', form);
      busy(btn);
      try {
        await api.post(
          `/points/${id}/inventory/out`,
          { kind: f.kind, reason: f.kind === 'merma' ? f.reason : undefined, note: f.note || undefined, lines: lines.map(({ item_id, qty }) => ({ item_id, qty })) },
          { key: sendKey(form) },
        );
        toast(f.kind === 'merma' ? 'Pérdida registrada.' : 'Reparto registrado. ¡Gracias!');
        navigate(`/centro/${id}/inventario`);
      } catch (err) {
        busy(btn, false);
        showFormError(form, err instanceof ApiError ? err.message : 'No se pudo registrar. Revisa tu conexión e inténtalo de nuevo.');
      }
    }),
  ];
  return () => offs.forEach((o) => o());
}
