// "Pedir para mi necesidad": quien gestiona una necesidad pide productos de una donación.
import { $, $$, busy, html, listen, mount, toast } from '../dom';
import { icon } from '../icons';
import { api, ApiError, sendKey, type MyPub, type PubDetail } from '../api';
import { backLink, errorBox, pageHead, placeOf, skeletonRows, unitLabel } from '../components';
import { readForm, selectOptions, showFormError } from '../forms';
import { navigate, type ViewContext } from '../router';

export async function pedirView({ root, params }: ViewContext) {
  const id = params.id;
  mount(root, skeletonRows(5));
  let donation: PubDetail;
  let needs: MyPub[];
  try {
    const [d, my] = await Promise.all([api.get<PubDetail>(`/donations/${id}`), api.get<{ needs: MyPub[] }>('/my').catch(() => ({ needs: [] as MyPub[] }))]);
    donation = d;
    needs = my.needs.filter((n) => ['abierta', 'parcialmente_cubierta', 'cubierta'].includes(n.status));
  } catch (err) {
    mount(root, errorBox(err));
    return;
  }
  document.title = `Pedir: ${donation.title} · Ecuador Ayuda`;
  const free = donation.items.filter((it) => (it.qty_free ?? 0) > 0);
  const head = html`${backLink(`#/donacion/${id}`, 'Volver a la donación')}
    ${pageHead('Pedir esta donación', html`«${donation.title}» · ${placeOf(donation)}`)}`;

  if (donation.viewer.owner) {
    mount(root, html`${head}<div class="card"><p>Esta donación es tuya. Gestiónala desde <a href="#/gestionar/donacion/${id}">Gestionar</a>.</p></div>`);
    return;
  }
  if (!free.length) {
    mount(root, html`${head}<div class="card"><p>Esta donación ya está comprometida por completo. Mira otras <a href="#/donaciones">donaciones</a>.</p></div>`);
    return;
  }
  if (!needs.length) {
    mount(
      root,
      html`${head}<div class="card stack-tight">
        <p><b>Primero publica tu necesidad.</b> Para pedir una donación tienes que tener una necesidad publicada, así quien dona sabe para quién es y puede verificarla.</p>
        <div class="btn-row"><a class="btn btn-primary" href="#/publicar/necesidad">${icon('plus')} Publicar mi necesidad</a>
          <a class="btn btn-secondary" href="#/entrar?next=${encodeURIComponent(`/pedir/${id}`)}">Ya publiqué con mi cuenta</a></div>
        <p class="hint">Si publicaste sin cuenta, abre primero el enlace de gestión en este teléfono.</p>
      </div>`,
    );
    return;
  }

  mount(
    root,
    html`${head}
      <form class="card form form-page" data-request novalidate>
        <p class="muted">Quien dona verá tu pedido y decidirá si lo acepta. Después coordinan la entrega.</p>
        <div class="field"><label for="r-need">¿Para cuál de tus necesidades?</label>
          <select class="select" id="r-need" name="need_id" required>${selectOptions(
            needs.map((n) => ({ value: n.id, label: `${n.title} (${placeOf(n)})` })),
            needs.length === 1 ? needs[0].id : null,
            needs.length === 1 ? undefined : 'Elige la necesidad',
          )}</select></div>
        <fieldset class="stack-tight">
          <legend class="group-title">¿Cuánto pides?</legend>
          <p class="hint">Pide solo lo que te hace falta. Si un producto no está en tu necesidad, se agrega.</p>
          ${free.map(
            (it) => html`<label class="offer-line">
              <span><b>${it.label}</b><span class="row-sub">Disponibles: ${it.qty_free} ${unitLabel(it.unit)}</span></span>
              <span class="qty-field"><input class="input num" type="number" min="0" max="${it.qty_free}" step="1" value="0" inputmode="numeric" data-item="${it.id}" aria-label="Cantidad de ${it.label}" /> <span>${unitLabel(it.unit)}</span></span>
            </label>`,
          )}
        </fieldset>
        <details class="more">
          <summary>Agregar un mensaje <span class="hint">(opcional)</span></summary>
          <div class="field"><label for="r-msg">Mensaje para quien dona</label>
            <textarea class="textarea" id="r-msg" name="message" maxlength="500" placeholder="Ej.: Somos 12 familias en el albergue de la escuela; podemos retirarlo."></textarea></div>
        </details>
        <div class="btn-row"><button class="btn btn-primary btn-block-sm" type="submit">${icon('hand')} Enviar pedido</button></div>
      </form>`,
  );

  const form = $<HTMLFormElement>('[data-request]', root)!;
  const off = listen<SubmitEvent>(form, 'submit', async (e) => {
    e.preventDefault();
    showFormError(form, null);
    const v = readForm(form);
    if (!v.need_id) {
      showFormError(form, 'Elige para cuál de tus necesidades lo pides.');
      return;
    }
    const lines = $$<HTMLInputElement>('input[data-item]', form)
      .map((inp) => ({ donation_item_id: inp.dataset.item!, qty: Number(inp.value) }))
      .filter((l) => Number.isInteger(l.qty) && l.qty > 0);
    if (!lines.length) {
      showFormError(form, 'Escribe cuánto pides de al menos un producto.');
      return;
    }
    const btn = $<HTMLButtonElement>('button[type=submit]', form);
    busy(btn);
    try {
      await api.post('/commitments/request', { need_id: v.need_id, donation_id: id, lines, message: v.message || undefined }, { key: sendKey(form) });
      toast('Pedido enviado. Te avisamos cuando quien dona responda.');
      navigate(`/gestionar/necesidad/${v.need_id}`);
    } catch (err) {
      busy(btn, false);
      showFormError(form, err instanceof ApiError ? err.message : 'No se pudo enviar. Revisa tu conexión.');
    }
  });
  return off;
}
