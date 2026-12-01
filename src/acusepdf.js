/* ============ ACUSE DE CANCELACIÓN EN PDF CON FORMATO DE FOLIA ============
   El PDF del acuse que entrega el PAC tiene su propio diseño (nombre del emisor partido como "logo", fechas en formato
   técnico, folio partido, motivo vacío). Aquí se arma uno legible con los datos del XML oficial del acuse (fecha,
   RFC, folio, estatus y sello del SAT) y los del comprobante en Folia (receptor, total, motivo, sustituto). */

const ESTATUS_UUID = {
  '201': 'Solicitud de cancelación recibida', '202': 'Folio fiscal previamente cancelado', '203': 'Folio fiscal no corresponde al emisor',
  '204': 'Folio fiscal no aplicable a cancelación', '205': 'Folio fiscal no existe', '206': 'UUID no corresponde a un CFDI del sector primario',
  '207': 'Motivo de cancelación no especificado o no válido', '208': 'Folio de sustitución no válido', '209': 'Folio de sustitución no requerido',
  '210': 'La fecha de solicitud es anterior a la fecha de emisión', '211': 'Folio de sustitución no corresponde al emisor', '212': 'Folio de sustitución cancelado',
};

/* Lee el XML del acuse sin depender de su espacio de nombres (SAT, Facturapi o Facturama) */
function leerAcuse(xml) {
  const doc = new DOMParser().parseFromString(String(xml || ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const todos = [...doc.getElementsByTagName('*')], el = n => todos.find(e => e.localName === n), tx = n => { const e = el(n); return e ? e.textContent.trim() : ''; };
  const at = n => { for (const e of todos) { const a = [...e.attributes].find(x => x.localName === n); if (a) return a.value; } return ''; };
  return {fecha: at('Fecha') || tx('Fecha'), rfc: at('RfcEmisor') || tx('RfcEmisor'), uuid: tx('UUID') || at('UUID'), estatus: tx('EstatusUUID') || at('EstatusUUID'), sello: tx('SignatureValue')};
}
/* 2018-06-19T14:14:22.1105606 → 19/06/2018 14:14:22 */
function fechaAcuse(f) {
  const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}` : String(f || '—');
}

async function acuseDoc(c, xmlAcuse, P) {
  const A = leerAcuse(xmlAcuse) || {}, em = S.emisores.find(e => e.id === c.emisorId) || EM() || {};
  const {st, imgs} = await pdfAssets(c.emisorId), pri = (st && st.primary) || PDF_DEF.primary, sec = (st && st.secondary) || PDF_DEF.secondary;
  const mut = '#596273', ln = '#c9ced8', M = 40, W = 612, R = W - M, CW = R - M;
  const can = c.cancel || {}, pc = (c.pac && c.pac.cancelacion) || {}, pruebas = c.pac && c.pac.ambiente && c.pac.ambiente !== 'produccion';
  const motivo = can.motivo ? `${can.motivo} - ${lbl(CAT.motivoCancel, can.motivo)}` : '—';
  const est = A.estatus ? `${A.estatus} - ${ESTATUS_UUID[A.estatus] || 'Respuesta del SAT'}` : '—';
  P.page();
  if (pruebas) P.rtext('PRUEBAS DEL PAC · SIN VALIDEZ FISCAL', W / 2, 420, 35, {size: 26, bold: true, color: '#ececec'});
  let y = M;
  // Encabezado: logo (si lo hay) y datos del emisor; a la derecha, el título
  let tx = M;
  if (imgs && imgs.logo) { const h = 46, w = Math.min(150, h * imgs.logo.w / imgs.logo.h); P.image(imgs.logo, M, y, w, h); tx = M + w + 14; }
  P.text(em.nombre || '', tx, y + 12, {size: 11, bold: true}); P.text('RFC: ' + (A.rfc || em.rfc || ''), tx, y + 26, {size: 8.5});
  if (em.cp) P.text('Domicilio fiscal (CP): ' + em.cp, tx, y + 38, {size: 8.5, color: mut});
  P.rect(R - 190, y, 190, 46, {fill: pri}); P.text('ACUSE DE CANCELACIÓN', R - 95, y + 20, {size: 11, bold: true, color: '#ffffff', align: 'center'}); P.text('CFDI ' + (c.serie || '') + (c.folio || ''), R - 95, y + 34, {size: 8.5, color: '#ffffff', align: 'center'});
  y += 64;
  // Bloques de datos en dos columnas, con salto de línea en textos largos
  const seccion = t => { P.rect(M, y, CW, 16, {fill: pri}); P.text(t, M + 8, y + 11, {size: 8.5, bold: true, color: '#ffffff'}); y += 22; };
  const pares = filas => {
    for (let i = 0; i < filas.length; i += 2) {
      const par = filas.slice(i, i + 2), cw = CW / 2 - 10;
      const lineas = par.map(([, v]) => wrap(String(v ?? '—'), cw, 9, false, false));
      const h = 12 + Math.max(...lineas.map(l => l.length)) * 11 + 6;
      if (Math.floor(i / 2) % 2 === 0) P.rect(M, y - 2, CW, h, {fill: sec});
      par.forEach(([t], k) => { const x = M + 8 + k * (CW / 2); P.text(t.toUpperCase(), x, y + 8, {size: 6.5, bold: true, color: mut}); lineas[k].forEach((l, j) => P.text(l, x, y + 20 + j * 11, {size: 9})); });
      y += h;
    }
    y += 10;
  };
  seccion('Comprobante cancelado');
  pares([['Folio fiscal (UUID)', A.uuid || c.uuid], ['Serie y folio', (c.serie || '') + (c.folio || '') || '—'],
    ['Receptor', `${(c.receptor || {}).nombre || ''}`], ['RFC del receptor', (c.receptor || {}).rfc || '—'],
    ['Fecha de emisión', fechaAcuse(c.fecha)], ['Total', c.tipo === 'P' ? money(c.montoPago, c.moneda) : money(c.total, c.moneda)]]);
  seccion('Solicitud de cancelación');
  pares([['Motivo', motivo], ['Folio fiscal que lo sustituye', can.sust || (can.motivo === '01' ? '—' : 'No aplica')],
    ['Fecha de la solicitud', fechaAcuse(can.fecha || pc.fecha)], ['Estado de la cancelación', pc.estado || c.estado || '—']]);
  seccion('Respuesta del SAT');
  pares([['Fecha del acuse', fechaAcuse(A.fecha)], ['Estatus del folio', est]]);
  // Sello digital del SAT, partido al ancho de la hoja
  P.text('SELLO DIGITAL DEL SAT', M, y + 4, {size: 6.5, bold: true, color: mut}); y += 12;
  wrap(A.sello || 'No disponible en el XML del acuse.', CW, 7, false, true).forEach(l => { P.text(l, M, y + 6, {size: 7, mono: true}); y += 9; });
  y += 14; P.line(M, y, R, y, pri, 1); y += 14;
  wrap('Este documento es una representación del acuse de cancelación emitido por el SAT y no es un comprobante fiscal. Los datos del acuse provienen del XML oficial; el receptor, el total, el motivo y el sustituto, del comprobante registrado en Folia.', CW, 7.5).forEach(l => { P.text(l, M, y, {size: 7.5, color: mut}); y += 10; });
  P.line(M, 792 - 30, R, 792 - 30, ln, 0.5); P.text('Generado por Folia · ' + nowLocal().replace('T', ' '), M, 792 - 20, {size: 6.4, color: mut}); P.text('Página 1 de 1', R, 792 - 20, {size: 6.4, color: mut, align: 'right'});
  P.title = `Acuse de cancelación ${c.serie || ''}${c.folio || ''}`;
  return P;
}
const acusePdfBytes = async (c, xml) => (await acuseDoc(c, xml, new PdfPainter())).build();

/* Botones: el PDF del acuse lo arma Folia (a partir del XML del PAC); el del PAC sigue disponible */
const _archivosPacAcuse = archivosPacHTML;
archivosPacHTML = function (c) {
  return _archivosPacAcuse(c).replace('data-f="acuse_pdf">Acuse (PDF)</button>', 'data-f="acuse_pdf">Acuse (PDF)</button><button class="btn sm ghost" data-a="pacArchivo" data-id="' + c.id + '" data-f="acuse_pdf_pac">Acuse en formato del PAC</button>');
};
const _pacArchivoAcuse = A.pacArchivo;
A.pacArchivo = async el => {
  const f = el.dataset.f;
  if (f === 'acuse_pdf_pac') { el.dataset.f = 'acuse_pdf'; try { return await _pacArchivoAcuse(el); } finally { el.dataset.f = 'acuse_pdf_pac'; } }
  if (f !== 'acuse_pdf') return _pacArchivoAcuse(el);
  const c = S.cfdis.find(x => x.id === el.dataset.id); if (!c || !c.pac) return;
  const txt = el.textContent; el.disabled = true; el.textContent = 'Generando…';
  try {
    const r = await pacLlamar('descargar', {pacId: c.pac.id, formato: 'acuse_xml'});
    const xml = new TextDecoder().decode(Uint8Array.from(atob(r.archivo || ''), ch => ch.charCodeAt(0)));
    const A = leerAcuse(xml);
    if (A && A.uuid && A.uuid.toUpperCase() !== String(c.uuid).toUpperCase()) throw new Error('El acuse del PAC no corresponde a este folio fiscal.');
    await ofrecerArchivo(pdfName(c) + '_acuse_cancelacion.pdf', new Blob([await acusePdfBytes(c, xml)], {type: 'application/pdf'}));
  } catch (e) { toast(e.message, 'bad'); }
  el.disabled = false; el.textContent = txt;
};
