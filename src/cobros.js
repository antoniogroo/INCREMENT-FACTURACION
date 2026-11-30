/* ============ COBROS: BÚSQUEDA POR COLUMNA ============
   Dos tablas con un filtro bajo cada encabezado:
     · Facturas a crédito (PPD): por cobrar, pagadas o todas.
     · Complementos de pago emitidos.
   Se busca por serie, folio, UUID, fecha, RFC, nombre, conceptos (clave o descripción), moneda, total, saldo…
   En los montos se puede escribir 1500, >1000, <500 o 1000-2000. El filtrado es en la página, sin volver a pintarla. */

S.cobF = {estado: 'pend', q: '', f: {}, p: {}};
const normCob = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function coincideMonto(valor, q) {
  const t = q.replace(/[$,\s]/g, ''); if (!t) return true;
  const v = num(valor), m = t.match(/^(>=|<=|>|<)?(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/);
  if (!m) return String(valor).includes(t);
  const a = num(m[2]);
  if (m[3]) return v >= a && v <= num(m[3]);
  return m[1] === '>' ? v > a : m[1] === '<' ? v < a : m[1] === '>=' ? v >= a : m[1] === '<=' ? v <= a : String(r2(v)).includes(m[2]) || Math.abs(v - a) < 0.005;
}
const conceptosTxt = c => ((c.draft && c.draft.conceptos) || []).map(k => `${k.clave} ${k.descripcion}`).join(' · ');
const fDia = s => fmtDate(String(s || '').slice(0, 10));

/* Columnas: [clave, encabezado, valor para buscar, celda HTML, tipo] */
const COLS_PPD = [
  ['serie', 'Serie', c => c.serie, c => `<span class="mono">${esc(c.serie)}</span>`],
  ['folio', 'Folio', c => c.folio, c => `<span class="mono">${esc(c.folio)}</span>`],
  ['uuid', 'UUID', c => c.uuid, c => `<span class="mono small" title="${esc(c.uuid)}">…${esc(String(c.uuid).slice(-8))}</span>`],
  ['fecha', 'Fecha', c => fDia(c.fecha) + ' ' + String(c.fecha || '').slice(0, 10), c => `<span class="mono nw">${fDia(c.fecha)}</span>`],
  ['rfc', 'RFC', c => c.receptor.rfc, c => `<span class="mono nw">${esc(c.receptor.rfc)}</span>`],
  ['nombre', 'Cliente', c => c.receptor.nombre, c => `<span class="rs" title="${esc(c.receptor.nombre)}">${esc(c.receptor.nombre)}</span>`],
  ['conceptos', 'Conceptos', conceptosTxt, c => `<span class="small rs" title="${esc(conceptosTxt(c))}">${esc(conceptosTxt(c) || '—')}</span>`],
  ['moneda', 'Mon.', c => c.moneda, c => `<span class="mono">${esc(c.moneda)}</span>`],
  ['total', 'Total', c => c.total, c => money(c.total, c.moneda), 'monto'],
  ['saldo', 'Saldo', c => c.saldo, c => `<b>${money(c.saldo, c.moneda)}</b>`, 'monto'],
  ['parc', 'Pagos', c => (c.pagos || []).length, c => `<span class="mono">${(c.pagos || []).length}</span>`]
];
const COLS_REP = [
  ['serie', 'Serie', c => c.serie, c => `<span class="mono">${esc(c.serie)}</span>`],
  ['folio', 'Folio', c => c.folio, c => `<span class="mono">${esc(c.folio)}</span>`],
  ['uuid', 'UUID', c => c.uuid, c => `<span class="mono small" title="${esc(c.uuid)}">…${esc(String(c.uuid).slice(-8))}</span>`],
  ['fecha', 'Fecha', c => fDia(c.fecha) + ' ' + String(c.fecha || '').slice(0, 10), c => `<span class="mono nw">${fDia(c.fecha)}</span>`],
  ['rfc', 'RFC', c => c.receptor.rfc, c => `<span class="mono nw">${esc(c.receptor.rfc)}</span>`],
  ['nombre', 'Cliente', c => c.receptor.nombre, c => `<span class="rs" title="${esc(c.receptor.nombre)}">${esc(c.receptor.nombre)}</span>`],
  ['facturas', 'Facturas pagadas', c => (c.pagosDe || []).map(p => `${p.folio} ${p.uuid || ''}`).join(' '), c => `<span class="mono small">${esc((c.pagosDe || []).map(p => `${p.folio} (parc. ${p.parc})`).join(', '))}</span>`],
  ['forma', 'Forma', c => `${c.forma || ''} ${lbl(CAT.formaPago, c.forma)}`, c => `<span class="mono">${esc(c.forma || '')}</span>`],
  ['monto', 'Monto', c => c.montoPago, c => `<b>${money(c.montoPago, c.moneda)}</b>`, 'monto'],
  ['estado', 'Estatus', c => c.estado, c => estadoChip(c).replace(/\s*\$[\d,]+\.\d{2}/, '')]
];

function tablaFiltrable(id, cols, rows, filtros, accion) {
  const fila = c => `<tr data-id="${c.id}" class="click" data-a="ver" tabindex="0" data-s="${esc(normCob(cols.map(k => k[2](c)).join(' ')))}">${cols.map(k => `<td class="${k[4] === 'monto' ? 'n' : ''}" data-v="${esc(k[4] === 'monto' ? String(k[2](c)) : normCob(k[2](c)))}">${k[3](c)}</td>`).join('')}${accion ? `<td class="acts">${accion(c)}</td>` : ''}</tr>`;
  return `<div class="tw scroll"><table class="cobtbl" id="${id}"><thead><tr>${cols.map(k => `<th class="${k[4] === 'monto' ? 'n' : ''}">${k[1]}</th>`).join('')}${accion ? '<th></th>' : ''}</tr>
    <tr class="fil">${cols.map((k, j) => `<th><input data-cf="${id}|${k[0]}|${j}" value="${esc(filtros[k[0]] || '')}" placeholder="${k[4] === 'monto' ? '>1000' : 'Buscar'}" aria-label="Buscar por ${esc(k[1])}" class="${k[4] === 'monto' ? 'r' : ''}"></th>`).join('')}${accion ? '<th></th>' : ''}</tr></thead>
    <tbody>${rows.map(fila).join('') || `<tr><td colspan="${cols.length + 1}" class="muted">Sin registros.</td></tr>`}</tbody></table></div>
    <p class="muted small" id="${id}_n"></p>`;
}
function aplicarFiltros() {
  const q = normCob(S.cobF.q).split(/\s+/).filter(Boolean);
  [['cobppd', COLS_PPD, S.cobF.f], ['cobrep', COLS_REP, S.cobF.p]].forEach(([id, cols, F]) => {
    const t = document.getElementById(id); if (!t) return; let vis = 0, tot = 0;
    t.querySelectorAll('tbody tr[data-id]').forEach(tr => {
      tot++;
      let ok = q.every(w => tr.dataset.s.includes(w));
      if (ok) cols.forEach((k, j) => { const f = (F[k[0]] || '').trim(); if (!f || !ok) return; const v = tr.children[j].dataset.v; ok = k[4] === 'monto' ? coincideMonto(v, f) : normCob(f).split(/\s+/).every(w => v.includes(w)); });
      tr.hidden = !ok; if (ok) vis++;
    });
    const n = document.getElementById(id + '_n'); if (n) n.textContent = tot ? `${vis} de ${tot} registros` : '';
  });
}

const _pagosCob = VIEWS.pagos;
VIEWS.pagos = () => {
  const h = _pagosCob(), em = EM(); if (!em) return h;
  const F = S.cobF, todas = S.cfdis.filter(c => c.emisorId === em.id && c.tipo === 'I' && c.metodo === 'PPD');
  const ppd = todas.filter(c => F.estado === 'todas' ? true : F.estado === 'pagadas' ? c.estado !== 'Cancelado' && c.saldo <= 0.009 : c.estado !== 'Cancelado' && c.saldo > 0.009).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const reps = S.cfdis.filter(c => c.emisorId === em.id && c.tipo === 'P').sort((a, b) => b.fecha.localeCompare(a.fecha));
  const buscador = `<section class="block busqcob"><div class="bh"><h2>Buscar facturas y pagos</h2>
    <div class="row wrap"><div class="seg">${[['pend', 'Por cobrar'], ['pagadas', 'Pagadas'], ['todas', 'Todas']].map(([k, t]) => `<button class="${F.estado === k ? 'on' : ''}" data-a="cobEstado" data-v="${k}">${t}</button>`).join('')}</div>
    <button class="link small" data-a="cobLimpiar">Limpiar filtros</button></div></div>
    <div class="fld"><label for="cobq">Buscar en todas las columnas</label><input id="cobq" value="${esc(F.q)}" placeholder="UUID, serie, folio, fecha (dd/mm/aaaa), RFC, cliente, concepto, clave SAT o monto"></div>
    <h3 class="sub">Facturas a crédito (PPD)</h3>
    ${tablaFiltrable('cobppd', COLS_PPD, ppd, F.f, c => c.saldo > 0.009 && c.estado !== 'Cancelado' ? `<button class="btn sm" data-a="cobCobrar" data-id="${c.id}">Cobrar</button>` : '')}
    <h3 class="sub">Complementos de pago emitidos</h3>
    ${tablaFiltrable('cobrep', COLS_REP, reps, F.p)}
    <p class="muted small">En los montos puedes escribir <span class="mono">1500</span>, <span class="mono">&gt;1000</span>, <span class="mono">&lt;500</span> o <span class="mono">1000-2000</span>. En fecha, <span class="mono">10/2026</span> muestra todo octubre.</p></section>`;
  return h.replace('<div class="editor">', () => buscador + '<h2 class="sub" style="margin-top:1.5rem">Registrar el pago</h2><div class="editor">');
};
AFTER.pagos = (f => () => { if (f) f(); aplicarFiltros(); })(AFTER.pagos);

document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'cobq') { S.cobF.q = el.value; aplicarFiltros(); }
  else if (el.dataset.cf) { const [id, k] = el.dataset.cf.split('|'); (id === 'cobppd' ? S.cobF.f : S.cobF.p)[k] = el.value; aplicarFiltros(); }
});
Object.assign(A, {
  cobEstado: el => { S.cobF.estado = el.dataset.v; render(); },
  cobLimpiar: () => { S.cobF = {estado: S.cobF.estado, q: '', f: {}, p: {}}; render(); },
  cobCobrar: el => {
    const c = S.cfdis.find(x => x.id === el.dataset.id); if (!c) return;
    S.pago = newPago(c.receptor.rfc); S.pago.sel[c.id] = String(r2(c.saldo)); S.pago.monto = String(r2(c.saldo)); render();
    const n = $('#p_fecha'); if (n) { n.scrollIntoView({block: 'center', behavior: 'smooth'}); n.focus({preventScroll: true}); }
    toast(`Factura ${c.serie}${c.folio} seleccionada. Revisa fecha, forma y monto del pago.`);
  }
});
