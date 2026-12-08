/* ============ MENÚ AGRUPADO POR TAREA ============
   Sobre el modo sencillo: las opciones se agrupan por lo que la persona quiere hacer. Las especializadas siguen
   ocultas hasta abrir «Más opciones», pero al mostrarse aparecen dentro de su grupo y no en un montón aparte.
   Una opción especializada que esté abierta siempre se ve. Las opciones que nadie clasificó van al final. */
const NAV_GRUPOS = [
  ['', ['inicio']],
  ['Facturar', ['factura', 'cartaporte', 'retenciones', 'recurrentes', 'masiva', 'autofactura']],
  ['Cobrar y consultar', ['pagos', 'comprobantes', 'boveda']],
  ['Catálogos', ['clientes', 'productos', 'flota', 'series']],
  ['', ['guia', 'perfil']],
];
const _renderGrupos = render;
render = function () {
  _renderGrupos();
  const nav = $('#app aside .nav'); if (!nav) return;
  const bs = [...nav.querySelectorAll('button[data-v]')]; if (!bs.length) return;
  const por = k => bs.find(b => b.dataset.v === k), mas = navMasAbierto();
  const visible = b => mas || NAV_PRINCIPAL.includes(b.dataset.v) || ['guia', 'perfil'].includes(b.dataset.v) || b.classList.contains('on');
  const usados = new Set(); let ocultos = 0;
  const grupo = (t, ks) => {
    const items = ks.map(por).filter(Boolean); items.forEach(b => usados.add(b));
    const vis = items.filter(visible); ocultos += items.length - vis.length; if (!vis.length) return '';
    vis.forEach(b => b.classList.add('navi'));
    return `<div class="navg">${t ? `<p class="navt">${t}</p>` : ''}${vis.map(b => b.outerHTML).join('')}</div>`;
  };
  let h = NAV_GRUPOS.map(([t, ks]) => grupo(t, ks)).join('');
  const sueltos = bs.filter(b => !usados.has(b)); if (sueltos.length) h += grupo('Otras', sueltos.map(b => b.dataset.v));
  h += ocultos || mas ? `<button class="navtog${mas ? ' abierto' : ''}" data-a="navMas" aria-expanded="${mas}">${mas ? 'Menos opciones' : `Más opciones (${ocultos})`}</button>` : '';
  nav.innerHTML = h; nav.classList.add('agrupado');
};
A.navMas = () => { try { localStorage.setItem(NAV_KEY, navMasAbierto() ? '0' : '1'); } catch (e) { /* opcional */ } render(); const t = $('#app .navtog'); if (t) t.focus(); };
