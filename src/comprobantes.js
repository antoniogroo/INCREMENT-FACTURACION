/* ============ COMPROBANTES POR PERIODO, POR APARTADO Y BORRADO DE IMPORTADOS ============
   · La consulta se hace por periodo: un mes (por omisión, el actual), un año, un rango de fechas o todo. La búsqueda,
     el estatus, la sincronización con el SAT y las exportaciones trabajan solo sobre el periodo elegido.
   · Cada apartado (Ingresos, Egresos, Pagos, Traslados, Retenciones, Carta Porte) muestra solo las columnas que le
     sirven: un pago no tiene IVA ni método de pago y un traslado no tiene cobranza. Las pestañas con cero
     comprobantes en el periodo no se muestran.
   · «Eliminar importados» borra de Folia los XML que se importaron de otro sistema (nunca lo emitido aquí). Pide
     marcar cuáles, ofrece el respaldo de los XML, explica qué cambia (saldos y complementos relacionados) y exige
     aceptar el aviso y escribir ELIMINAR. */

const PER_MODOS = [['mes', 'Mes'], ['anio', 'Año'], ['rango', 'Rango de fechas'], ['todo', 'Todos los periodos']];
const APARTADOS = [['', 'Todos'], ['I', 'Ingresos'], ['E', 'Egresos'], ['P', 'Pagos'], ['T', 'Traslados'], ['R', 'Retenciones'], ['CP', 'Carta Porte']];
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

function perDe() {
  const h = hoyISO();
  S.f.per = S.f.per || {modo: 'mes', mes: h.slice(0, 7), anio: h.slice(0, 4), desde: h.slice(0, 8) + '01', hasta: h};
  return S.f.per;
}
/* [desde, hasta] en aaaa-mm-dd (inclusivo) o null para todos los periodos */
function perRango(p = perDe()) {
  if (p.modo === 'mes') return [p.mes + '-01', p.mes + '-31'];
  if (p.modo === 'anio') return [p.anio + '-01-01', p.anio + '-12-31'];
  if (p.modo === 'rango') { let a = p.desde || '0000-01-01', b = p.hasta || '9999-12-31'; if (a > b) [a, b] = [b, a]; return [a, b]; }
  return null;
}
function perLabel(p = perDe()) {
  if (p.modo === 'mes') { const [y, m] = p.mes.split('-'); return `${capital(MESES[+m - 1] || '')} ${y}`; }
  if (p.modo === 'anio') return `el año ${p.anio}`;
  if (p.modo === 'rango') { const r = perRango(p); return `del ${fechaCorta(r[0])} al ${fechaCorta(r[1])}`.replace('del 01/01/0000 al', 'hasta el').replace(/ al 31\/12\/9999$/, ' en adelante'); }
  return 'todos los periodos';
}
const enPeriodo = (c, r = perRango()) => !r || ((d => d >= r[0] && d <= r[1])(String(c.fecha || '').slice(0, 10)));
const deApartado = (c, t) => !t || (t === 'CP' ? c.cp : c.tipo === t);

function compFiltroEstado(c, e) {
  if (!e) return true;
  const n = satNivel(c.sat);
  return e === 'PPD' ? c.metodo === 'PPD' && c.saldo > 0.009 && c.estado !== 'Cancelado' : e === 'proc' ? (c.cancel || {}).est === 'En proceso'
    : e === 'efos' ? c.sat && c.sat.ValidacionEFOS === '100' : e === 'sinver' ? n === 'none' : e === 'nf' ? n === 'nf' : c.estado === e;
}
const compBusca = (c, q) => !q || [c.serie + c.folio, c.serie + '-' + c.folio, c.uuid, c.receptor.rfc, c.receptor.nombre, f2(c.total)].join(' ').toLowerCase().includes(q);
const compDelEmisor = () => { const em = EM(); return em ? S.cfdis.filter(c => c.emisorId === em.id) : []; };
/* Periodo + estatus + búsqueda (sin el apartado): base de las pestañas */
function compDelPeriodo() {
  const f = S.f, q = (f.q || '').trim().toLowerCase(), r = perRango();
  return compDelEmisor().filter(c => enPeriodo(c, r) && compFiltroEstado(c, f.estado) && compBusca(c, q));
}
/* Lo que se ve en pantalla. La usan también «Verificar en el SAT» y las exportaciones. */
comprobantesFiltrados = function () {
  return compDelPeriodo().filter(c => deApartado(c, S.f.tipo)).sort((a, b) => b.fecha.localeCompare(a.fecha));
};

