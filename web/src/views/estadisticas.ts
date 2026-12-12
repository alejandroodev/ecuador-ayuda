// Estadísticas públicas: solo cuentan movimientos confirmados. Tablas con barras (la cifra siempre en texto).
import { provinceName } from '../../../src/shared/territory';
import { $, fmtDateTime, fmtNum, html, listen, mount, type Html } from '../dom';
import { catIcon, catLabel, loadInto, loadStats, pageHead, unitLabel } from '../components';
import { provinceOptions } from '../forms';
import type { Stats } from '../api';
import type { ViewContext } from '../router';

/** Celda con la cifra y una barra proporcional al máximo de la columna (decorativa: la cifra es el dato). */
function barCell(v: number, max: number): Html {
  const pct = max > 0 ? Math.max(v > 0 ? 2 : 0, (v / max) * 100) : 0;
  return html`<td class="bar-cell"><span class="num">${fmtNum(v)}</span><span class="bar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span></td>`;
}

export function estadisticasView({ root, query }: ViewContext) {
  const province = query.get('province') ?? '';
  mount(
    root,
    html`${pageHead('Estadísticas', 'Cuánta ayuda se pidió, se ofreció y se entregó. Solo cuenta lo que quien recibe confirmó.')}
      <form class="card filters-card inline-form" data-sfilter>
        <label class="field"><span class="label">Provincia</span><select class="select" name="province">${provinceOptions(province, 'Todo el país')}</select></label>
      </form>
      <div class="stats-body" data-stats></div>`,
  );
  const box = $('[data-stats]', root)!;
  const form = $<HTMLFormElement>('[data-sfilter]', root)!;

  const draw = (s: Stats) => {
    const prov = [...s.by_province].filter((p) => p.total || p.donations || p.deliveries).sort((a, b) => b.open - a.open || b.total - a.total);
    const maxOpen = Math.max(0, ...prov.map((p) => p.open));
    const maxDel = Math.max(0, ...prov.map((p) => p.deliveries));
    const cats = [...s.by_category].sort((a, b) => b.needs_open - a.needs_open);
    const maxCat = Math.max(0, ...cats.map((c) => c.needs_open));
    const maxCatRec = Math.max(0, ...cats.map((c) => c.deliveries_received));
    const units = s.by_unit.filter((u) => u.pending || u.offered || u.committed || u.received || u.distributed);
    const anyDistributed = units.some((u) => u.distributed);
    mount(
      box,
      html`<section class="stat-tiles" aria-label="Resumen${s.province ? ` de ${provinceName(s.province)}` : ''}">
          <div class="stat-tile"><b class="num">${fmtNum(s.needs.open)}</b><span>${s.needs.open === 1 ? 'necesidad abierta' : 'necesidades abiertas'}</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.needs.critical)}</b><span>con urgencia crítica</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.needs.covered)}</b><span>${s.needs.covered === 1 ? 'necesidad cubierta' : 'necesidades cubiertas'}</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.donations.available)}</b><span>${s.donations.available === 1 ? 'donación disponible' : 'donaciones disponibles'}</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.deliveries.completed)}</b><span>${s.deliveries.completed === 1 ? 'entrega recibida' : 'entregas recibidas'}</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.deliveries.active)}</b><span>entregas en curso</span></div>
          ${s.deliveries.distributed_at_points ? html`<div class="stat-tile"><b class="num">${fmtNum(s.deliveries.distributed_at_points)}</b><span>${s.deliveries.distributed_at_points === 1 ? 'reparto en centros de acopio' : 'repartos en centros de acopio'}</span></div>` : ''}
          <div class="stat-tile"><b class="num">${fmtNum(s.organizations.verified)}</b><span>${s.organizations.verified === 1 ? 'organización verificada' : 'organizaciones verificadas'}</span></div>
          <div class="stat-tile"><b class="num">${fmtNum(s.volunteers)}</b><span>${s.volunteers === 1 ? 'persona voluntaria' : 'personas voluntarias'}</span></div>
        </section>

        ${!s.province
          ? html`<section class="card flush" aria-labelledby="h-prov">
              <h2 class="sec-title" id="h-prov">Por provincia</h2>
              ${prov.length
                ? html`<div class="table-wrap"><table class="table bars">
                    <caption class="sr">Necesidades, donaciones y entregas por provincia, de más a menos necesidades abiertas</caption>
                    <thead><tr><th scope="col">Provincia</th><th scope="col" class="num">Necesidades abiertas</th><th scope="col" class="num">Críticas</th><th scope="col" class="num">Cubiertas</th><th scope="col" class="num">Donaciones</th><th scope="col" class="num">Entregas recibidas</th></tr></thead>
                    <tbody>${prov.map(
                      (p) => html`<tr><th scope="row"><a href="#/estadisticas?province=${p.province_code}">${provinceName(p.province_code)}</a></th>
                        ${barCell(p.open, maxOpen)}<td class="num">${fmtNum(p.critical)}</td><td class="num">${fmtNum(p.covered)}</td>
                        <td class="num">${fmtNum(p.donations)}</td>${barCell(p.deliveries, maxDel)}</tr>`,
                    )}</tbody></table></div>`
                : html`<p class="pad muted">Aún no hay publicaciones.</p>`}
            </section>`
          : ''}

        <section class="card flush" aria-labelledby="h-cat">
          <h2 class="sec-title" id="h-cat">Por categoría</h2>
          <div class="table-wrap"><table class="table bars">
            <caption class="sr">Necesidades abiertas, donaciones disponibles y entregas recibidas por categoría</caption>
            <thead><tr><th scope="col">Categoría</th><th scope="col" class="num">Necesidades abiertas</th><th scope="col" class="num">Donaciones disponibles</th><th scope="col" class="num">Entregas recibidas</th></tr></thead>
            <tbody>${cats.map(
              (c) => html`<tr><th scope="row"><span class="cat-cell">${catIcon(c.category)}${catLabel(c.category)}</span></th>
                ${barCell(c.needs_open, maxCat)}<td class="num">${fmtNum(c.donations_available)}</td>${barCell(c.deliveries_received, maxCatRec)}</tr>`,
            )}</tbody></table></div>
        </section>

        <section class="card flush" aria-labelledby="h-units">
          <h2 class="sec-title" id="h-units">Cantidades</h2>
          <p class="pad-x small muted">Por unidad de medida (no se suman kilos con litros). «Falta» es lo pedido que nadie ha comprometido todavía.</p>
          ${units.length
            ? html`<div class="table-wrap"><table class="table">
                <caption class="sr">Cantidades pedidas, ofrecidas, comprometidas y recibidas por unidad</caption>
                <thead><tr><th scope="col">Unidad</th><th scope="col" class="num">Falta</th><th scope="col" class="num">Ofrecido</th><th scope="col" class="num">Comprometido</th><th scope="col" class="num">Recibido</th>${anyDistributed ? html`<th scope="col" class="num">Repartido en centros</th>` : ''}</tr></thead>
                <tbody>${units.map(
                  (u) => html`<tr><th scope="row">${unitLabel(u.unit)}</th><td class="num">${fmtNum(u.pending)}</td><td class="num">${fmtNum(u.offered)}</td>
                    <td class="num">${fmtNum(u.committed)}</td><td class="num"><b>${fmtNum(u.received)}</b></td>${anyDistributed ? html`<td class="num"><b>${fmtNum(u.distributed ?? 0)}</b></td>` : ''}</tr>`,
                )}</tbody></table></div>`
            : html`<p class="pad muted">Aún no hay cantidades registradas.</p>`}
        </section>
        <p class="hint">Actualizado ${fmtDateTime(s.updated_at)}. Las publicaciones ocultas por moderación no cuentan.</p>`,
    );
  };

  const load = (p: string) => loadInto(box, () => loadStats(p), draw, 4);
  void load(province);
  return listen(form, 'change', () => {
    const p = new FormData(form).get('province')?.toString() ?? '';
    history.replaceState(null, '', `#/estadisticas${p ? `?province=${p}` : ''}`);
    void load(p);
  });
}
