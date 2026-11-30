/* ============ MODO SENCILLO ============
   Menú corto con lo que se usa a diario; lo especializado queda en "Más opciones".
   No elimina funciones: solo las ordena para que la primera vista sea simple. */

const NAV_PRINCIPAL = ['inicio', 'factura', 'pagos', 'comprobantes', 'clientes', 'productos'];
const NAV_NOMBRES = {pagos: 'Cobros', productos: 'Productos', masiva: 'Facturación masiva', guia: 'Guía', perfil: 'Perfil fiscal'};
const NAV_KEY = 'folia:navMas';
const navMasAbierto = () => { try { return localStorage.getItem(NAV_KEY) === '1'; } catch (e) { return false; } };

NAV.forEach(n => { if (NAV_NOMBRES[n[0]]) n[1] = NAV_NOMBRES[n[0]]; });

const _renderSencillo = render;
render = function () {
  _renderSencillo();
  const nav = $('#app .nav'); if (!nav) return;
  const btn = k => nav.querySelector(`button[data-v="${k}"]`);
  const prin = NAV_PRINCIPAL.map(btn).filter(Boolean);
  const resto = [...nav.querySelectorAll('button[data-v]')].filter(b => !prin.includes(b));
  const masActiva = resto.some(b => b.classList.contains('on'));
  nav.innerHTML = '';
  prin.forEach(b => nav.appendChild(b));
  if (resto.length) {
    const det = document.createElement('details'); det.className = 'navmas'; det.open = navMasAbierto() || masActiva;
    det.innerHTML = '<summary>Más opciones</summary>';
    const box = document.createElement('div'); box.className = 'nav'; resto.forEach(b => box.appendChild(b)); det.appendChild(box);
    // Solo se recuerda lo que la persona abre o cierra (no la apertura automática al estar en una de estas pantallas)
    det.querySelector('summary').addEventListener('click', () => setTimeout(() => { try { localStorage.setItem(NAV_KEY, det.open ? '1' : '0'); } catch (e) { /* opcional */ } }));
    nav.appendChild(det);
  }
  // Inicio: cuatro accesos directos visibles, el resto a un clic
  const q = $('#app .quick:not(.small)');
  if (q && S.view === 'inicio' && !S._qmas && q.children.length > 4) {
    [...q.children].slice(4).forEach(c => { c.hidden = true; });
    q.insertAdjacentHTML('afterend', '<button class="link small qmas" data-a="quickMas">Ver más tipos de comprobante</button>');
  }
};

A.quickMas = () => { S._qmas = true; render(); };