/* ---- Celdas ---- */
const fcTag = c => `${c.demo ? ' <span class="tag" title="Dato de ejemplo">EJ</span>' : ''}${c.externo ? ' <span class="tag" title="Importado de XML de otro sistema">XML</span>' : ''}`;
const fcFolio = (c, conTipo) => `<td class="mono nw" title="UUID ${esc(c.uuid)}">${esc(c.serie)}-${esc(c.folio)}${conTipo ? `<span class="muted"> · ${esc(c.tipo)}${c.cp ? '+CP' : ''}</span>` : ''}${fcTag(c)}</td>`;
const fcFecha = c => `<td class="mono nw">${fechaCorta(c.fecha)}</td>`;
const fcCliente = c => `<td class="rs" title="${esc(c.receptor.nombre)} · ${esc(c.receptor.rfc)}">${esc(c.receptor.nombre)}<br><span class="mono small muted">${esc(c.receptor.rfc)}</span></td>`;
const fcMonto = c => c.tipo === 'P' ? money(c.montoPago, c.moneda) : c.tipo === 'R' ? money(c.totalRet) : money(c.total, c.moneda);
const fcCobranza = c => `<td class="nw"${c.saldo > 0.009 ? ` title="Saldo ${money(c.saldo, c.moneda)}"` : ''}>${estadoChip(c).replace(/\s*\$[\d,]+\.\d{2}/, '')}</td>`;
const folioDeUuid = u => { const x = S.cfdis.find(c => upU(c.uuid) === upU(u)); return x ? `${x.serie}-${x.folio}` : '…' + String(u).slice(-8); };
const listaCorta = (xs, n = 3) => xs.length <= n ? xs.join(', ') : xs.slice(0, n).join(', ') + ` y ${xs.length - n} más`;

