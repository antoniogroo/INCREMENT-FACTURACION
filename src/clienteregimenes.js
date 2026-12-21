/* ============ CLIENTES CON MÁS DE UN RÉGIMEN FISCAL ============
   Un cliente puede tener varios regímenes en su Constancia (por ejemplo 612 y 606). En su ficha:
     · «Régimen fiscal» es el predeterminado: con él se llena la factura al elegir al cliente.
     · «Otros regímenes» guarda los demás (cliente.regimenes = ['606', …]).
   En la factura, junto a Régimen fiscal aparecen botones con los regímenes del cliente para cambiar con un clic; si el uso
   del CFDI no es válido para el régimen elegido, se cambia por uno que sí lo sea. Al guardar la factura, usar uno de los
   otros regímenes no cambia el predeterminado del cliente (ver emitirDraft en app1.js). */

const clienteRegs = c => { if (!c) return []; const o = [c.regimen].concat(Array.isArray(c.regimenes) ? c.regimenes : []).filter(Boolean); return o.filter((r, i) => o.indexOf(r) === i); };
const clienteDeDraft = d => d && d.receptor && d.receptor.rfc ? S.clientes.find(c => c.rfc === d.receptor.rfc.toUpperCase()) : null;

/* ---- Ficha del cliente ---- */
const _fieldsCliReg = FIELDS.cliente;
FIELDS.cliente = () => {
  const f = _fieldsCliReg(), i = f.findIndex(x => x.k === 'regimen');
  if (i >= 0) {
    f[i] = Object.assign({}, f[i], {l: 'Régimen fiscal predeterminado'});
    f.splice(i + 1, 0, {k: 'regimenes', l: 'Otros regímenes del cliente (si tiene más de uno)', t: 'multi', o: CAT.regimen, wide: 1, hint: 'Marca los demás regímenes de su Constancia. Al facturar podrás elegir cuál usar; el predeterminado se pone solo.'});
  }
  return f;
};
const _checkRecCliReg = checkRec;
checkRec = function (coll, o) {
  const e = _checkRecCliReg(coll, o); if (e || coll !== 'cliente') return e;
  const t = rfcTipo(o.rfc);
  o.regimenes = (Array.isArray(o.regimenes) ? o.regimenes : []).filter(r => r && r !== o.regimen);
  const malo = o.regimenes.find(r => { const x = CAT.regimen.find(y => y[0] === r); return x && (t === 'F' || t === 'M') && !x[2].includes(t); });
  if (malo) return {error: `El régimen ${malo} no corresponde a una persona ${t === 'F' ? 'física' : 'moral'}.`};
  return null;
};

/* Tabla de clientes: muestra cuántos regímenes más tiene */
const _vistaClientesReg = VIEWS.clientes;
VIEWS.clientes = () => {
  const h = _vistaClientesReg();
  return h.replace(/<tr>(<td class="mono">([A-ZÑ&0-9]{12,13})<\/td><td[^>]*>[^<]*<\/td><td[^>]*>)([^<]*)<\/td>/g, (m, pre, rfc, reg) => {
    const c = S.clientes.find(x => x.rfc === rfc), n = clienteRegs(c).length - 1;
    return n > 0 ? `<tr>${pre}${reg}<br><small class="muted">+ ${n} ${n === 1 ? 'régimen más' : 'regímenes más'}: ${esc(clienteRegs(c).slice(1).join(', '))}</small></td>` : m;
  });
};

/* ---- Factura: botones para elegir el régimen del cliente ---- */
function regBotonesHTML(d) {
  const c = clienteDeDraft(d), regs = clienteRegs(c);
  if (!c || regs.length < 2 || d.tipo === 'T' || d.global.on) return '';
  return `<div class="row wrap regpick" role="group" aria-label="Regímenes de este cliente"><small class="muted">Regímenes de este cliente:</small>${regs.map((r, i) => `<button type="button" class="btn sm${r === d.receptor.regimen ? '' : ' ghost'}" data-a="regCliente" data-r="${esc(r)}" aria-pressed="${r === d.receptor.regimen}" title="${esc(lbl(CAT.regimen, r))}">${esc(r)}${i === 0 ? ' · predeterminado' : ''}</button>`).join('')}</div>`;
}
['factura', 'cartaporte'].forEach(v => {
  const f = VIEWS[v]; if (!f) return;
  VIEWS[v] = () => {
    const h = f(); if (!S.draft) return h;
    const extra = regBotonesHTML(S.draft); if (!extra) return h;
    const i = h.indexOf('id="b_receptor_regimen"'); if (i < 0) return h;
    const j = h.indexOf('</select>', i); if (j < 0) return h;
    const k = j + '</select>'.length;
    return h.slice(0, k) + extra + h.slice(k);
  };
});
A.regCliente = el => {
  const d = S.draft; if (!d) return;
  const r = el.dataset.r, c = clienteDeDraft(d);
  d.receptor.regimen = r;
  const vale = u => { const x = CAT.uso.find(y => y[0] === u); return x && x[2].includes(r); };
  if (!vale(d.receptor.uso)) {
    const alt = [c && c.uso, typeof usoPredet === 'function' ? usoPredet() : '', 'G03', 'S01'].find(vale) || (CAT.uso.find(u => u[2].includes(r) && !['CP01', 'CN01'].includes(u[0])) || [''])[0];
    if (alt) { d.receptor.uso = alt; toast(`El uso del CFDI cambió a ${alt} porque es válido para el régimen ${r}.`); }
  }
  render();
};

/* En la ficha solo se muestran los regímenes que corresponden al tipo de RFC (persona física o moral) */
function regFiltrarFicha() {
  const box = $('#ff_regimenes'), rfc = $('#ff_rfc'); if (!box || !rfc) return;
  const t = rfcTipo(rfc.value.trim().toUpperCase());
  box.querySelectorAll('label.check').forEach(l => { const i = l.querySelector('input'), x = CAT.regimen.find(y => y[0] === i.value); l.hidden = !!(x && (t === 'F' || t === 'M') && !x[2].includes(t) && !i.checked); });
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'ff_rfc') regFiltrarFicha(); });
const _editRecCliReg = editRec;
editRec = function (coll, id, title) { _editRecCliReg(coll, id, title); if (coll === 'cliente') regFiltrarFicha(); };
