// Listas públicas de necesidades y donaciones, con filtros que quedan en la dirección (se pueden compartir).
import { CATEGORIES, CATEGORY_LABELS, URGENCIES, URGENCY_LABELS } from '../../../src/shared/constants';
import { $, busy, fmtNum, html, listen, mount, on, toast } from '../dom';
import { icon } from '../icons';
import { api, type Pub } from '../api';
import { emptyState, errorBox, pageHead, pubRow, skeletonRows } from '../components';
import { cantonOptions, provinceOptions, selectOptions } from '../forms';
import { state } from '../state';
import { useGps } from '../location';
import type { ViewContext } from '../router';

const PAGE = 30;

export const necesidadesView = (ctx: ViewContext) => listView(ctx, 'need');
export const donacionesView = (ctx: ViewContext) => listView(ctx, 'donation');

function listView({ root, query }: ViewContext, kind: 'need' | 'donation') {
  const isNeed = kind === 'need';
  const base = isNeed ? 'necesidades' : 'donaciones';
  const q = (k: string) => query.get(k) ?? '';
  mount(
    root,
    html`${pageHead(
        isNeed ? 'Necesidades' : 'Donaciones',
        isNeed ? 'Lo que hace falta en cada zona. Entra a una para ofrecer ayuda.' : 'Lo que personas y organizaciones pueden dar. Si gestionas una necesidad, puedes pedirlo.',
        html`<div class="btn-row">${isNeed ? html`<a class="btn btn-secondary" href="#/zonas">${icon('pin')} Por zona</a>` : ''}<a class="btn btn-primary" href="#/publicar/${isNeed ? 'necesidad' : 'donacion'}">${icon('plus')} ${isNeed ? 'Publicar necesidad' : 'Publicar donación'}</a></div>`,
      )}
      <form class="card filters-card" data-filters role="search">
        <div class="field search-field">
          <label class="sr" for="f-q">Buscar</label>
          ${icon('search')}
          <input class="input" id="f-q" name="q" type="search" placeholder="${isNeed ? 'Buscar: agua, colchones, Esmeraldas…' : 'Buscar: kits, ropa, Manabí…'}" value="${q('q')}" />
        </div>
        <div class="filter-grid" data-place>
          <label class="field"><span class="label">Provincia</span><select class="select" name="province_code">${provinceOptions(q('province'), 'Todo el país')}</select></label>
          <label class="field"><span class="label">Cantón</span><select class="select" name="canton_code">${cantonOptions(q('province'), q('canton'), 'Todos')}</select></label>
          <label class="field"><span class="label">Categoría</span><select class="select" name="category">${selectOptions(
            CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
            q('category'),
            'Todas',
          )}</select></label>
          ${isNeed
            ? html`<label class="field"><span class="label">Urgencia</span><select class="select" name="urgency">${selectOptions(
                [...URGENCIES].reverse().map((u) => ({ value: u, label: URGENCY_LABELS[u] })),
                q('urgency'),
                'Todas',
              )}</select></label>`
            : ''}
          <label class="field"><span class="label">Ordenar</span><select class="select" name="sort">${selectOptions(
            [
              { value: '', label: 'Más recientes' },
              ...(isNeed ? [{ value: 'urgencia', label: 'Más urgentes' }] : []),
              { value: 'cerca', label: 'Más cerca de mí' },
            ],
            q('sort'),
          )}</select></label>
          <label class="field"><span class="label">Estado</span><select class="select" name="status">${selectOptions(
            [
              { value: '', label: isNeed ? 'Abiertas' : 'Disponibles' },
              { value: 'todas', label: 'Todas' },
            ],
            q('status'),
          )}</select></label>
        </div>
        <label class="check"><input type="checkbox" name="verified" value="1" ${q('verified') === '1' ? 'checked' : ''} /> Solo verificadas</label>
      </form>
      <section aria-live="polite" data-results></section>`,
  );

  const form = $<HTMLFormElement>('[data-filters]', root)!;
  const results = $('[data-results]', root)!;
  let offset = 0;
  let items: Pub[] = [];
  let seq = 0;

  const params = () => {
    const fd = new FormData(form);
    const p = new URLSearchParams();
    const map: Record<string, string> = { province_code: 'province', canton_code: 'canton' };
    fd.forEach((v, k) => {
      const s = String(v).trim();
      if (s) p.set(map[k] ?? k, s);
    });
    return p;
  };

  const draw = (total: number) => {
    mount(
      results,
      items.length
        ? html`<p class="result-count muted num">${fmtNum(total)} ${isNeed ? (total === 1 ? 'necesidad' : 'necesidades') : total === 1 ? 'donación' : 'donaciones'}</p>
          <div class="card flush"><ul class="rows">${items.map(pubRow)}</ul></div>
          ${items.length < total ? html`<div class="center"><button class="btn btn-secondary" type="button" data-more>Ver más</button></div>` : ''}`
        : emptyState(
            'search',
            isNeed ? 'No encontramos necesidades con esos filtros' : 'No encontramos donaciones con esos filtros',
            'Prueba con otra provincia o quita algún filtro.',
            html`<a class="btn btn-secondary btn-sm" href="#/${base}">Quitar filtros</a>`,
          ),
    );
  };

  const load = async (more = false) => {
    const id = ++seq;
    const p = params();
    history.replaceState(null, '', `#/${base}${p.toString() ? `?${p}` : ''}`);
    if (p.get('sort') === 'cerca') {
      if (!state.location) {
        try {
          await useGps();
        } catch (err) {
          toast((err as Error).message, 'error', 6000);
          ($<HTMLSelectElement>('select[name=sort]', form)!).value = '';
          p.delete('sort');
        }
      }
      if (state.location) {
        p.set('lat', String(state.location.lat));
        p.set('lng', String(state.location.lng));
      }
    }
    if (!more) {
      offset = 0;
      items = [];
      mount(results, skeletonRows(5));
    }
    p.set('limit', String(PAGE));
    p.set('offset', String(offset));
    try {
      const r = await api.get<{ items: Pub[]; total: number }>(`/${isNeed ? 'needs' : 'donations'}?${p}`);
      if (id !== seq) return;
      items = more ? [...items, ...r.items] : r.items;
      offset = items.length;
      draw(r.total);
    } catch (err) {
      if (id !== seq) return;
      mount(results, errorBox(err));
      $('[data-retry]', results)?.addEventListener('click', () => void load(), { once: true });
    }
  };

  let timer = 0;
  const offs = [
    listen(form, 'change', (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.name === 'province_code') mount($('select[name=canton_code]', form)!, cantonOptions(t.value, '', 'Todos'));
      void load();
    }),
    listen(form, 'submit', (e) => {
      e.preventDefault();
      void load();
    }),
    listen($('input[name=q]', form)!, 'input', () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 400);
    }),
    on(results, 'click', '[data-more]', async (_e, btn) => {
      busy(btn as HTMLButtonElement);
      await load(true);
    }),
  ];
  void load();
  return () => {
    clearTimeout(timer);
    offs.forEach((o) => o());
  };
}
