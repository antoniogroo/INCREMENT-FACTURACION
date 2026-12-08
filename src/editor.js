/* ============ ORDEN DEL EDITOR DE FACTURA Y CARTA PORTE ============
   Se captura como se piensa una venta: a quién (cliente), qué (conceptos e impuestos), cómo se paga y, al final,
   los datos técnicos (serie, folio, lugar de expedición, exportación, emisión especial), plegados porque casi
   siempre se quedan con su valor predeterminado. Se reordena el HTML ya armado por los demás módulos. */
const DET_ATTRS = /\b(Serie|Folio|LugarExpedicion|Exportacion|InformacionGlobal|Periodicidad|Meses|Año)\b/;
const PAGO_IDS = ['b_metodoPago', 'b_formaPago', 'b_moneda', 'b_tipoCambio', 'b_condiciones'];
function editorOrdenado(h) {
  const t = document.createElement('template'); t.innerHTML = h;
  const col = t.content.querySelector('.editor .ecol'); if (!col) return h;
  const cards = [...col.querySelectorAll(':scope > section.card')];
  const datos = cards.find(c => c.querySelector('#b_serie')), receptor = cards.find(c => c.querySelector('#b_receptor_rfc'));
  if (!datos || !receptor) return h;
  const rel = cards.find(c => c.querySelector('#b_relacion_tipo'));
  const otros = cards.filter(c => c !== datos && c !== receptor && c !== rel);
  // Pago: los campos de cobro salen de «Datos del comprobante»
  const campos = [...datos.querySelectorAll('.fld')].filter(f => PAGO_IDS.some(id => f.querySelector('#' + id)));
  let pago = null;
  if (campos.length) {
    pago = document.createElement('section'); pago.className = 'card';
    pago.innerHTML = '<h2><span class="n"></span>Pago</h2><div class="grid3"></div>';
    campos.forEach(f => pago.lastElementChild.append(f));
  }
  // Detalles: lo que queda, plegado con un resumen de sus valores
  const val = id => { const n = datos.querySelector('#' + id); if (!n) return ''; if (n.tagName === 'SELECT') { const o = n.querySelector('option[selected]') || n.querySelector('option'); return o ? o.value : ''; } return n.getAttribute('value') || ''; };
  const res = [['Serie', val('b_serie')], ['folio', val('b_folio')], ['CP', val('b_lugarExp')], ['exportación', val('b_exportacion')]].filter(x => x[1]).map(x => `${x[0]} ${esc(x[1])}`).join(' · ');
  const det = document.createElement('details'); det.className = 'card detcomp'; det.id = 'detcomp';
  if (S._detOpen) det.setAttribute('open', '');
  datos.querySelector('h2').remove();
  det.innerHTML = `<summary><h2><span class="n"></span>Detalles del comprobante</h2><span class="detres">${res}${res ? ' · ' : ''}<span class="muted">Emisión especial y factura global</span></span></summary>`;
  [...datos.childNodes].forEach(n => det.append(n));
  datos.remove();
  const r2 = receptor.querySelector('h2'); if (r2 && r2.lastChild && r2.lastChild.nodeType === 3) r2.lastChild.textContent = 'Cliente (receptor)';
  [receptor, ...otros, pago, det, rel].filter(Boolean).forEach(c => col.append(c));
  col.querySelectorAll(':scope > .card h2 .n').forEach((n, i) => { n.textContent = i + 1; });
  return t.innerHTML;
}
['factura', 'cartaporte'].forEach(v => { const f = VIEWS[v]; if (f) VIEWS[v] = () => editorOrdenado(f()); });
document.addEventListener('toggle', e => { if (e.target.id === 'detcomp') S._detOpen = e.target.open; }, true);
// Si la validación marca un dato técnico, la sección se abre sola para que el error esté a la vista
const _updSideEd = updateSide;
updateSide = function () {
  const r = _updSideEd.apply(this, arguments); const d = $('#detcomp');
  if (d && !d.open && [...document.querySelectorAll('#side .valid li.e small')].some(s => DET_ATTRS.test(s.textContent))) { d.open = true; S._detOpen = true; }
  return r;
};
// «Corregir» enfoca un campo por su id: si está dentro de la sección plegada, primero se abre
const _fixEd = A.fix;
A.fix = el => { _fixEd(el); const f = FIXES[el.dataset.f]; const n = f && f.focus && document.getElementById(f.focus); const d = n && n.closest('details:not([open])'); if (d) { d.open = true; n.focus(); n.scrollIntoView({block: 'center'}); } };
