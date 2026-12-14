/* ============ ACCIONES DEL DETALLE DEL CFDI ============
   Varios módulos agregan botones al pie del detalle (enviar, cobro, recurrente…). Aquí se ordenan al final, con
   jerarquía: una acción principal, las de uso diario a la vista, las ocasionales en «Más acciones» y «Cancelar»
   aparte, porque es la única que no se puede deshacer. Un botón que no esté en estas listas queda a la vista. */
const ACC_PRINCIPAL = ['enviarCFDI', 'verPDF'];
const ACC_MENU = ['duplicar', 'hacerRecurrente', 'notaCredito', 'sustituir', 'zipXML', 'copyXML'];
const ACC_ORDEN = ['enviarCFDI', 'verPDF', 'dlPDF', 'dlPDFCP', 'dlXML', 'pagarDesde', 'recordarCobro'];
function ordenarAcciones() {
  const f = $('#modal .mf'); if (!f || f.dataset.ord) return;
  const bs = [...f.querySelectorAll(':scope > button[data-a]')]; if (bs.length < 4) return;
  f.dataset.ord = '1'; f.classList.add('acc');
  const por = a => bs.find(b => b.dataset.a === a);
  const cancelar = por('cancelar'), menu = bs.filter(b => ACC_MENU.includes(b.dataset.a)).sort((a, b) => ACC_MENU.indexOf(a.dataset.a) - ACC_MENU.indexOf(b.dataset.a));
  const vista = bs.filter(b => b !== cancelar && !menu.includes(b)).sort((a, b) => {
    const i = x => { const k = ACC_ORDEN.indexOf(x.dataset.a); return k < 0 ? 99 : k; }; return i(a) - i(b); });
  const principal = ACC_PRINCIPAL.map(por).find(Boolean);
  vista.forEach(b => { b.classList.toggle('ghost', b !== principal); });
  f.textContent = '';
  vista.forEach(b => f.append(b));
  if (menu.length) {
    const d = document.createElement('details'); d.className = 'accmenu';
    d.innerHTML = `<summary class="btn ghost">Más acciones ${IC.more}</summary><div class="accpop" role="menu"></div>`;
    menu.forEach(b => { b.className = 'accitem'; b.setAttribute('role', 'menuitem'); d.lastElementChild.append(b); });
    f.append(d);
  }
  if (cancelar) { cancelar.className = 'btn ghost peligro'; f.append(cancelar); }
}
const _verCFDIAcc = verCFDI;
verCFDI = function (id, tab) { const r = _verCFDIAcc(id, tab); ordenarAcciones(); return r; };
// El menú se cierra al elegir una opción, al hacer clic fuera o con Escape
document.addEventListener('click', e => { document.querySelectorAll('.accmenu[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.accitem')) d.open = false; }); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const d = document.querySelector('.accmenu[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); e.stopPropagation(); } } }, true);