/* Columnas por apartado: [encabezado, clase, celda] */
function compColumnas(t, rows) {
  const folio = [['Folio', '', c => fcFolio(c, false)]], comunes = [['Fecha', '', fcFecha], ['Cliente', '', fcCliente]];
  const sat = ['Estatus SAT', '', c => `<td>${satBadge(c)}</td>`];
  const conRet = rows.some(c => retDe(c) > 0.009);
  if (t === 'I') return folio.concat(comunes, [
    ['Método', '', c => `<td class="mono nw" title="${esc(lbl(CAT.metodoPago, c.metodo))} · forma ${esc(lbl(CAT.formaPago, c.forma))}">${esc(c.metodo || '')}${c.cp ? ' <span class="tag" title="Con Carta Porte">CP</span>' : ''}</td>`],
    ['Subtotal', 'n', c => `<td class="n">${money(c.subtotal, c.moneda)}</td>`],
    ['IVA', 'n', c => `<td class="n">${money(ivaDe(c), c.moneda)}</td>`]],
    conRet ? [['Ret.', 'n', c => `<td class="n">${retDe(c) ? '−' + money(retDe(c), c.moneda) : '—'}</td>`]] : [],
    [['Total', 'n', c => `<td class="n"><b>${money(c.total, c.moneda)}</b></td>`], ['Cobranza', '', fcCobranza], sat]);
  if (t === 'E') return folio.concat(comunes, [
    ['Relacionado con', '', c => { const us = String((c.relacion || {}).uuids || '').split(/[\s,|]+/).filter(Boolean); return `<td class="mono small">${us.length ? esc(listaCorta(us.map(folioDeUuid))) : '—'}</td>`; }],
    ['Subtotal', 'n', c => `<td class="n">${money(c.subtotal, c.moneda)}</td>`],
    ['IVA', 'n', c => `<td class="n">${money(ivaDe(c), c.moneda)}</td>`],
    ['Total', 'n', c => `<td class="n"><b>${money(c.total, c.moneda)}</b></td>`], sat]);
  if (t === 'P') return folio.concat(comunes, [
    ['Facturas pagadas', '', c => { const fs = (c.pagosDe || []).map(p => p.folio || folioDeUuid(p.uuid || '')); return `<td class="mono small">${fs.length ? esc(listaCorta(fs)) : '—'}</td>`; }],
    ['Monto pagado', 'n', c => `<td class="n"><b>${money(c.montoPago, c.moneda)}</b></td>`], sat]);
  if (t === 'T') return folio.concat(comunes, [['Carta Porte', '', c => `<td>${c.cp ? 'Sí' : '—'}</td>`], sat]);
  if (t === 'R') return folio.concat(comunes, [['Total retenido', 'n', c => `<td class="n"><b>${money(c.totalRet)}</b></td>`], sat]);
  // Todos y Carta Porte: lo mínimo para ubicar el comprobante
  return [['Folio', '', c => fcFolio(c, false)], ['Tipo', '', c => `<td class="nw">${esc(tipoNombre(c))}</td>`]].concat(comunes, [['Total', 'n', c => `<td class="n"><b>${fcMonto(c)}</b></td>`], sat]);
}
/* Pie de la tabla: un solo total que tenga sentido para el apartado (MXN, solo vigentes) */
function compPie(t, rows, ncol) {
  const vig = rows.filter(c => c.estado !== 'Cancelado'), mxn = (c, v) => num(v) * (c.moneda === 'MXN' ? 1 : num(c.tc) || 1);
  const suma = (xs, f) => xs.reduce((a, c) => a + f(c), 0);
  let txt = '', val = null;
  if (t === '' || t === 'CP') {
    const fis = vig.filter(c => ['I', 'E'].includes(c.tipo)); if (!fis.length) return '';
    txt = t === 'CP' ? 'Total vigente (MXN)' : 'Ingresos menos egresos vigentes (MXN)'; val = suma(fis, c => (c.tipo === 'E' ? -1 : 1) * mxn(c, c.total));
  } else if (t === 'I' || t === 'E') { txt = 'Total vigente (MXN)'; val = suma(vig, c => mxn(c, c.total)); }
  else if (t === 'P') { const ps = vig.filter(c => (c.moneda || 'MXN') === 'MXN'); if (!ps.length) return ''; txt = 'Total cobrado en pesos'; val = suma(ps, c => num(c.montoPago)); }
  else if (t === 'R') { txt = 'Total retenido vigente'; val = suma(vig, c => num(c.totalRet)); }
  else return '';
  const iTot = compColumnas(t, rows).findIndex(x => /^(Total|Monto pagado|Total retenido)$/.test(x[0]));
  return `<tfoot><tr><td colspan="${iTot}">${txt}</td><td class="n"><b>${money(val)}</b></td>${ncol - iTot - 1 > 0 ? `<td colspan="${ncol - iTot - 1}"></td>` : ''}</tr></tfoot>`;
}

