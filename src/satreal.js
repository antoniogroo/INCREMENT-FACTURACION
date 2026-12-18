/* ============ ESTATUS REAL DEL CFDI EN EL SAT ============
   Antes, «Verificar en SAT» y «Sincronizar estatus SAT» usaban solo el simulador local (src/sat.js): nunca se
   preguntaba al SAT. Ahora, con el servidor de timbrado configurado y una cuenta real, la página manda la expresión
   impresa a la función "pac" (acción sat_estatus), que consulta el servicio público ConsultaCFDIService del SAT.
     · Se consultan en el SAT los CFDI timbrados en producción y los importados de XML. Los de demostración, los del
       ambiente de pruebas del PAC (no existen en el SAT) y las constancias de retenciones siguen con el simulador.
     · La respuesta del SAT manda: si dice Cancelado, se cancela en Folia (libera saldos y bloquea pagos); si dice
       En proceso o Solicitud rechazada, se actualiza la solicitud. Una cancelación local que el SAT todavía reporta
       vigente no se revierte (el SAT tarda en reflejarla): se avisa en la bitácora.
     · Si el SAT no responde, no se inventa un estatus: se conserva el último y se avisa. */

const SAT_FUENTE_REAL = 'SAT · ConsultaCFDIService';
const SAT_LOTE = 20;

function satRealPosible(c) {
  if (!c || !pacCfg() || esDemo() || !S.acct || c.demo || c.tipo === 'R' || !UUID_RE.test(c.uuid || '')) return false;
  if (c.pac && c.pac.id) return c.pac.ambiente === 'produccion';
  return !!c.externo;
}
/* Datos de la expresión impresa con el sello real del XML (sin sello, se consulta sin fe) */
function satConsultaDatos(c) {
  const x = satDatos(c), m = recModel(c), sello = m ? String((m.tfd || {}).SelloCFD || m.sello || '') : '';
  return {re: x.re, rr: x.rr, tt: x.tt, id: x.id, fe: sello.length >= 8 ? sello.slice(-8) : ''};
}
/* Consulta en el SAT una lista de CFDI (en lotes de 20). Devuelve Map(id → respuesta del SAT o {error}) */
async function satConsultaReal(lista, onLote) {
  const out = new Map();
  for (let i = 0; i < lista.length; i += SAT_LOTE) {
    const lote = lista.slice(i, i + SAT_LOTE);
    try {
      const r = await pacLlamar('sat_estatus', {consultas: lote.map(satConsultaDatos)});
      const res = Array.isArray(r.resultados) ? r.resultados : [];
      lote.forEach((c, k) => out.set(c.id, res[k] && res[k].id === String(c.uuid).toUpperCase() ? res[k] : {error: 'El servidor no devolvió el estatus de este comprobante.'}));
    } catch (e) { lote.forEach(c => out.set(c.id, {error: e.message})); }
    if (onLote) onLote(Math.min(lista.length, i + SAT_LOTE));
  }
  return out;
}
/* Respuesta del SAT + lo que solo se sabe en Folia (documentos que lo bloquean, supuesto sin aceptación) */
function satCombinar(c, s) {
  const loc = satConsulta(c);
  let hijos = s.EsCancelable === 'No cancelable' ? loc.hijos : [];
  if (s.EsCancelable === 'No cancelable' && !hijos.length) hijos = [{uuid: 'según el SAT', folio: 'CFDI relacionado vigente', tipo: 'CFDI relacionado', id: ''}];
  return {ts: s.ts || new Date().toISOString(), fuente: SAT_FUENTE_REAL, real: true, expr: s.expr || loc.expr, hijos, motivoSinA: s.EsCancelable === 'Cancelable sin aceptación' ? loc.motivoSinA : '',
    CodigoEstatus: s.CodigoEstatus || '', Estado: s.Estado || '', EsCancelable: s.EsCancelable || '', EstatusCancelacion: s.EstatusCancelacion || '', ValidacionEFOS: s.ValidacionEFOS || ''};
}
/* Lleva a la base lo que dice el SAT */
async function satAplicarReal(c, r) {
  const org = `${c.serie || ''}${c.folio || ''}`, can = c.cancel || {};
  if (r.Estado === 'Cancelado' && c.estado !== 'Cancelado') {
    c.cancel = Object.assign({motivo: can.motivo || '', sust: can.sust || '', fecha: can.fecha || nowLocal()}, can);
    await aplicarCancelacion(c, r.EstatusCancelacion || 'Cancelado');
  } else if (r.Estado === 'Vigente') {
    if (r.EstatusCancelacion === 'En proceso' && can.est !== 'En proceso') c.cancel = Object.assign({motivo: can.motivo || '', sust: can.sust || '', fecha: can.fecha || nowLocal()}, can, {est: 'En proceso', limite: can.limite || sumarDiasHabiles(new Date(), 3).toISOString()});
    else if (r.EstatusCancelacion === 'Solicitud rechazada' && can.est === 'En proceso') {
      c.cancel = Object.assign({}, can, {est: 'Solicitud rechazada', resp: nowLocal()});
      bitaLog({fuente: 'cancelacion', sev: 'warn', origen: org, ref: c.uuid, code: 'SOLICITUD_RECHAZADA', diag: 'El SAT reporta que el receptor rechazó la cancelación: el CFDI sigue vigente. Aclara con el cliente o emite una nota de crédito.', action: {kind: 'acuse', id: c.id}});
    } else if (c.estado === 'Cancelado' && !can.difiere) {
      can.difiere = nowLocal();
      bitaLog({fuente: 'sat', sev: 'warn', origen: org, ref: c.uuid, code: 'SAT_DIFIERE', diag: 'Folia lo tiene cancelado pero el SAT todavía lo reporta Vigente. Si la cancelación se hizo hace unos minutos, vuelve a consultar más tarde; si no, revisa el acuse de cancelación con tu PAC.', action: {kind: 'acuse', id: c.id}});
    }
  }
}

