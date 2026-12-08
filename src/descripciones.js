/* ============ DOS DESCRIPCIONES POR CONCEPTO Y SUGERENCIA DE IMPUESTOS INMEDIATA ============
   · Descripción SAT: se llena sola con el nombre oficial de la clave c_ClaveProdServ (se puede ajustar).
   · Descripción de lo que vendes: la escribe el usuario. Es la que va en el atributo Descripcion del CFDI;
     si se deja vacía, se usa la del SAT (descCFDI).
   · La tarjeta de Impuestos se actualiza en cuanto el primer concepto tiene descripción, sin esperar
     cantidad, precio ni un redibujo completo de la pantalla. */

function satNombre(k) {
  k = String(k || '').trim(); if (!/^\d{8}$/.test(k)) return '';
  const o = PS.map && PS.map.get(k); if (o) return o[1];
  const p = PRODSERV.find(x => x[0] === k) || (S.catImport || []).find(x => x[0] === k); return p ? p[1] : '';
}

const _gridDesc = conceptGrid;
conceptGrid = function (d) {
  d.conceptos.forEach(c => { if (c.clave && !c.descSat) { const n = satNombre(c.clave); if (n) c.descSat = n; } });
  let h = _gridDesc(d);
  h = h.replace('<th>Descripción</th>', '<th class="thw">Descripción SAT</th><th class="thw">Descripción de lo que vendes</th>');
  return h.replace(/<td class="gdesc">(<input id="b_conceptos_(\d+)_descripcion")/g, (m, inpt, i) => {
    const c = d.conceptos[+i] || {};
    return `<td class="gdesc gsat">${gin(`conceptos.${i}.descSat`, c.descSat, i, 'descSat', 'placeholder="Se llena con la clave SAT"')}</td><td class="gdesc">${inpt.replace('<input ', `<input placeholder="Ej. Mantenimiento preventivo a montacargas" `)}`;
  });
};

/* Vuelve a dibujar solo la tarjeta de Impuestos (y la columna de estado), sin quitar el foco del usuario */
function refrescarImpuestos() {
  const d = S.draft, t = $('#taxcard'); if (!d || !t || d.tipo === 'T' || !['factura', 'cartaporte'].includes(S.view)) return;
  const n = (t.querySelector('.n') || {}).textContent || '4';
  const nuevo = impuestosHTML(d).replace(/<span class="n">\d+<\/span>/, `<span class="n">${n}</span>`);
  if (t.outerHTML !== nuevo) t.outerHTML = nuevo;
  // Columna de estado de la cuadrícula: «—» pasa a «Por confirmar» en cuanto el concepto tiene descripción
  d.conceptos.forEach((c, i) => {
    const fila = $(`#lt_${i}`) && $(`#lt_${i}`).closest('tr'); if (!fila) return;
    const td = [...fila.children].find(x => !x.querySelector('input,select,button') && ['—', 'Por confirmar'].includes(x.textContent.trim()));
    if (td) td.textContent = conceptoListo(c) ? 'Por confirmar' : '—';
  });
}
let _impT = null;
const CONC_CAMPO = /^conceptos\.\d+\.(clave|descripcion|descSat|cantidad|vu)$/;
document.addEventListener('input', e => { if (CONC_CAMPO.test(e.target.dataset.b || '')) { clearTimeout(_impT); _impT = setTimeout(refrescarImpuestos, 450); } });
document.addEventListener('change', e => { if (CONC_CAMPO.test(e.target.dataset.b || '')) { clearTimeout(_impT); setTimeout(refrescarImpuestos, 0); } });

/* La descripción SAT se recorta en pantallas angostas: el texto completo se muestra al pasar el cursor */
document.addEventListener('mouseover', e => { const t = e.target; if (t.matches && t.matches('.gsat input')) t.title = t.value; });

/* Al agregar un producto guardado, la descripción SAT sale de su clave */
const _newConceptoDesc = newConcepto;
newConcepto = function (p) { const c = _newConceptoDesc(p); if (c.clave && !c.descSat) c.descSat = satNombre(c.clave); return c; };