function perControlHTML() {
  const p = perDe(), anios = [...new Set(compDelEmisor().map(c => String(c.fecha).slice(0, 4)).concat([hoyISO().slice(0, 4), p.anio]))].sort().reverse();
  const flechas = (cuerpo, et) => `<div class="perpaso"><button class="btn ghost sm" data-a="perMover" data-d="-1" aria-label="${et} anterior" title="${et} anterior">‹</button>${cuerpo}<button class="btn ghost sm" data-a="perMover" data-d="1" aria-label="${et} siguiente" title="${et} siguiente">›</button></div>`;
  let det = '';
  if (p.modo === 'mes') det = `<div class="fld"><label for="per_mes">Mes</label>${flechas(`<input id="per_mes" type="month" value="${esc(p.mes)}" data-a2="perCampo" data-k="mes">`, 'Mes')}</div>`;
  else if (p.modo === 'anio') det = `<div class="fld"><label for="per_anio">Año</label>${flechas(`<select id="per_anio" data-a2="perCampo" data-k="anio">${anios.map(a => `<option${a === p.anio ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select>`, 'Año')}</div>`;
  else if (p.modo === 'rango') det = `<div class="fld"><label for="per_desde">Desde</label><input id="per_desde" type="date" value="${esc(p.desde)}" data-a2="perCampo" data-k="desde"></div><div class="fld"><label for="per_hasta">Hasta</label><input id="per_hasta" type="date" value="${esc(p.hasta)}" data-a2="perCampo" data-k="hasta"></div>`;
  return `<div class="fld"><label for="per_modo">Periodo</label><select id="per_modo" data-a2="perCampo" data-k="modo">${PER_MODOS.map(([k, l]) => `<option value="${k}"${k === p.modo ? ' selected' : ''}>${l}</option>`).join('')}</select></div>${det}`;
}

VIEWS.comprobantes = () => {
  const f = S.f, p = perDe(), base = compDelPeriodo();
  // Pestañas: Todos siempre; las demás solo si tienen comprobantes en el periodo (o si es la elegida)
  const cuenta = t => base.filter(c => deApartado(c, t)).length;
  const tabs = APARTADOS.filter(([k]) => !k || k === f.tipo || cuenta(k));
  if (f.estado === 'PPD' && !['', 'I'].includes(f.tipo)) f.estado = '';
  const rows = base.filter(c => deApartado(c, f.tipo)).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const cols = compColumnas(f.tipo, rows), imp = rows.filter(c => c.externo);
  const estados = [['Vigente', 'Vigentes'], ['Cancelado', 'Cancelados'], ['proc', 'En proceso de cancelación'], ['sinver', 'Sin verificar en el SAT'], ['nf', 'No encontrados en el SAT'], ['efos', 'Alerta EFOS 69-B']].concat(['', 'I'].includes(f.tipo) ? [['PPD', 'Por cobrar (PPD)']] : []);
  let vacio = '';
  if (!rows.length) {
    const q = (f.q || '').trim().toLowerCase(), fuera = compDelEmisor().filter(c => deApartado(c, f.tipo) && compFiltroEstado(c, f.estado) && compBusca(c, q));
    const ult = fuera.slice().sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
    vacio = `<div class="empty"><p>No hay comprobantes${f.tipo ? ' de ' + esc(APARTADOS.find(a => a[0] === f.tipo)[1].toLowerCase()) : ''} ${p.modo === 'todo' ? '' : p.modo === 'rango' ? ' ' + esc(perLabel()) : ' en ' + esc(perLabel())}${f.q || f.estado ? ' con estos filtros' : ''}.</p>
      ${p.modo !== 'todo' && fuera.length ? `<div class="row wrap" style="justify-content:center">${p.modo === 'mes' && ult ? `<button class="btn ghost sm" data-a="perIr" data-mes="${esc(ult.fecha.slice(0, 7))}">Ir a ${esc(perLabel({modo: 'mes', mes: ult.fecha.slice(0, 7)}))}</button>` : ''}<button class="btn ghost sm" data-a="perIr" data-modo="todo">Ver todos los periodos (${fuera.length})</button></div>` : ''}</div>`;
  }
  return `<header class="ph"><div><h1>Comprobantes</h1><p class="hsub">${esc(capital(perLabel()))} · ${rows.length} ${rows.length === 1 ? 'comprobante' : 'comprobantes'}</p></div>
  <div class="row wrap"><button class="btn" data-a="satSync" ${rows.length ? '' : 'disabled'}>Verificar en el SAT (${rows.length})</button>
  <details class="accmenu abajo"><summary class="btn ghost">Exportar ${IC.more || ''}</summary><div class="accpop" role="menu"><button class="accitem" role="menuitem" data-a="exportXlsxComp" ${rows.length ? '' : 'disabled'}>Excel (con conceptos y pagos)</button><button class="accitem" role="menuitem" data-a="exportCSV" ${rows.length ? '' : 'disabled'}>CSV (una fila por comprobante)</button></div></details>
  ${imp.length ? `<button class="btn ghost peligro" data-a="impBorrar" title="Quita de Folia los XML importados de otro sistema que se ven en esta lista">Eliminar importados (${imp.length})</button>` : ''}</div></header>
  <div id="satprog">${S.satProg ? progHTML(S.satProg) : ''}</div>
  <div class="filters perbar">${perControlHTML()}
  <div class="fld grow"><label for="fq">Buscar en el periodo</label><input id="fq" data-f="q" value="${esc(f.q)}" placeholder="Folio, UUID, RFC, cliente o monto"></div>
  <div class="fld"><label for="fe">Estatus</label><select id="fe" data-f="estado">${opts(estados, f.estado, false, 'Todos')}</select></div></div>
  <div class="seg tabs comptabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === f.tipo}" class="${k === f.tipo ? 'on' : ''}" data-a="compTab" data-t="${k}">${l} <span class="muted">${cuenta(k)}</span></button>`).join('')}</div>
  ${rows.length ? `<div class="tw scroll"><table class="comptbl"><thead><tr>${cols.map(([h, cl]) => `<th${cl ? ` class="${cl}"` : ''}>${h}</th>`).join('')}</tr></thead><tbody>
  ${rows.map(c => `<tr class="click" data-a="ver" data-id="${c.id}" tabindex="0">${cols.map(x => x[2](c)).join('')}</tr>`).join('')}
  </tbody>${compPie(f.tipo, rows, cols.length)}</table></div>
  <p class="muted small" style="margin-top:.5rem">Abre un comprobante para ver su PDF y XML, verificarlo, sustituirlo o cancelarlo.</p>` : vacio}`;
};

