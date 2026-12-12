// Diálogo para elegir la ubicación: GPS o búsqueda de ciudad.
import { html, mount, on, $, toast, busy } from './dom';
import { icon } from './icons';
import { searchPlaces, useGps, usePlace, type Place } from './location';

let dialog: HTMLDialogElement | null = null;

export function openLocationSheet() {
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'sheet';
    document.body.appendChild(dialog);
  }
  const d = dialog;
  mount(
    d,
    html`<div class="sheet-in">
      <div class="sheet-head">
        <h2>¿Dónde estás?</h2>
        <button class="btn btn-ghost btn-sm" type="button" data-close>Cerrar</button>
      </div>
      <p class="muted small">Usamos tu ubicación para mostrar el pronóstico, las alertas y los puntos de ayuda de tu zona. No se guarda en el servidor.</p>
      <button class="btn btn-primary btn-block" type="button" data-gps>${icon('locate')} Usar mi ubicación actual</button>
      <form class="field" data-search role="search">
        <label for="place-q">O busca tu ciudad o parroquia</label>
        <div style="display:flex;gap:8px">
          <input class="input" id="place-q" name="q" type="search" autocomplete="off" placeholder="Ej.: Babahoyo, Portoviejo, Quito" />
          <button class="btn btn-secondary" type="submit" aria-label="Buscar">${icon('search')}</button>
        </div>
      </form>
      <div class="sheet-results card flush" data-results hidden></div>
    </div>`,
  );

  let places: Place[] = [];
  const offs = [
    on(d, 'click', '[data-close]', () => d.close()),
    on(d, 'click', '[data-gps]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      try {
        await useGps();
        d.close();
      } catch (err) {
        toast((err as Error).message, 'error', 6000);
      } finally {
        busy(btn as HTMLButtonElement, false);
      }
    }),
    on(d, 'submit', '[data-search]', async (e) => {
      e.preventDefault();
      const q = ($('#place-q', d) as HTMLInputElement).value;
      const box = $('[data-results]', d)!;
      box.hidden = false;
      mount(box, html`<div style="padding:16px"><div class="skel skel-line"></div><div class="skel skel-line" style="width:70%"></div></div>`);
      try {
        places = await searchPlaces(q);
        mount(
          box,
          places.length
            ? html`<ul class="rows">${places.map(
                (p, i) =>
                  html`<li><button class="row-link" type="button" data-place="${i}">
                    <span class="ico">${icon('pin')}</span>
                    <span class="row-main"><span class="row-title">${p.name}</span><span class="row-sub">${p.detail}</span></span>
                  </button></li>`,
              )}</ul>`
            : html`<p style="padding:16px" class="muted">No encontramos ese lugar. Prueba con el nombre de la ciudad o la parroquia.</p>`,
        );
      } catch (err) {
        mount(box, html`<p style="padding:16px" class="muted">${(err as Error).message}</p>`);
      }
    }),
    on(d, 'click', '[data-place]', (_e, el) => {
      const p = places[Number(el.dataset.place)];
      if (p) {
        usePlace(p);
        d.close();
      }
    }),
  ];
  d.addEventListener('close', () => offs.forEach((off) => off()), { once: true });
  d.showModal();
}