const _satVerificarLocal = satVerificar;
satVerificar = async function (c, o = {}) {
  if (!satRealPosible(c)) return _satVerificarLocal(c, o);
  const s = o.real || (await satConsultaReal([c])).get(c.id);
  if (!s || s.error) {
    const msg = (s && s.error) || 'El SAT no respondió.';
    bitaLog({fuente: 'sat', sev: 'warn', origen: `${c.serie || ''}${c.folio || ''}`, ref: c.uuid, code: 'SAT_SIN_RESPUESTA', diag: `No se pudo consultar el estatus en el SAT: ${msg} Se conserva el último estatus conocido.`, action: {kind: 'acuse', id: c.id}});
    return Object.assign({}, c.sat || {Estado: '', CodigoEstatus: '', EsCancelable: '', EstatusCancelacion: '', ValidacionEFOS: '', hijos: [], fuente: SAT_FUENTE_REAL, ts: new Date().toISOString()}, {error: msg});
  }
  const prev = c.sat, r = satCombinar(c, s);
  await satAplicarReal(c, r);
  c.sat = r;
  const pn = satNivel(prev), n = satNivel(r), org = `${c.serie || ''}${c.folio || ''}`;
  if (r.ValidacionEFOS === '100' && (!prev || prev.ValidacionEFOS !== '100')) bitaLog({fuente: 'sat', sev: 'crit', origen: org, ref: c.uuid, code: 'EFOS_69B', diag: 'El SAT responde ValidacionEFOS = 100: el emisor aparece en el listado del art. 69-B del CFF. Revisa el caso con tu contador antes de seguir facturando o deduciendo.', action: {kind: 'acuse', id: c.id}});
  if (n !== pn) {
    if (n === 'nf') bitaLog({fuente: 'sat', sev: 'crit', origen: org, ref: c.uuid, code: 'SAT_NO_ENCONTRADO', diag: `${r.CodigoEstatus} El SAT no encuentra el UUID con esa expresión impresa. Si se timbró hace poco, espera unos minutos; si no, revisa con tu PAC.`, action: {kind: 'acuse', id: c.id}});
    if (n === 'cancel') bitaLog({fuente: 'sat', sev: 'warn', origen: org, ref: c.uuid, code: 'SAT_CANCELADO', diag: `El SAT reporta el CFDI como Cancelado (${r.EstatusCancelacion || 'sin detalle'}). Ya no admite complementos de pago ni notas de crédito.`, action: {kind: 'acuse', id: c.id}});
    if (n === 'proc') bitaLog({fuente: 'sat', sev: 'warn', origen: org, ref: c.uuid, code: 'SAT_EN_PROCESO', diag: 'El SAT reporta la cancelación en proceso: el receptor tiene 3 días hábiles para aceptarla o rechazarla en su Buzón Tributario.', action: {kind: 'acuse', id: c.id}});
  }
  if (!o.noSave) await saveRec('cfdi', c);
  return r;
};