Object.assign(A, {
  compTab: el => { S.f.tipo = el.dataset.t || ''; render(); },
  perMover: el => {
    const p = perDe(), d = +el.dataset.d;
    if (p.modo === 'mes') { const [y, m] = p.mes.split('-').map(Number), n = new Date(y, m - 1 + d, 1); p.mes = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; }
    else if (p.modo === 'anio') p.anio = String(+p.anio + d);
    render();
  },
  perIr: el => { const p = perDe(); if (el.dataset.mes) { p.modo = 'mes'; p.mes = el.dataset.mes; } else p.modo = el.dataset.modo || 'todo'; render(); },
  // Exporta lo que se ve: periodo, apartado y filtros
  exportCSV: () => {
    const em = EM(), rows = comprobantesFiltrados().slice().sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (!rows.length) return toast('No hay comprobantes en este periodo.', 'warn');
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['Tipo,Serie,Folio,UUID,Fecha,RFC receptor,Receptor,Moneda,Subtotal,Total,Metodo,Forma,Saldo,Estado,Origen'].concat(rows.map(c => [tipoNombre(c), c.serie, c.folio, c.uuid, c.fecha, c.receptor.rfc, c.receptor.nombre, c.moneda, f2(c.subtotal || 0), f2(c.tipo === 'P' ? c.montoPago : c.tipo === 'R' ? c.totalRet : c.total), c.metodo || '', c.forma || '', f2(c.saldo || 0), c.estado, c.externo ? 'Importado de XML' : 'Emitido en Folia'].map(q).join(','))).join('\n');
    ofrecerArchivo(`comprobantes_${em.rfc}_${perArchivo()}.csv`, '﻿' + csv);
  },
  exportXlsxComp: async () => {
    const em = EM(), rows = comprobantesFiltrados();
    if (!rows.length) return toast('No hay comprobantes en este periodo.', 'warn');
    await ofrecerArchivo(`comprobantes_${em.rfc}_${perArchivo()}.xlsx`, makeXlsx(libroComprobantes(rows.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)))));
  }
});
const perArchivo = () => { const p = perDe(), r = perRango(p); return p.modo === 'mes' ? p.mes : p.modo === 'anio' ? p.anio : p.modo === 'rango' ? `${r[0]}_a_${r[1]}`.replace(/0000-01-01|9999-12-31/g, 'x') : 'todos'; };
Object.assign(A2, {
  perCampo: el => {
    const p = perDe(), k = el.dataset.k, v = el.value;
    if (k === 'modo') { p.modo = v; if (v === 'anio' && p.mes) p.anio = p.mes.slice(0, 4); }
    else if (k === 'mes') { if (!/^\d{4}-\d{2}$/.test(v)) return; p.mes = v; p.anio = v.slice(0, 4); }
    else p[k] = v;
    render();
  }
});

