/* ============ PRIMEROS PASOS EN INICIO ============
   Una ruta corta para emitir la primera factura sin conocimientos fiscales: cada paso dice qué falta y lleva a la
   pantalla donde se hace. Se marca solo con los datos reales y desaparece al completarse o si la persona la oculta. */
function pasosInicio() {
  const em = EM(); if (!em) return [];
  return [
    ['Registra tu certificado de sello digital (CSD)', 'Lo necesitas para timbrar con validez ante el SAT.', typeof csdDe === 'function' && PAC.estado && PAC.estado.ok ? !!csdDe(em.rfc) : !!em.csdNo, 'perfil', 'certificados'],
    ['Carga tu Constancia de Situación Fiscal', 'Folia revisa que tu nombre, régimen y CP coincidan con el SAT antes de timbrar.', !!em.csf, 'perfil', 'emisores'],
    ['Agrega tu primer cliente', 'Su RFC, régimen y código postal se llenan solos en cada factura.', S.clientes.length > 0, 'clientes'],
    ['Agrega un producto o servicio', 'Con su clave SAT y precio, para no capturarlos cada vez.', S.productos.length > 0, 'productos'],
    ['Emite tu primera factura', 'Revisamos las reglas del SAT antes de emitir.', S.cfdis.some(c => c.emisorId === em.id && !c.demo), 'factura'],
  ];
}
const PASO_OK = ico('<path d="M20 6 9 17l-5-5"/>');
const _inicioPasos = VIEWS.inicio;
VIEWS.inicio = () => {
  const h = _inicioPasos(), p = pasosInicio(), hechos = p.filter(x => x[2]).length;
  if (!p.length || hechos === p.length || S.user.ocultarPasos) return h;
  const sig = p.findIndex(x => !x[2]);
  const lista = p.map(([t, d, ok, v, tab], i) => `<li class="${ok ? 'hecho' : i === sig ? 'sig' : ''}"><span class="pmark" aria-hidden="true">${ok ? PASO_OK : i + 1}</span><div><b>${t}</b><small>${d}</small></div>${ok ? '<span class="sr">Hecho</span>' : `<button class="btn sm${i === sig ? '' : ' ghost'}" data-a="go" data-v="${v}"${tab ? ` data-t="${tab}"` : ''}>${i === sig ? 'Empezar' : 'Ir'}</button>`}</li>`).join('');
  const bloque = `<section class="block pasos" aria-labelledby="pasos_t"><div class="bh"><h2 id="pasos_t">Primeros pasos</h2><span class="muted small">${hechos} de ${p.length} listos</span><button class="link small" data-a="ocultarPasos">Ocultar</button></div>
  <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${p.length}" aria-valuenow="${hechos}" aria-label="Avance de primeros pasos"><span style="width:${Math.round(hechos / p.length * 100)}%"></span></div><ol class="plist">${lista}</ol></section>`;
  const i = h.indexOf('</header>'); return i < 0 ? bloque + h : h.slice(0, i + 9) + bloque + h.slice(i + 9);
};
A.ocultarPasos = async () => { S.user.ocultarPasos = true; await saveUser(); render(); toast('Puedes seguir los pasos desde Configuración y Clientes cuando quieras.', 'ok'); };