/* Al timbrar en producción, el estatus inicial es un estimado: se dice así hasta consultarlo en el SAT */
const _estimado = rec => { if (rec && rec.sat && satRealPosible(rec)) { rec.sat.fuente = 'Estimado al timbrar (aún no consultado en el SAT)'; rec.sat.real = false; } return rec; };
const _emitirDraftReal = emitirDraft;
emitirDraft = async function (d, o) { const rec = await _emitirDraftReal(d, o); _estimado(rec); await saveRec('cfdi', rec); return rec; };
const _emitirPagoReal = emitirPago;
emitirPago = async function (P, o) { const rec = await _emitirPagoReal(P, o); _estimado(rec); await saveRec('cfdi', rec); return rec; };

/* Cancelación con el PAC: el estado lo decide la respuesta del PAC y luego se confirma en el SAT (no las reglas locales) */
const _doCancelReal = A.doCancel;
A.doCancel = async el => {
  const c = S.cfdis.find(x => x.id === el.dataset.id);
  if (!c || !c.pac || !c.pac.id || c.pac.ambiente !== 'produccion') return _doCancelReal(el);
  const mot = $('#cmot').value, sust = $('#csust') ? $('#csust').value : '', err = $('#cerr');
  if (mot === '01' && !sust) { err.hidden = false; err.textContent = 'Con motivo 01 selecciona el CFDI que lo sustituye.'; return; }
  el.disabled = true; el.textContent = 'Cancelando con el PAC…';
  let r;
  try { r = await pacLlamar('cancelar', {pacId: c.pac.id, motivo: mot, sustituye: sust}); c.pac.cancelacion = {estado: r.estado, fecha: nowLocal()}; }
  catch (e) { err.hidden = false; err.textContent = e.message; el.disabled = false; el.textContent = 'Cancelar CFDI'; return; }
  if (r.estado === 'Cancelado') { c.cancel = {motivo: mot, sust, fecha: nowLocal()}; await aplicarCancelacion(c, 'Cancelado sin aceptación'); }
  else { c.cancel = {motivo: mot, sust, fecha: nowLocal(), est: 'En proceso', limite: sumarDiasHabiles(new Date(), 3).toISOString()}; await saveRec('cfdi', c); }
  el.textContent = 'Confirmando en el SAT…';
  const v = await satVerificar(c); closeModal(); render();
  toast(c.estado === 'Cancelado' ? `CFDI ${c.serie}${c.folio} cancelado (${(c.cancel || {}).est || 'Cancelado'}).${v.error ? ' No se pudo confirmar en el SAT todavía.' : ''}` : `Solicitud de cancelación de ${c.serie}${c.folio} enviada: en proceso hasta que el receptor responda en su Buzón Tributario.${r.mensaje ? ' ' + r.mensaje : ''}`, c.estado === 'Cancelado' ? 'ok' : 'warn');
};