/* ---- Eliminar comprobantes importados ---- */
let IMPB = null;
const impSel = () => { const em = EM(); return IMPB ? S.cfdis.filter(c => IMPB.sel.has(c.id) && c.externo && em && c.emisorId === em.id) : []; };
/* Qué más cambia al quitar los seleccionados */
function impEfectos(sel) {
  const uu = new Set(sel.map(c => upU(c.uuid))), ids = new Set(sel.map(c => c.id)), otros = compDelEmisor().filter(c => !ids.has(c.id));
  const huerfanos = otros.filter(c => c.tipo === 'P' && c.estado !== 'Cancelado' && ((c.pagosDe || []).some(p => ids.has(p.id) || uu.has(upU(p.uuid))) || doctosDePago(c).some(d => uu.has(d.factura))));
  const notasSolas = otros.filter(c => c.tipo === 'E' && c.estado !== 'Cancelado' && facturasDeNota(c).some(u => uu.has(u)));
  const saldos = otros.filter(c => c.tipo === 'I' && ((c.pagos || []).some(p => uu.has(upU(p.uuid))) || (c.notas || []).some(n => uu.has(upU(n.uuid)))));
  return {uu, ids, huerfanos, notasSolas, saldos};
}
function impHTML() {
  const todos = S.cfdis.filter(c => IMPB.ids.includes(c.id)), sel = impSel(), ef = impEfectos(sel), n = sel.length, listo = n && IMPB.ok && IMPB.txt.trim().toUpperCase() === 'ELIMINAR';
  const fol = xs => esc(listaCorta(xs.map(c => `${c.serie}-${c.folio}`), 5));
  const avisos = [];
  if (ef.huerfanos.length) avisos.push(`${ef.huerfanos.length === 1 ? 'El complemento de pago' : 'Los complementos de pago'} ${fol(ef.huerfanos)} ${ef.huerfanos.length === 1 ? 'se queda' : 'se quedan'} en Folia sin su factura. Si también son importados y ya no los quieres, márcalos.`);
  if (ef.notasSolas.length) avisos.push(`${ef.notasSolas.length === 1 ? 'La nota de crédito' : 'Las notas de crédito'} ${fol(ef.notasSolas)} ${ef.notasSolas.length === 1 ? 'se queda' : 'se quedan'} sin la factura a la que se aplica.`);
  if (ef.saldos.length) avisos.push(`Se recalcula el saldo por cobrar de ${ef.saldos.length === 1 ? 'la factura' : 'las facturas'} ${fol(ef.saldos)}, porque se quita un pago o nota que lo reducía.`);
  return `<header class="mh"><div><h3>Eliminar comprobantes importados</h3><p class="hsub">${esc(capital(perLabel()))} · solo XML importados de otro sistema</p></div><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
  <div class="alert bad"><span><b>No se puede deshacer.</b> Se borran de Folia los comprobantes que marques. Los originales siguen en el SAT y en el sistema donde se emitieron; para tenerlos otra vez aquí tendrías que volver a importar sus XML. Lo que emitiste en Folia no aparece en esta lista y no se toca.</span></div>
  <div class="tw impbtbl"><table><thead><tr><th><input type="checkbox" data-a2="impTodos" aria-label="Marcar todos"${n === todos.length ? ' checked' : ''}></th><th>Folio</th><th>Tipo</th><th>Fecha</th><th>Cliente</th><th class="n">Total</th></tr></thead><tbody>
  ${todos.map(c => `<tr><td><input type="checkbox" data-a2="impSel" data-id="${c.id}" aria-label="Eliminar ${esc(c.serie)}-${esc(c.folio)}"${IMPB.sel.has(c.id) ? ' checked' : ''}></td><td class="mono nw">${esc(c.serie)}-${esc(c.folio)}</td><td>${esc(tipoNombre(c))}</td><td class="mono nw">${fechaCorta(c.fecha)}</td><td class="rs">${esc(c.receptor.nombre)}</td><td class="n">${fcMonto(c)}</td></tr>`).join('')}
  </tbody></table></div>
  ${avisos.length ? `<div class="alert warn"><span><b>También cambia:</b><br>${avisos.join('<br>')}</span></div>` : ''}
  <div class="row wrap"><button class="btn ghost sm" data-a="impRespaldo" ${n ? '' : 'disabled'}>Descargar respaldo de los ${n} XML (ZIP)</button><span class="muted small">Recomendado antes de eliminar.</span></div>
  <label class="check"><input type="checkbox" data-a2="impOk"${IMPB.ok ? ' checked' : ''}> Entiendo que se eliminarán ${n} ${n === 1 ? 'comprobante importado' : 'comprobantes importados'} y que no se puede deshacer.</label>
  <div class="fld"><label for="imp_txt">Para confirmar, escribe ELIMINAR</label><input id="imp_txt" autocomplete="off" spellcheck="false" value="${esc(IMPB.txt)}" placeholder="ELIMINAR"></div>
  <footer class="mf"><button class="btn ghost" data-a="close">Conservar</button><button class="btn danger" id="imp_go" data-a="impBorrarOk" ${listo ? '' : 'disabled'}>Eliminar ${n} ${n === 1 ? 'comprobante' : 'comprobantes'}</button></footer>`;
}
function impAbrir(ids) {
  if (!ids.length) return toast('No hay comprobantes importados en esta lista.', 'warn');
  IMPB = {ids, sel: new Set(ids), ok: false, txt: ''}; openModal(impHTML(), true);
}
function impPintar() { const m = $('#modal .sheet'); if (!m || !IMPB) return; const y = m.scrollTop; m.innerHTML = impHTML(); m.scrollTop = y; }
const impListo = () => { const b = $('#imp_go'); if (b && IMPB) b.disabled = !(impSel().length && IMPB.ok && IMPB.txt.trim().toUpperCase() === 'ELIMINAR'); };
document.addEventListener('input', e => { if (e.target.id === 'imp_txt' && IMPB) { IMPB.txt = e.target.value; impListo(); } });
Object.assign(A2, {
  impSel: el => { if (!IMPB) return; if (el.checked) IMPB.sel.add(el.dataset.id); else IMPB.sel.delete(el.dataset.id); impPintar(); },
  impTodos: el => { if (!IMPB) return; IMPB.sel = new Set(el.checked ? IMPB.ids : []); impPintar(); },
  impOk: el => { if (!IMPB) return; IMPB.ok = el.checked; impListo(); }
});
Object.assign(A, {
  impBorrar: () => impAbrir(comprobantesFiltrados().filter(c => c.externo).map(c => c.id)),
  impBorrarUno: el => { closeModal(); impAbrir(S.cfdis.filter(c => c.id === el.dataset.id && c.externo).map(c => c.id)); },
  impRespaldo: async el => {
    const sel = impSel().filter(c => c.xml); if (!sel.length) return toast('Los comprobantes marcados no tienen XML guardado.', 'warn');
    el.disabled = true;
    try { await ofrecerArchivo(`respaldo_importados_${EM().rfc}_${perArchivo()}.zip`, makeZip(sel.map(c => ({name: `${pdfName(c)}_${String(c.uuid).slice(0, 8)}.xml`, data: c.xml})))); }
    finally { el.disabled = false; }
  },
  impBorrarOk: async el => {
    const sel = impSel();
    if (!sel.length || !IMPB.ok || IMPB.txt.trim().toUpperCase() !== 'ELIMINAR') return impListo();
    el.disabled = true; el.textContent = 'Eliminando…';
    const ef = impEfectos(sel);
    // Primero se quitan de las facturas los pagos y notas que venían de estos XML, para que el saldo se recalcule
    try {
      for (const c of compDelEmisor().filter(c => !ef.ids.has(c.id))) {
        let cambio = false;
        const ps = (c.pagos || []).filter(p => !ef.uu.has(upU(p.uuid))), ns = (c.notas || []).filter(x => !ef.uu.has(upU(x.uuid)));
        const pd = (c.pagosDe || []).filter(p => !ef.ids.has(p.id) && !ef.uu.has(upU(p.uuid)));
        if (ps.length !== (c.pagos || []).length || ns.length !== (c.notas || []).length) {
          c.pagos = ps; c.notas = ns; cambio = true;
          if (c.tipo === 'I' && c.metodo === 'PPD' && c.estado !== 'Cancelado') c.saldo = r2(Math.max(0, num(c.total) - ps.reduce((a, p) => a + num(p.monto), 0) - ns.reduce((a, x) => a + num(x.monto), 0)));
        }
        if (pd.length !== (c.pagosDe || []).length) { c.pagosDe = pd; cambio = true; }
        if (cambio) await saveRec('cfdi', c);
      }
    } catch (e) { toast('No se pudieron ajustar los saldos: ' + (e.message || e) + '. No se borró nada.', 'bad'); el.disabled = false; el.textContent = 'Reintentar'; return; }
    let n = 0;
    try { for (const c of sel) { await delRec('cfdi', c.id); n++; } }
    catch (e) { toast(`Se eliminaron ${n} de ${sel.length}. Vuelve a intentarlo para terminar.`, 'warn'); IMPB.ids = IMPB.ids.filter(id => S.cfdis.some(c => c.id === id)); IMPB.sel = new Set([...IMPB.sel].filter(id => IMPB.ids.includes(id))); impPintar(); render(); return; }
    bitaLog({fuente: 'xml', sev: 'warn', origen: 'Comprobantes', ref: perLabel(), code: 'IMPORTADOS_ELIMINADOS',
      diag: `Se eliminaron de Folia ${n} ${n === 1 ? 'comprobante importado' : 'comprobantes importados'} de XML: ${listaCorta(sel.map(c => `${c.serie}-${c.folio}`), 10)}.${ef.saldos.length ? ` Se recalculó el saldo de ${ef.saldos.length} ${ef.saldos.length === 1 ? 'factura' : 'facturas'}.` : ''}`});
    IMPB = null; closeModal(); if (typeof sincronizarCobranza === 'function') sincronizarCobranza(true); render();
    toast(`Se eliminaron ${n} ${n === 1 ? 'comprobante importado' : 'comprobantes importados'}.`, 'ok');
  }
});
/* En el detalle de un comprobante importado: «Eliminar de Folia» junto a las acciones ocasionales */
const _verCFDIImp = verCFDI;
verCFDI = function (id, tab) {
  const r = _verCFDIImp(id, tab), c = S.cfdis.find(x => x.id === id);
  if (c && c.externo) {
    const pop = $('#modal .accpop'), f = $('#modal .mf');
    const b = `<button class="${pop ? 'accitem peligro' : 'btn ghost peligro'}" ${pop ? 'role="menuitem" ' : ''}data-a="impBorrarUno" data-id="${c.id}">Eliminar de Folia (importado)</button>`;
    if (pop) pop.insertAdjacentHTML('beforeend', b); else if (f) f.insertAdjacentHTML('beforeend', b);
  }
  return r;
};
