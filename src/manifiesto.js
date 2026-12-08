/* ============ CARTA MANIFIESTO DENTRO DE FOLIA ============
   El SAT exige que cada RFC autorice al PAC a timbrar a su nombre firmando la Carta Manifiesto con su e.firma (FIEL).
   Facturapi ofrece un módulo de firma sin logos, hecho para incrustarse en otras páginas. Se muestra en un modal:
   la e.firma y su contraseña se capturan dentro del módulo y viajan directo a Facturapi (Folia no las ve ni las guarda).
   Al cerrar, se vuelve a consultar el estado de la organización para quitar el pendiente. */

const MANIFIESTO_URL = 'https://www.facturapi.io/embedded/manifiesto';
const MANIFIESTO_PUBLICO = 'https://www.facturapi.io/manifiesto';

A.manifiestoAbrir = el => {
  const rfc = String(el.dataset.rfc || '').toUpperCase(), em = S.emisores.find(e => e.rfc.toUpperCase() === rfc) || {};
  openModal(`<header class="mh"><div><p class="eyebrow mono">${esc(rfc)}</p><h3>Firmar la Carta Manifiesto</h3></div><button class="x" data-a="manifiestoCerrar" data-rfc="${esc(rfc)}" aria-label="Cerrar">${IC.x}</button></header>
  <div class="alert info"><span>Firma con la <b>e.firma (FIEL)</b> de <b>${esc(em.nombre || rfc)}</b>: archivo <span class="mono">.cer</span>, archivo <span class="mono">.key</span> y su contraseña. <b>No es el CSD</b> que usas para facturar.
  Los archivos se capturan en el módulo de Facturapi y van directo a Facturapi; Folia no los recibe ni los guarda. Se firma una sola vez por RFC.</span></div>
  <iframe class="manifiesto" src="${MANIFIESTO_URL}" title="Firma de la Carta Manifiesto (Facturapi)" referrerpolicy="no-referrer"
    sandbox="allow-scripts allow-forms allow-same-origin allow-downloads allow-popups"></iframe>
  <p class="muted small">Al terminar podrás descargar la carta firmada (PDF, XML o ZIP) desde el mismo módulo; guárdala. ¿No carga el módulo? <a href="${MANIFIESTO_PUBLICO}" target="_blank" rel="noopener">Ábrelo en otra pestaña</a>.</p>
  <footer class="mf"><button class="btn ghost" data-a="manifiestoCerrar" data-rfc="${esc(rfc)}">Lo haré después</button><button class="btn" data-a="manifiestoListo" data-rfc="${esc(rfc)}">Ya la firmé</button></footer>`, true);
};
A.manifiestoCerrar = el => { closeModal(); orgConsultar(el.dataset.rfc, true); };
A.manifiestoListo = async el => {
  const rfc = el.dataset.rfc; el.disabled = true; el.textContent = 'Revisando…';
  await orgConsultar(rfc, true); closeModal(); render();
  const o = PAC.orgs[String(rfc).toUpperCase()], pend = o && o.datos && (o.datos.pendientes || []).some(p => p.type === 'manifiesto');
  if (o && o.error) toast('No se pudo revisar en Facturapi: ' + o.error, 'warn');
  else if (pend) toast('Facturapi aún no registra la firma de ' + rfc + '. Si ya la firmaste, espera un momento y pulsa «Volver a revisar».', 'warn');
  else { toast('Carta Manifiesto firmada para ' + rfc, 'ok'); }
};

/* En el aviso del emisor, el pendiente de la carta ofrece firmarla aquí mismo */
const _orgAvisoManif = orgAvisoHTML;
orgAvisoHTML = function (em) {
  const h = _orgAvisoManif(em), k = String(em.rfc || '').toUpperCase();
  return h.replace(/(<b>Falta firmar la Carta Manifiesto<\/b>(?:(?!<\/li>)[\s\S])*?)(<br><a )/, `$1<br><button class="btn sm" data-a="manifiestoAbrir" data-rfc="${esc(k)}">Firmar aquí en Folia</button> · <a `);
};