/* Una consulta: avisa si el SAT no respondió */
const _satUnoReal = A.satUno;
A.satUno = async el => {
  const c = S.cfdis.find(x => x.id === el.dataset.id);
  if (!satRealPosible(c)) return _satUnoReal(el);
  el.disabled = true; const t = el.textContent; el.textContent = 'Consultando en el SAT…';
  const r = await satVerificar(c);
  if (el.dataset.modal) openModal(acuseHTML(c), true); else render();
  if (r.error) toast(`${c.serie}${c.folio}: no se pudo consultar el SAT. ${r.error}`, 'bad');
  else toast(`${c.serie}${c.folio} en el SAT: ${r.Estado}${r.EsCancelable ? ' · ' + r.EsCancelable : ''}${r.EstatusCancelacion ? ' · ' + r.EstatusCancelacion : ''}${r.ValidacionEFOS === '100' ? ' · ALERTA EFOS 69-B' : ''}`, satNivel(r) === 'vig' && r.ValidacionEFOS !== '100' ? 'ok' : 'warn');
  if (!el.dataset.modal && el.isConnected) { el.disabled = false; el.textContent = t; }
};

/* Lote: los que se pueden consultar en el SAT van en grupos de 20; los demás, con el simulador */
A.satSync = async el => {
  const rows = comprobantesFiltrados(); if (!rows.length) return; el.disabled = true;
  const reales = rows.filter(satRealPosible), locales = rows.length - reales.length;
  const P = S.satProg = {kind: 'sat', total: rows.length, done: 0, stage: 0, ok: 0, warn: 0, bad: 0, fin: false,
    label: reales.length ? `Consultando en el SAT ${reales.length} comprobantes${locales ? ` (${locales} de demostración o pruebas con el simulador)` : ''}.` : `${SAT_FUENTE}: ${rows.length} comprobantes del filtro actual (ninguno timbrado en producción).`};
  progDraw();
  rows.forEach(c => { c._expr = expresionImpresa(c); }); P.done = rows.length; progDraw();
  P.stage = 1; P.done = 0; progDraw();
  const resp = reales.length ? await satConsultaReal(reales, n => { P.done = n; progDraw(); }) : new Map();
  const res = new Map(); let fallas = 0;
  for (const c of rows) { const r = await satVerificar(c, {noSave: true, real: resp.get(c.id)}); if (r.error) fallas++; res.set(c.id, r); if (!satRealPosible(c)) { P.done++; progDraw(); } }
  P.stage = 2; P.done = 0; progDraw();
  for (const c of rows) {
    const r = res.get(c.id), n = satNivel(r); delete c._expr; await saveRec('cfdi', c);
    if (r.error || n === 'nf' || r.ValidacionEFOS === '100') P.bad++; else if (n === 'proc' || r.EsCancelable === 'No cancelable') P.warn++; else P.ok++;
    P.done++; progDraw(); await tick(4);
  }
  const cuenta = k => rows.filter(c => satNivel(c.sat) === k).length;
  P.fin = true; P.label = `Sincronizado: ${cuenta('vig')} vigentes, ${cuenta('proc')} en proceso, ${cuenta('cancel')} cancelados, ${cuenta('nf')} no encontrados.${reales.length ? ` ${reales.length - fallas} consultados en el SAT.` : ''}${fallas ? ` ${fallas} sin respuesta del SAT (conservan su último estatus).` : ''} Las incidencias quedaron en la bitácora.`;
  render();
};

/* Acuse: con respuesta real del SAT no se muestra el simulador */
const _acuseReal = acuseHTML;
acuseHTML = function (c) {
  const h = _acuseReal(c);
  if (!satRealPosible(c)) return h;
  const real = c.sat && c.sat.real;
  return h.replace(/<div class="card tight"><p class="eyebrow">Simular respuesta del receptor[\s\S]*?<\/div><\/div>/, '')
    .replace(/<fieldset class="simbox">[\s\S]*?<\/fieldset>/, '')
    .replace(/<p class="muted small">El navegador no puede llamar directo al servicio SOAP del SAT;[^<]*<\/p>/, () => `<p class="muted small">${real ? `Respuesta real del SAT: la consulta la hace el servidor de Folia en ${esc(SAT_WS)} con esta expresión impresa.` : 'Aún no hay respuesta del SAT para este comprobante: pulsa «Volver a consultar».'}</p>`)
    .replace('Solicitud SOAP que envía el servidor o el PAC', 'Solicitud SOAP que envía el servidor de Folia');
};
