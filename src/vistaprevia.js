/* ============ VISTA PREVIA DE LA FACTURA ANTES DE EMITIR ============
   Genera la representación impresa con el mismo motor del PDF real (src/pdf.js: drawDoc),
   a partir del borrador, sin UUID ni sello, y con la marca de agua "VISTA PREVIA · SIN VALIDEZ FISCAL".
   Se puede ver aunque haya datos por corregir: sirve justo para revisarlos. */

function recBorrador(d) {
  const em = EM(), k = calcDoc(d), dd = clone(d); dd.fecha = dd.fecha || nowLocal();
  return {emisorId: em.id, xml: xmlCFDI(dd, em, k, {}), serie: d.serie, folio: d.folio, uuid: 'VISTA-PREVIA'};
}
/* Marca de agua diagonal en cada página, con el mismo API en pantalla (CanvasPainter) y en PDF (PdfPainter) */
function marcaAgua(P) {
  // En pantalla, semitransparente para no tapar el texto; en el PDF, un tono muy claro
  const color = P instanceof CanvasPainter ? 'rgba(180, 35, 24, 0.16)' : '#f8e1de';
  P.pages.forEach((_, i) => { P.setPage(i); P.rtext('VISTA PREVIA', 306, 380, 40, {size: 64, bold: true, color}); P.rtext('SIN VALIDEZ FISCAL', 330, 450, 40, {size: 30, bold: true, color}); });
  return P;
}
async function vistaPreviaFactura() {
  const d = S.draft; if (!d) return;
  const v = validar(d, EM());
  openModal(`<header class="mh"><div><h3>${esc(lbl(CAT.tipo, d.tipo))}${d.cp ? ' + Carta Porte' : ''} ${esc(d.serie)}${esc(d.folio)}</h3><p class="hsub">Vista previa · aún no se emite</p></div><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
  ${v.E.length ? `<div class="alert warn"><span>Faltan ${v.E.length} ${v.E.length === 1 ? 'dato' : 'datos'} por corregir antes de emitir. La vista previa muestra lo capturado hasta ahora.</span></div>` : ''}
  <div class="pdfpages" id="pdfpages"><p class="muted">Generando vista previa…</p></div>
  <footer class="mf"><button class="btn ghost" data-a="close">Seguir editando</button><button class="btn ghost" data-a="prevDescargar">Descargar vista previa</button>${v.E.length ? '' : '<button class="btn" data-a="review">Revisar y emitir</button>'}</footer>`, true);
  const tok = S._pdfTok = Symbol('prev');
  try {
    const P = marcaAgua(await renderRec(recBorrador(d), new CanvasPainter(1.6))); const box = $('#pdfpages'); if (!box || S._pdfTok !== tok) return;
    box.innerHTML = ''; P.pages.forEach(cv => { cv.className = 'pdfpage'; box.appendChild(cv); });
  } catch (e) { const box = $('#pdfpages'); if (box) box.innerHTML = `<p class="ferr">No se pudo generar la vista previa: ${esc(e.message)}. Revisa que el borrador tenga al menos un concepto.</p>`; }
}
A.vistaPrevia = () => vistaPreviaFactura();
A.prevDescargar = async el => {
  const d = S.draft; if (!d) return; el.disabled = true;
  try {
    const P = marcaAgua(await renderRec(recBorrador(d), new PdfPainter()));
    await ofrecerArchivo(`VISTA_PREVIA_${d.serie || ''}${d.folio || ''}.pdf`, new Blob([P.build()], {type: 'application/pdf'}));
  } catch (e) { toast('No se pudo descargar la vista previa: ' + e.message, 'bad'); }
  finally { el.disabled = false; }
};
/* Botón en el panel de resumen del editor */
const _updSidePrev = updateSide;
updateSide = function () {
  _updSidePrev();
  const b = $('#side .sidebtns'); if (!b || b.querySelector('[data-a="vistaPrevia"]')) return;
  const r = b.querySelector('[data-a="review"]'); if (r) r.insertAdjacentHTML('afterend', '<button class="btn ghost block prevbtn" data-a="vistaPrevia">Vista previa</button>');
};

/* ---- Vista previa en vivo en pantallas anchas (≥1700px): la primera página, en el panel de resumen ----
   Se dibuja con el mismo motor (unos milisegundos) un momento después de que la persona deja de escribir.
   El panel se vuelve a armar en cada cambio, así que el lienzo se guarda y se vuelve a colocar. */
const PREV_VIVO_MQ = window.matchMedia ? matchMedia('(min-width: 1700px)') : {matches: false};
let _prevT = null, _prevCv = null;
async function prevVivoDibujar() {
  const box = $('#prevvivo .prevthumb'); if (!box || !S.draft) return;
  try {
    const P = marcaAgua(await renderRec(recBorrador(S.draft), new CanvasPainter(1)));
    const cv = P.pages[0]; if (!cv) return; cv.className = 'prevcv';
    _prevCv = cv; const b = $('#prevvivo .prevthumb'); if (b) { b.textContent = ''; b.append(cv); }
    const n = $('#prevvivo .prevpags'); if (n) n.textContent = P.pages.length > 1 ? `Página 1 de ${P.pages.length}` : '';
  } catch (e) { const b = $('#prevvivo .prevthumb'); if (b && !_prevCv) b.innerHTML = '<span class="muted small">Agrega un concepto para ver la vista previa.</span>'; }
}
const _updSideVivo = updateSide;
updateSide = function () {
  _updSideVivo.apply(this, arguments);
  const side = $('#side'); if (!side || !PREV_VIVO_MQ.matches || !S.draft || side.querySelector('#prevvivo')) return;
  const ancla = side.querySelector('.sumcard');
  (ancla || side).insertAdjacentHTML(ancla ? 'afterend' : 'beforeend', `<details class="prevvivo" id="prevvivo"${S._prevVivoCerrado ? '' : ' open'}><summary>Vista previa en vivo</summary>
    <button class="prevthumb" data-a="vistaPrevia" aria-label="Abrir la vista previa completa"></button><p class="muted small"><span class="prevpags"></span> Se actualiza mientras capturas; ábrela para verla completa.</p></details>`);
  if (_prevCv) $('#prevvivo .prevthumb').append(_prevCv);
  clearTimeout(_prevT); _prevT = setTimeout(prevVivoDibujar, _prevCv ? 400 : 0);
};
document.addEventListener('toggle', e => { if (e.target.id === 'prevvivo') S._prevVivoCerrado = !e.target.open; }, true);
if (PREV_VIVO_MQ.addEventListener) PREV_VIVO_MQ.addEventListener('change', () => { if (['factura', 'cartaporte'].includes(S.view)) updateSide(); });
// Al hacer clic desde un campo, el cambio de foco redibujaba el panel antes del clic; así el botón no se pierde
document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.prevthumb')) e.preventDefault(); });
