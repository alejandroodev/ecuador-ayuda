// Seguimiento público de una entrega por su código (ENT-XXXXXX): estado y productos, sin datos personales.
import { $, fmtDateTime, fmtNum, html, listen, mount } from '../dom';
import { icon } from '../icons';
import { api, type Tracking } from '../api';
import { deliveryStatusTag, loadInto, pageHead, shareRow, bindCopy, transportLabel, unitLabel } from '../components';
import { timeline } from './entrega';
import { navigate, type ViewContext } from '../router';

const CODE_RE = /^ENT-[A-Z0-9]{4,10}$/;

export function seguimientoView({ root, params }: ViewContext) {
  const code = (params.code ?? '').toUpperCase();
  mount(
    root,
    html`${pageHead('Seguimiento de una entrega', 'Escribe el código que te compartieron (por ejemplo ENT-7K2M9Q). No muestra nombres, teléfonos ni direcciones.')}
      <form class="card track-form inline-form" data-track role="search">
        <label class="sr" for="t-code">Código de la entrega</label>
        <input class="input num" id="t-code" name="code" required placeholder="ENT-XXXXXX" autocapitalize="characters" autocomplete="off" value="${code}" />
        <button class="btn btn-primary" type="submit">${icon('search')} Buscar</button>
      </form>
      <div data-track-result></div>`,
  );
  const form = $<HTMLFormElement>('[data-track]', root)!;
  const off = listen<SubmitEvent>(form, 'submit', (e) => {
    e.preventDefault();
    let v = ($<HTMLInputElement>('input[name=code]', form)!.value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (v && !v.startsWith('ENT-')) v = `ENT-${v.replace(/^ENT/, '')}`;
    if (!CODE_RE.test(v)) {
      $<HTMLInputElement>('input[name=code]', form)!.setCustomValidity('El código tiene la forma ENT-XXXXXX.');
      form.reportValidity();
      $<HTMLInputElement>('input[name=code]', form)!.setCustomValidity('');
      return;
    }
    navigate(`/seguimiento/${v}`);
  });
  if (!code) return off;

  const box = $('[data-track-result]', root)!;
  let offCopy: (() => void) | null = null;
  void loadInto(
    box,
    () => api.get<Tracking>(`/track/${encodeURIComponent(code)}`),
    (t) => {
      // Litros y kits no se suman: se dice cuántos productos llegaron completos.
      const complete = t.lines.filter((l) => l.qty_received >= l.qty_planned).length;
      const got = t.lines.some((l) => l.qty_received > 0);
      mount(
        box,
        html`<div class="cols">
          <div class="stack">
            <section class="card" aria-labelledby="h-st">
              <div class="row-tags">${deliveryStatusTag(t.status)}</div>
              <h2 class="num" id="h-st">${t.code}</h2>
              <p class="muted">${icon('route', 'inline-ico')} ${t.from} → ${t.to}</p>
              ${timeline(t.status, t.events)}
            </section>
          </div>
          <div class="stack">
            <section class="card flush" aria-labelledby="h-pr">
              <h2 class="sec-title" id="h-pr">Productos</h2>
              <div class="table-wrap"><table class="table">
                <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Previsto</th><th scope="col" class="num">Recibido</th></tr></thead>
                <tbody>${t.lines.map(
                  (l) => html`<tr><th scope="row">${l.label} <span class="muted small">(${unitLabel(l.unit)})</span></th><td class="num">${fmtNum(l.qty_planned)}</td><td class="num">${fmtNum(l.qty_received)}</td></tr>`,
                )}</tbody></table></div>
              ${got ? html`<p class="pad small muted">Llegaron completos ${complete} de ${t.lines.length} productos.</p>` : ''}
            </section>
            <section class="card"><dl class="facts">
              <div><dt>Traslado</dt><dd>${transportLabel(t.transport_mode)}</dd></div>
              ${t.planned_at ? html`<div><dt>Prevista</dt><dd>${fmtDateTime(t.planned_at)}</dd></div>` : ''}
              ${t.dispatched_at ? html`<div><dt>Salió</dt><dd>${fmtDateTime(t.dispatched_at)}</dd></div>` : ''}
              ${t.received_at ? html`<div><dt>Recibida</dt><dd>${fmtDateTime(t.received_at)}</dd></div>` : ''}
              <div><dt>Actualizada</dt><dd>${fmtDateTime(t.updated_at)}</dd></div>
            </dl></section>
            <section class="card"><h2 class="sec-title">Compartir</h2>${shareRow(`${location.origin}/#/seguimiento/${t.code}`, `Sigue la entrega ${t.code} en Ecuador Ayuda`)}</section>
          </div>
        </div>`,
      );
      offCopy?.();
      offCopy = bindCopy(box);
    },
    3,
  );
  return () => {
    off();
    offCopy?.();
  };
}
