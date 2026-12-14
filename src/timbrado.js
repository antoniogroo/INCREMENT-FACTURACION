/* ============ TIMBRADO REAL CON PAC (Facturama o Facturapi, según la función de servidor) ============
   La página nunca conoce las credenciales del PAC: habla con la función de servidor "pac" (supabase/functions/pac).
   · Carga del CSD: el .cer se lee aquí para validar RFC, tipo y vigencia ANTES de enviarlo. El .cer, el .key y la
     contraseña viajan una sola vez por HTTPS a la función, que los entrega a la bóveda del PAC. No se guardan en el
     navegador, en el borrador automático ni en la base de datos; los campos se vacían al terminar.
   · Timbrado: el comprobante se arma aquí (mismo cálculo que la vista previa) y la función lo timbra con el CSD del
     emisor guardado en el PAC. Se recibe el XML timbrado y el folio fiscal real.
   · Ambiente: "pruebas" (sandbox del PAC, sin validez) o "produccion" (válido ante el SAT). Lo decide el servidor.
   · Sin función desplegada, con la cuenta de ejemplo o sin CSD cargado, todo sigue en modo demostración. */

const PAC = {estado: null, cargando: null};
const pacCfg = () => (window.FOLIA_CONFIG && window.FOLIA_CONFIG.pac) || null;
const esDemo = () => { try { return !!localStorage.getItem('cfdi26:__demo'); } catch (e) { return false; } };

async function pacLlamar(accion, datos) {
  const c = pacCfg(); if (!c) throw new Error('El timbrado real no está configurado.');
  const t = c.getToken ? await c.getToken() : null; if (!t) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión para timbrar.');
  const sb = window.FOLIA_CONFIG.supabase;
  let r;
  try { r = await fetch(c.endpoint, {method: 'POST', headers: Object.assign({'Content-Type': 'application/json', Authorization: 'Bearer ' + t}, sb && sb.anonKey ? {apikey: sb.anonKey} : {}), body: JSON.stringify(Object.assign({accion}, datos || {}))}); }
  catch (e) { throw Object.assign(new Error('No se pudo conectar con el servidor de timbrado.'), {status: 0}); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || (r.status === 404 ? 'La función de timbrado no está desplegada en Supabase.' : `El servidor de timbrado respondió ${r.status}.`)), {status: r.status});
  return j;
}
async function pacEstado(forzar) {
  if (!pacCfg() || !S.acct || esDemo()) return null;
  if (PAC.estado && !forzar) return PAC.estado;
  if (PAC.cargando && !forzar) return PAC.cargando;
  PAC.cargando = pacLlamar('estado').then(e => { if (!e || !MODO_TXT[e.ambiente] || e.ambiente === 'demo') throw new Error('El servidor de timbrado dio una respuesta inesperada.'); return (PAC.estado = Object.assign({ok: true}, e)); }).catch(e => (PAC.estado = {ok: false, error: e.message, status: e.status})).finally(() => { PAC.cargando = null; });
  return PAC.cargando;
}
const csdDe = rfc => PAC.estado && PAC.estado.ok ? (PAC.estado.csd || []).find(c => c.rfc === String(rfc || '').toUpperCase()) : null;
const modoTimbrado = () => { const em = EM(); return !esDemo() && em && csdDe(em.rfc) ? PAC.estado.ambiente : 'demo'; };
const pacNombre = () => ({facturapi: 'Facturapi', facturama: 'Facturama'})[(PAC.estado || {}).proveedor] || 'el PAC';
/* Texto para las confirmaciones de emisión según el modo real */
const textoModo = () => { if (pacCfg() && !esDemo() && S.acct && !PAC.estado) { pacEstado(); return 'Se timbrará con el PAC si tu emisor tiene CSD cargado (Perfil fiscal → Timbrado ante el SAT).'; } const m = modoTimbrado(); return m === 'produccion' ? `Se timbrará con ${pacNombre()} y tendrá validez ante el SAT. Los timbres se consumen al emitir.` : m === 'pruebas' ? `Se timbrará en el ambiente de pruebas de ${pacNombre()}: sin validez fiscal y sin consumir timbres.` : 'Modo demostración: el folio fiscal se genera localmente y no tiene validez ante el SAT hasta que cargues tu CSD en Perfil fiscal.'; };
/* Con el timbrado configurado, nunca se emite en demostración por accidente: en producción sin CSD, o si el servidor
   de timbrado no responde, se detiene con el motivo (si no, saldrían facturas sin validez mezcladas con las reales). */
function bloqueoSinTimbre() {
  if (!pacCfg() || esDemo() || !S.acct) return '';
  const E = PAC.estado, em = EM();
  if (E && !E.ok) return `No se puede timbrar: ${E.error || 'el servidor de timbrado no responde'} Inténtalo de nuevo en unos minutos; no se emitió nada.`;
  if (E && E.ambiente === 'produccion' && em && !csdDe(em.rfc)) return `Estás en producción y falta cargar el CSD de ${em.rfc} desde esta cuenta. Cárgalo en Configuración → Certificados y timbrado; no se emitió nada.`;
  return '';
}
const MODO_TXT = {demo: ['Demostración', 'sin validez fiscal', 'warn'], pruebas: ['Pruebas del PAC', 'sandbox, sin validez fiscal', 'warn'], produccion: ['Producción', 'válido ante el SAT', 'ok']};

/* ---------- Carga del CSD ---------- */
let CSD_TMP = null;   // solo durante el formulario; se borra al cerrar
function abrirCSD() {
  const em = EM(); if (!em) return;
  CSD_TMP = {cer: null, key: null, info: null};
  openModal(`<header class="mh"><div><h3>Certificado de sello digital (CSD)</h3><p class="hsub">${esc(em.rfc)} · ${esc(em.nombre)}</p></div><button class="x" data-a="csdCerrar" aria-label="Cerrar">${IC.x}</button></header>
  <div class="note small">Usa el <b>CSD</b> (sello digital), no tu e.firma. Tus archivos y la contraseña se envían cifrados <b>directo a la bóveda del PAC</b> (${esc(pacNombre())}) para sellar tus facturas. Folia no los guarda en tu navegador ni en su base de datos, y nadie más puede timbrar con ellos.</div>
  <div class="grid2">
    <div class="fld"><label for="csd_cer">Certificado (.cer)</label><input type="file" id="csd_cer" accept=".cer" data-a2="csdCer"></div>
    <div class="fld"><label for="csd_key">Llave privada (.key)</label><input type="file" id="csd_key" accept=".key" data-a2="csdKey"></div>
    <div class="fld wide"><label for="csd_pass">Contraseña de la llave privada</label><input type="password" id="csd_pass" autocomplete="off" spellcheck="false" maxlength="100"></div>
  </div>
  <div id="csd_info"></div>
  <label class="check"><input type="checkbox" id="csd_ok"> Autorizo que mi CSD se resguarde en el PAC para timbrar los comprobantes que yo emita desde Folia. Puedo revocarlo en el portal del SAT en cualquier momento.</label>
  <p class="ferr" id="csd_err" hidden></p>
  <footer class="mf"><button class="btn ghost" data-a="csdCerrar">Cancelar</button><button class="btn" data-a="csdSubir">Validar y guardar en el PAC</button></footer>`);
}
function limpiarCSD() {
  ['csd_cer', 'csd_key', 'csd_pass'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  if (CSD_TMP) { CSD_TMP.cer = CSD_TMP.key = null; } CSD_TMP = null;
}
const leerB64Archivo = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ko(r.error); r.readAsDataURL(f); });
function csdError(m) { const e = $('#csd_err'); if (e) { e.hidden = !m; e.textContent = m || ''; } }

A2.csdCer = async el => {
  const f = el.files && el.files[0], box = $('#csd_info'); csdError('');
  if (!f || !CSD_TMP) return;
  if (f.size > 10000) { csdError('El .cer pesa demasiado: ¿es el archivo correcto?'); el.value = ''; return; }
  try {
    const info = leerCertificado(new Uint8Array(await f.arrayBuffer())), em = EM(), avisos = [];
    if (info.tipo !== 'CSD') avisos.push(['bad', 'Este certificado es de e.firma (FIEL). Para facturar necesitas el CSD; se tramita en el portal del SAT con tu e.firma.']);
    if (info.rfc !== em.rfc.toUpperCase()) avisos.push(['bad', `El certificado es del RFC ${info.rfc}, pero el emisor activo es ${em.rfc}.`]);
    if (info.hasta && new Date(info.hasta) < new Date()) avisos.push(['warn', `El certificado venció el ${fmtDate(info.hasta)}. En producción no se podrá usar.`]);
    CSD_TMP.info = info; CSD_TMP.cer = f;
    box.innerHTML = `<div class="tw"><table><tbody><tr><th>Titular</th><td>${esc(info.nombre)}</td></tr><tr><th>RFC</th><td class="mono">${esc(info.rfc)}</td></tr><tr><th>Sucursal</th><td>${esc(info.sucursal || '—')}</td></tr><tr><th>No. de certificado</th><td class="mono">${esc(info.noCertificado)}</td></tr><tr><th>Vigencia</th><td>${fmtDate(info.desde)} a ${fmtDate(info.hasta)}</td></tr><tr><th>Tipo</th><td>${info.tipo === 'CSD' ? chip('CSD (sello digital)', 'ok') : chip('e.firma (FIEL)', 'bad')}</td></tr></tbody></table></div>
      ${avisos.map(a => `<div class="alert ${a[0]}"><span>${esc(a[1])}</span></div>`).join('')}`;
  } catch (e) { CSD_TMP.cer = null; CSD_TMP.info = null; box.innerHTML = ''; csdError(e.message); el.value = ''; }
};
A2.csdKey = el => { const f = el.files && el.files[0]; csdError(''); if (!f || !CSD_TMP) return; if (f.size > 10000 || !/\.key$/i.test(f.name)) { csdError('Elige el archivo .key de tu CSD.'); el.value = ''; return; } CSD_TMP.key = f; };
Object.assign(A, {
  csdAbrir: () => abrirCSD(),
  csdCerrar: () => { limpiarCSD(); closeModal(); },
  csdSubir: async el => {
    const T = CSD_TMP, em = EM(), pass = ($('#csd_pass') || {}).value || '';
    if (!T || !T.cer || !T.info) return csdError('Elige tu archivo .cer.');
    if (T.info.tipo !== 'CSD') return csdError('Ese certificado es de e.firma (FIEL), no un CSD.');
    if (T.info.rfc !== em.rfc.toUpperCase()) return csdError(`El certificado es del RFC ${T.info.rfc}, no de ${em.rfc}.`);
    if (!T.key) return csdError('Elige tu archivo .key.');
    if (!pass) return csdError('Escribe la contraseña de la llave privada.');
    if (!$('#csd_ok').checked) return csdError('Marca la autorización para resguardar el CSD en el PAC.');
    el.disabled = true; el.textContent = 'Validando con el PAC…';
    try {
      const [cer, key] = await Promise.all([leerB64Archivo(T.cer), leerB64Archivo(T.key)]);
      const r = await pacLlamar('csd_guardar', {rfc: em.rfc.toUpperCase(), cer, key, password: pass, nombre: em.nombre, regimen: em.regimen, cp: em.cp});
      em.csdNo = r.csd.no_certificado; em.csdVence = String(r.csd.vence || '').slice(0, 10); await saveRec('emisor', em);
      await pacEstado(true); limpiarCSD(); closeModal(); render();
      toast(`CSD de ${em.rfc} guardado en ${pacNombre()} (${MODO_TXT[r.csd.ambiente || 'pruebas'][0]}). Ya puedes timbrar.`, 'ok');
    } catch (e) { csdError(e.message); el.disabled = false; el.textContent = 'Validar y guardar en el PAC'; const p = $('#csd_pass'); if (p) p.value = ''; }
  },
  pacReintentar: async () => { await pacEstado(true); render(); }
});

/* Perfil fiscal: sección de timbrado */
function timbradoHTML() {
  const em = EM(), cfg = pacCfg();
  if (!cfg) return `<section class="block"><h2>Timbrado ante el SAT</h2><p class="muted">Modo demostración: los comprobantes llevan un folio fiscal de prueba sin validez. Para timbrar de verdad se necesita Supabase y la función de timbrado (ver <span class="mono">docs/facturacion-real.md</span>).</p></section>`;
  if (esDemo()) return `<section class="block"><h2>Timbrado ante el SAT</h2><p class="muted">La cuenta de ejemplo solo emite en modo demostración.</p></section>`;
  const E = PAC.estado;
  if (!E) { pacEstado().then(() => { if (S.view === 'perfil') render(); }); return `<section class="block"><h2>Timbrado ante el SAT</h2><p class="muted">Consultando el servidor de timbrado…</p></section>`; }
  if (!E.ok) return `<section class="block"><h2>Timbrado ante el SAT</h2><div class="alert warn"><span>${esc(E.error)} Mientras no se conecte, Folia no emite facturas.</span><button class="link" data-a="pacReintentar">Reintentar</button></div></section>`;
  const c = em && csdDe(em.rfc), lp = typeof listoProduccion === 'function' ? listoProduccion(em) : null;
  const m = lp && lp.tono === 'bad' ? ['Producción', 'falta completar', 'bad'] : MODO_TXT[E.ambiente];
  return `<section class="block"><div class="bh"><h2>Timbrado ante el SAT</h2><span class="chip ${m[2]}">${m[0]} · ${m[1]}</span></div>
  ${c ? `<div class="tw"><table><tbody><tr><th>CSD en ${esc(pacNombre())}</th><td>${chip('Cargado', 'ok')} <span class="mono">${esc(c.no_certificado)}</span></td></tr><tr><th>Titular</th><td>${esc(c.nombre || em.nombre)}</td></tr><tr><th>Vence</th><td>${c.vence ? fmtDate(c.vence) : '—'}</td></tr></tbody></table></div>
    ${typeof orgAvisoHTML === 'function' ? `<div style="margin-top:.6rem">${orgAvisoHTML(em)}</div>` : ''}
    <div class="row wrap" style="margin-top:.6rem"><button class="btn ghost sm" data-a="csdAbrir">Actualizar CSD</button><span class="muted small">Los comprobantes de ${esc(em.rfc)} se timbran con ${esc(pacNombre())}${E.ambiente === 'pruebas' ? ' en su ambiente de pruebas (sin validez fiscal)' : lp && lp.tono === 'bad' ? ' cuando completes lo pendiente' : ' y son válidos ante el SAT'}.</span></div>`
  : `<p>Para emitir facturas válidas carga el <b>certificado de sello digital (CSD)</b> de ${esc(em ? em.rfc : 'tu emisor')}: archivos <span class="mono">.cer</span> y <span class="mono">.key</span> y su contraseña. Se tramita gratis en el portal del SAT con tu e.firma.</p>
    <div class="row wrap" style="margin-top:.6rem"><button class="btn" data-a="csdAbrir">Cargar CSD</button><span class="muted small">${E.ambiente === 'produccion' ? '<b>Estás en producción:</b> hasta que lo cargues desde esta cuenta, Folia no emite facturas.' : 'Mientras no lo cargues, se emite en modo demostración.'}</span></div>`}
  ${E.ambiente === 'produccion' && em ? avisoSinValidez(em) : ''}
  ${E.ambiente === 'pruebas' ? (E.proveedor === 'facturapi' ? '<p class="muted small" style="margin-top:.5rem">En el ambiente de pruebas de Facturapi puedes usar tu CSD real: las facturas no se envían al SAT ni consumen timbres.</p>' : '<p class="muted small" style="margin-top:.5rem">En el ambiente de pruebas solo se aceptan los RFC y CSD de prueba del SAT (por ejemplo EKU9003173C9, contraseña 12345678a).</p>') : ''}</section>`;
}
/* ---------- Antes de la primera factura real: quitar lo emitido en pruebas o en demostración ----------
   No tienen validez fiscal, pero aparecen en Comprobantes, Cobros (y sus recordatorios), reportes y ocupan folios.
   Solo se ofrece en producción. Antes de borrar se descarga un respaldo JSON. Los importados de otro sistema no se tocan. */
const sinValidez = em => S.cfdis.filter(c => c.emisorId === em.id && !c.externo && (!c.pac || c.pac.ambiente !== 'produccion'));
function avisoSinValidez(em) {
  const n = sinValidez(em).length; if (!n) return '';
  return `<div class="alert warn" style="margin-top:.8rem"><span>Tienes ${n} ${n === 1 ? 'comprobante' : 'comprobantes'} de pruebas o de demostración de ${esc(em.rfc)}. No tienen validez fiscal, pero aparecen en Comprobantes, Cobros y reportes, y ocupan folios. Quítalos antes de tu primera factura real.</span><button class="btn sm" data-a="sinValidezQuitar">Quitar ${n === 1 ? 'el comprobante' : `los ${n} comprobantes`}</button></div>`;
}
Object.assign(A, {
  sinValidezQuitar: async () => {
    const em = EM(), lista = em ? sinValidez(em) : []; if (!lista.length) return;
    if (!confirm(`Se quitarán ${lista.length} comprobantes sin validez fiscal (pruebas del PAC y demostración) de ${em.rfc}.\n\nPrimero se descargará un respaldo. Los comprobantes de producción y los importados no se tocan. ¿Continuar?`)) return;
    const blob = new Blob([JSON.stringify({tipo: 'respaldo-sin-validez', generado: nowLocal(), emisor: em.rfc, comprobantes: lista}, null, 1)], {type: 'application/json'});
    const u = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), {href: u, download: `sin_validez_${em.rfc}_${nowLocal().slice(0, 10)}.json`});
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    let n = 0; try { for (const c of lista) { await delRec('cfdi', c.id); n++; } } catch (e) { toast(`Se quitaron ${n} de ${lista.length}. Vuelve a intentarlo para terminar.`, 'warn'); render(); return; }
    toast(`Listo: se quitaron ${n} comprobantes sin validez. Revisa el siguiente folio en Series y folios.`, 'ok'); render();
  },
});
const _perfilPac = VIEWS.perfil;
VIEWS.perfil = () => _perfilPac().replace(/<section class="block"><h2>Timbrado ante el SAT<\/h2>[\s\S]*?<\/section>/, () => timbradoHTML());

/* ---------- Comprobante en el formato del PAC (Facturama, CFDI 4.0) ---------- */
const IMP_NOM = {'001': 'ISR', '002': 'IVA', '003': 'IEPS'};
const conFacturapi = () => (PAC.estado || {}).proveedor === 'facturapi';
const localesDe = d => (d.locales || []).filter(l => l && (num(l.pct) > 0 || isSet(l.importe)));
/* Si el PAC timbró pero el XML no bajó, se pide otra vez. Nunca se vuelve a timbrar: el comprobante ya existe ante el SAT. */
async function conXml(res, origen) {
  if (!res || (!res.uuid && !res.id)) throw new Error(`El servidor de timbrado dio una respuesta incompleta. Antes de reintentar, revisa en el panel de ${pacNombre()} si el comprobante se timbró.`);
  for (let i = 0; i < 3 && !res.xml; i++) {
    try { const r = await pacLlamar('descargar', {pacId: res.id, formato: 'xml'}); res.xml = new TextDecoder().decode(Uint8Array.from(atob(r.archivo || ''), ch => ch.charCodeAt(0))); }
    catch (e) { await new Promise(ok => setTimeout(ok, 1500)); }
  }
  if (!res.xml) {
    const panel = pacNombre() === 'el PAC' ? 'el panel del PAC' : 'el panel de ' + pacNombre();
    bitaLog({fuente: 'timbrado', sev: 'error', origen, ref: res.uuid, code: 'XML_PENDIENTE', diag: `Se timbró con folio fiscal ${res.uuid}, pero no se pudo descargar el XML. No lo vuelvas a timbrar: descárgalo desde ${panel}.`});
    throw new Error(`Se timbró con folio fiscal ${res.uuid}, pero no se pudo descargar el XML. NO lo vuelvas a timbrar: descárgalo desde ${panel}. Quedó registrado en la Bitácora.`);
  }
  return res;
}
function noSoportadoPac(d) {
  if (d.cp && !conFacturapi()) return 'La Carta Porte se timbra desde Folia solo con Facturapi. Con tu PAC actual emítela en su portal.';
  const L = localesDe(d);
  if (L.length && !conFacturapi()) return 'Los impuestos locales se timbran desde Folia solo con Facturapi. Con tu PAC actual emite este comprobante en su portal.';
  if (L.some(l => isSet(l.base) || isSet(l.importe) || !num(l.pct))) return 'Para timbrar, los impuestos locales deben calcularse con su tasa: quita la base o el importe capturados a mano.';
  if (!['I', 'E', 'T'].includes(d.tipo)) return 'Este tipo de comprobante todavía no se timbra con el PAC desde Folia.';
  return '';
}
function aFacturama(d, em) {
  const k = calcDoc(d), r = d.receptor, ext = rfcTipo(r.rfc) === 'EXT';
  const items = d.conceptos.map((c, i) => {
    const l = k.lines[i];
    const taxes = l.tras.map(t => t.factor === 'Exento' ? {Name: 'IVA Exento', Base: r2(t.base), Rate: 0, Total: 0, IsRetention: false}
      : {Name: IMP_NOM[t.imp], Base: r2(t.base), Rate: num(t.tasa), Total: r2(t.importe), IsRetention: false, IsQuota: t.factor === 'Cuota'})
      .concat(l.ret.map(t => ({Name: IMP_NOM[t.imp], Base: r2(t.base), Rate: num(t.tasa), Total: r2(t.importe), IsRetention: true})));
    const total = r2(l.importe - l.desc + l.tras.reduce((a, t) => a + t.importe, 0) - l.ret.reduce((a, t) => a + t.importe, 0));
    const it = {ProductCode: c.clave, Description: descCFDI(c), UnitCode: c.unidad, Unit: (UNIDAD_MAP.get(c.unidad) || '').slice(0, 20) || undefined, Quantity: num(c.cantidad), UnitPrice: num(c.vu), Subtotal: r2(l.importe), TaxObject: c.objeto, Total: total};
    if (c.noIdent) it.IdentificationNumber = c.noIdent;
    if (l.desc > 0) it.Discount = r2(l.desc);
    if (taxes.length) it.Taxes = taxes;
    // Impuestos locales (implocal): el PAC los aplica concepto por concepto sobre su importe menos descuento
    const L = localesDe(d);
    if (L.length && d.tipo !== 'T') it.LocalTaxes = L.map(x => ({Name: x.nombre || 'Impuesto local', Rate: num(x.pct) / 100, Base: r2(l.importe - l.desc), IsRetention: x.tipo === 'Retenido'}));
    return it;
  });
  const o = {CfdiType: d.tipo, Currency: d.moneda, ExpeditionPlace: d.lugarExp, Folio: String(d.folio), Exportation: d.exportacion || '01',
    Issuer: {Rfc: em.rfc.toUpperCase(), Name: em.nombre, FiscalRegime: em.regimen},
    Receiver: {Rfc: r.rfc.toUpperCase(), Name: r.nombre, CfdiUse: r.uso, FiscalRegime: r.regimen, TaxZipCode: r.cp}, Items: items};
  if (d.serie) o.Serie = d.serie;
  if (d.tipo !== 'T') { o.PaymentForm = d.formaPago; o.PaymentMethod = d.metodoPago; }
  if (d.condiciones) o.PaymentConditions = d.condiciones;
  if (d.moneda !== 'MXN' && num(d.tipoCambio) > 0) o.ExchangeRate = num(d.tipoCambio);
  if (ext) { if (r.residencia) o.Receiver.TaxResidence = r.residencia; if (r.numRegId) o.Receiver.TaxRegistrationNumber = r.numRegId; }
  if (d.global && d.global.on) o.GlobalInformation = {Periodicity: d.global.periodicidad, Months: d.global.meses, Year: num(d.global.anio)};
  const uuids = String((d.relacion || {}).uuids || '').split(/[\s,]+/).filter(Boolean);
  if (d.relacion && d.relacion.tipo && uuids.length) o.Relations = {Type: d.relacion.tipo, Cfdis: uuids.map(u => ({Uuid: u.toUpperCase()}))};
  if (d.cp) o.CartaPorte = datosCP(d);
  return o;
}

/* Carta Porte 3.1 como objeto con los nombres del SAT (formato de Facturapi). Se obtiene del MISMO nodo que genera
   xmlCP para la vista previa y la validación, así lo que se revisa es exactamente lo que se timbra. */
const CP_NUM = new Set(['TotalDistRec', 'DistanciaRecorrida', 'PesoBrutoTotal', 'NumTotalMercancias', 'Cantidad', 'PesoEnKg', 'ValorMercancia', 'PesoBrutoVehicular', 'PrimaSeguro', 'PesoNetoTotal']);
function cpAttrs(el) { const o = {}; for (const a of el.attributes) o[a.name] = CP_NUM.has(a.name) ? Number(a.value) : a.value; return o; }
function datosCP(d) {
  const doc = new DOMParser().parseFromString(`<r xmlns:cartaporte31="http://www.sat.gob.mx/CartaPorte31">${xmlCP(d)}</r>`, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('No se pudo preparar la Carta Porte para el PAC.');
  const hijos = (el, n) => [...el.children].filter(x => x.localName === n), uno = (el, n) => hijos(el, n)[0];
  const cp = uno(doc.documentElement, 'CartaPorte'), o = cpAttrs(cp); delete o.Version;
  o.Ubicaciones = hijos(uno(cp, 'Ubicaciones'), 'Ubicacion').map(u => { const x = cpAttrs(u), dom = uno(u, 'Domicilio'); if (dom) x.Domicilio = cpAttrs(dom); return x; });
  const M = uno(cp, 'Mercancias'); o.Mercancias = cpAttrs(M);
  o.Mercancias.Mercancia = hijos(M, 'Mercancia').map(cpAttrs);
  const A = uno(M, 'Autotransporte');
  if (A) {
    const at = cpAttrs(A), iv = uno(A, 'IdentificacionVehicular'), sg = uno(A, 'Seguros'), rm = uno(A, 'Remolques');
    if (iv) at.IdentificacionVehicular = cpAttrs(iv);
    if (sg) at.Seguros = cpAttrs(sg);
    if (rm) at.Remolques = hijos(rm, 'Remolque').map(cpAttrs);
    o.Mercancias.Autotransporte = at;
  }
  const F = uno(cp, 'FiguraTransporte');
  if (F) o.FiguraTransporte = hijos(F, 'TiposFigura').map(t => { const x = cpAttrs(t), pt = hijos(t, 'PartesTransporte'); if (pt.length) x.PartesTransporte = pt.map(cpAttrs); return x; });
  return o;
}
/* Revisa que lo timbrado coincida con lo capturado (RFC, total, UUID) */
function revisarTimbrado(xml, d, uuid) {
  const x = new DOMParser().parseFromString(xml, 'application/xml'), comp = x.getElementsByTagNameNS('*', 'Comprobante')[0], tfd = x.getElementsByTagNameNS('*', 'TimbreFiscalDigital')[0];
  const dif = [];
  if (!comp || !tfd) return ['El PAC no devolvió un XML con timbre fiscal.'];
  if ((tfd.getAttribute('UUID') || '').toUpperCase() !== String(uuid).toUpperCase()) dif.push('El UUID del XML no coincide con la respuesta del PAC.');
  const tot = num(comp.getAttribute('Total')), esperado = calcDoc(d).total;
  const tol = 0.011 + (localesDe(d).length ? 0.01 * d.conceptos.length * localesDe(d).length : 0);   // redondeo por concepto
  if (Math.abs(tot - esperado) > tol) dif.push(`El total timbrado (${money(tot, d.moneda)}) no coincide con el capturado (${money(esperado, d.moneda)}).`);
  if (d.cp) {
    const cp = x.getElementsByTagNameNS('*', 'CartaPorte')[0];
    if (!cp) dif.push('El XML timbrado no trae el complemento Carta Porte.');
    else if (cp.getAttribute('IdCCP') !== d.cp.idccp) dif.push('El IdCCP timbrado no coincide con el capturado.');
  }
  return dif;
}

/* ---------- Emisión: timbra con el PAC cuando el emisor tiene CSD ---------- */
const _emitirPac = emitirDraft;
emitirDraft = async function (d, o = {}) {
  // Solo la cuenta de ejemplo (o.demo) y la reentrada con el timbre ya hecho se saltan el PAC. La carga masiva (o.silent)
  // también se timbra: si no, saldrían folios de demostración mezclados con los reales.
  if (o.timbre || o.demo) return _emitirPac(d, o);
  await pacEstado();
  const modo = modoTimbrado(); if (modo === 'demo') { const b = bloqueoSinTimbre(); if (b) throw new Error(b); return _emitirPac(d, o); }
  const no = noSoportadoPac(d); if (no) throw new Error(no);
  const res = await conXml(await pacLlamar('timbrar', {cfdi: aFacturama(d, EM())}), `Editor · ${d.serie}${d.folio}`);
  const dif = revisarTimbrado(res.xml, d, res.uuid);
  if (dif.length) bitaLog({fuente: 'timbrado', sev: 'warn', origen: `Editor · ${d.serie}${d.folio}`, ref: res.uuid, code: 'DIFERENCIA_PAC', diag: dif.join(' ') + ' Revisa el comprobante y, si es necesario, cancélalo con motivo 01.'});
  const fecha = (res.xml.match(/FechaTimbrado="([^"]+)"/) || [])[1] || res.fecha || nowLocal();
  return _emitirPac(d, Object.assign({}, o, {timbre: {uuid: res.uuid, fecha, xml: res.xml, pac: {id: res.id, ambiente: res.ambiente, proveedor: res.proveedor}}}));
};
/* ---------- Complemento de pagos 2.0 ---------- */
/* Mismo criterio que la Carta Porte: se manda el nodo pago20 que Folia ya arma (y muestra), convertido a objeto con
   los nombres del SAT. La función lo traduce al formato del PAC. */
const PAGO_NUM = new Set(['Monto', 'TipoCambioP', 'EquivalenciaDR', 'NumParcialidad', 'ImpSaldoAnt', 'ImpPagado', 'ImpSaldoInsoluto', 'BaseDR', 'ImporteDR', 'TasaOCuotaDR']);
function datosPagos(xml) {
  const doc = new DOMParser().parseFromString(`<r xmlns:pago20="http://www.sat.gob.mx/Pagos20">${xml}</r>`, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('No se pudo preparar el complemento de pago para el PAC.');
  const at = el => { const o = {}; for (const a of el.attributes) o[a.name] = PAGO_NUM.has(a.name) ? Number(a.value) : a.value; return o; };
  const hijos = (el, n) => [...el.children].filter(x => x.localName === n);
  return [...doc.getElementsByTagNameNS('*', 'Pago')].map(p => Object.assign(at(p), {
    DoctoRelacionado: hijos(p, 'DoctoRelacionado').map(dr => {
      const o = at(dr), imp = hijos(dr, 'ImpuestosDR')[0];
      o.Impuestos = imp ? [...imp.getElementsByTagNameNS('*', 'TrasladoDR')].map(t => Object.assign(at(t), {Retencion: false}))
        .concat([...imp.getElementsByTagNameNS('*', 'RetencionDR')].map(t => Object.assign(at(t), {Retencion: true}))) : [];
      return o;
    }),
  }));
}
function aPagoPac(b, em) {
  const {d} = b, r = d.receptor;
  return {CfdiType: 'P', Serie: d.serie, Folio: String(d.folio), ExpeditionPlace: d.lugarExp, Currency: 'XXX', Exportation: '01',
    Issuer: {Rfc: em.rfc.toUpperCase(), Name: em.nombre, FiscalRegime: em.regimen},
    Receiver: {Rfc: r.rfc.toUpperCase(), Name: r.nombre, CfdiUse: 'CP01', FiscalRegime: r.regimen, TaxZipCode: r.cp},
    Pagos: datosPagos(b.xml)};
}
const _emitirPagoPac = emitirPago;
emitirPago = async function (P, o = {}) {
  await pacEstado();
  if (!o.timbre && modoTimbrado() === 'demo') { const bl = bloqueoSinTimbre(); if (bl) throw new Error(bl); }
  if (o.timbre || modoTimbrado() === 'demo') return _emitirPagoPac(P, o);
  if (!conFacturapi()) throw new Error('El complemento de pagos se timbra desde Folia solo con Facturapi. Con tu PAC actual emítelo en su portal.');
  const b = buildPago(P), em = EM(), amb = PAC.estado.ambiente;
  // Solo se pagan facturas con folio fiscal real del mismo ambiente (o importadas de otro sistema): el SAT rechaza las demás
  const malas = b.sel.filter(({c}) => !c.externo && (!c.pac || c.pac.ambiente !== amb)).map(({c}) => c.serie + c.folio);
  if (malas.length) throw new Error(`${malas.join(', ')} ${malas.length > 1 ? 'se emitieron' : 'se emitió'} ${amb === 'produccion' ? 'sin validez fiscal (demostración o pruebas)' : 'en modo demostración'}: su folio fiscal no existe ante el PAC y no puede llevar complemento de pago.`);
  const res = await conXml(await pacLlamar('timbrar', {cfdi: aPagoPac(b, em)}), `Pagos · ${b.d.serie}${b.d.folio}`);
  const dif = revisarTimbrado(res.xml, b.d, res.uuid);
  const x = new DOMParser().parseFromString(res.xml, 'application/xml'), pg = x.getElementsByTagNameNS('*', 'Pago')[0];
  if (!pg) dif.push('El XML timbrado no trae el complemento de pagos.');
  else if (Math.abs(num(pg.getAttribute('Monto')) - num(P.monto)) > 0.011) dif.push(`El monto timbrado (${money(num(pg.getAttribute('Monto')))}) no coincide con el capturado (${money(num(P.monto))}).`);
  if (dif.length) bitaLog({fuente: 'timbrado', sev: 'warn', origen: `Pagos · ${b.d.serie}${b.d.folio}`, ref: res.uuid, code: 'DIFERENCIA_PAC', diag: dif.join(' ') + ' Revisa el complemento y, si es necesario, cancélalo.'});
  const fecha = (res.xml.match(/FechaTimbrado="([^"]+)"/) || [])[1] || res.fecha || nowLocal();
  return _emitirPagoPac(P, Object.assign({}, o, {built: b, timbre: {uuid: res.uuid, fecha, xml: res.xml, pac: {id: res.id, ambiente: res.ambiente, proveedor: res.proveedor}}}));
};

/* ---------- CFDI de retenciones 2.0 ---------- */
function aRetencionPac(R, em) {
  const rfc = R.rfc.toUpperCase().trim(), cli = S.clientes.find(c => String(c.rfc).toUpperCase() === rfc);
  const regimen = rfc === 'XAXX010101000' ? '616' : R.regimen || (cli && cli.regimen);
  if (!regimen) throw new Error(`Para timbrar la constancia, guarda a ${rfc} en Clientes con su régimen fiscal.`);
  if (R.imps.some(m => !['01', '02', '03', '04'].includes(m.tipo))) throw new Error('Revisa el tipo de pago de cada impuesto retenido (catálogo de Retenciones 2.0).');
  return {Issuer: {Rfc: em.rfc.toUpperCase()}, CveRetenc: R.cve, DescRetenc: R.cve === '25' ? R.desc : '',
    Receptor: {Rfc: rfc, Nombre: R.nombre.toUpperCase().trim(), Regimen: regimen, CodigoPostal: R.cp, Email: (cli && cli.email) || ''},
    Periodo: {MesIni: +R.mesIni, MesFin: +R.mesFin, Ejercicio: +R.ejercicio},
    Totales: {MontoTotOperacion: num(R.montoOp), MontoTotExent: num(R.montoExent), ImpRetenidos: R.imps.map(m => ({BaseRet: num(m.base), Impuesto: m.imp, MontoRet: num(m.monto), TipoPagoRet: m.tipo}))}};
}
if (typeof emitirRet === 'function') {
  const _emitirRetPac = emitirRet;
  emitirRet = async function (R, o = {}) {
    await pacEstado();
    if (!o.timbre && modoTimbrado() === 'demo') { const bl = bloqueoSinTimbre(); if (bl) throw new Error(bl); }
    if (o.timbre || modoTimbrado() === 'demo') return _emitirRetPac(R, o);
    if (!conFacturapi()) throw new Error('La constancia de retenciones se timbra desde Folia solo con Facturapi. Con tu PAC actual emítela en su portal.');
    const res = await conXml(await pacLlamar('retencion', {ret: aRetencionPac(R, EM())}), 'Retenciones');
    const x = new DOMParser().parseFromString(res.xml, 'application/xml'), tfd = x.getElementsByTagNameNS('*', 'TimbreFiscalDigital')[0];
    if (!tfd || (tfd.getAttribute('UUID') || '').toUpperCase() !== String(res.uuid).toUpperCase()) bitaLog({fuente: 'timbrado', sev: 'warn', origen: 'Retenciones', ref: res.uuid, code: 'DIFERENCIA_PAC', diag: 'El XML de la constancia no coincide con la respuesta del PAC.'});
    const fecha = (res.xml.match(/FechaTimbrado="([^"]+)"/) || [])[1] || res.fecha || nowLocal();
    return _emitirRetPac(R, Object.assign({}, o, {timbre: {uuid: res.uuid, fecha, xml: res.xml, pac: {id: res.id, ambiente: res.ambiente, proveedor: res.proveedor}}}));
  };
}

/* Cancelación real: primero el PAC; si acepta, se actualiza el estado local */
const _doCancelPac = A.doCancel;
A.doCancel = async el => {
  const c = S.cfdis.find(x => x.id === el.dataset.id);
  if (!c || !c.pac || !c.pac.id) return _doCancelPac(el);
  const mot = $('#cmot').value, sust = $('#csust') ? $('#csust').value : '', err = $('#cerr');
  if (mot === '01' && !sust) { err.hidden = false; err.textContent = 'Con motivo 01 selecciona el CFDI que lo sustituye.'; return; }
  el.disabled = true; el.textContent = 'Cancelando con el PAC…';
  try { const r = await pacLlamar('cancelar', {pacId: c.pac.id, motivo: mot, sustituye: sust}); c.pac.cancelacion = {estado: r.estado, fecha: nowLocal()}; if (r.mensaje) toast(r.mensaje, 'warn'); }
  catch (e) { err.hidden = false; err.textContent = e.message; el.disabled = false; el.textContent = 'Cancelar CFDI'; return; }
  el.disabled = false; return _doCancelPac(el);
};

/* Indicador del modo de timbrado en el editor */
const _updSidePac = updateSide;
updateSide = function () {
  _updSidePac();
  const b = $('#side .sidebtns'); if (!b || b.querySelector('.modotimbre')) return;
  if (pacCfg() && !PAC.estado && !esDemo()) pacEstado().then(() => { if (['factura', 'cartaporte'].includes(S.view)) updateSide(); });
  const m = modoTimbrado(), t = MODO_TXT[m], no = m !== 'demo' && S.draft ? noSoportadoPac(S.draft) : '';
  const bl = m === 'demo' ? bloqueoSinTimbre() : '', lp = typeof listoProduccion === 'function' ? listoProduccion(EM()) : null;
  const aviso = bl || no || (lp && lp.tono === 'bad' ? lp.texto + '. Facturapi rechazará el timbrado hasta completarlo.' : '');
  const chipTxt = bl ? ['No se puede timbrar', '', 'bad'] : t;
  b.insertAdjacentHTML('afterbegin', `<p class="modotimbre small"><span class="chip ${chipTxt[2]}">Timbrado: ${chipTxt[0]}</span> <span class="muted">${chipTxt[1]}</span>${aviso ? `<br><span style="color:var(--${bl || (lp && lp.tono === 'bad') ? 'bad' : 'warn'})">${esc(aviso)}</span>` : ''}</p>`);
};
/* Al cambiar de cuenta se olvida el estado del PAC */
const _logoutPac = logout;
logout = function () { PAC.estado = null; PAC.cargando = null; limpiarCSD(); return _logoutPac.apply(this, arguments); };

/* En el ambiente de pruebas el PAC acepta los CSD de prueba del SAT aunque estén vencidos: ahí es aviso, no bloqueo */
const _validarPac = validar;
validar = function (d, em) {
  const v = _validarPac(d, em);
  if (modoTimbrado() === 'pruebas') { const i = v.E.findIndex(e => /CSD está vencido/.test(e.m)); if (i >= 0) { const [e] = v.E.splice(i, 1); v.W.push(Object.assign({}, e, {m: e.m + ' (ambiente de pruebas: se permite).'})); } }
  return v;
};

/* ---------- Archivos originales del PAC (XML, PDF del PAC y acuse de cancelación) ---------- */
/* El PDF de Folia se genera aquí a partir del XML timbrado (con tu logo y colores). Estos botones bajan, además, los
   archivos tal como los guarda el PAC: útil para comprobar el original o si se perdió la copia local. */
function archivosPacHTML(c) {
  if (!c.pac || !c.pac.id || esDemo() || !pacCfg()) return '';
  const nom = ({facturapi: 'Facturapi', facturama: 'Facturama'})[c.pac.proveedor] || 'el PAC';
  const cancelado = c.estado === 'Cancelado' || (c.pac.cancelacion && c.pac.cancelacion.estado);
  const acuse = cancelado && !String(c.pac.id).startsWith('ret:');
  return `<div class="row wrap small" style="margin:.4rem 0 0;gap:.4rem;align-items:center"><span class="muted">Archivos en ${esc(nom)}${c.pac.ambiente === 'pruebas' ? ' (pruebas)' : ''}:</span>
    <button class="btn sm ghost" data-a="pacArchivo" data-id="${c.id}" data-f="xml">XML original</button>
    <button class="btn sm ghost" data-a="pacArchivo" data-id="${c.id}" data-f="pdf">PDF del PAC</button>
    ${acuse ? `<button class="btn sm ghost" data-a="pacArchivo" data-id="${c.id}" data-f="acuse_xml">Acuse de cancelación (XML)</button><button class="btn sm ghost" data-a="pacArchivo" data-id="${c.id}" data-f="acuse_pdf">Acuse (PDF)</button>` : ''}</div>`;
}
A.pacArchivo = async el => {
  const c = S.cfdis.find(x => x.id === el.dataset.id); if (!c || !c.pac) return;
  const f = el.dataset.f, txt = el.textContent; el.disabled = true; el.textContent = 'Descargando…';
  try {
    const r = await pacLlamar('descargar', {pacId: c.pac.id, formato: f});
    const bytes = Uint8Array.from(atob(r.archivo || ''), ch => ch.charCodeAt(0));
    if (!bytes.length) throw new Error('El PAC entregó un archivo vacío.');
    const ext = f.endsWith('pdf') ? 'pdf' : 'xml', nombre = pdfName(c) + (f.startsWith('acuse') ? '_acuse_cancelacion' : f === 'pdf' ? '_pac' : '') + '.' + ext;
    // El XML original del PAC debe ser el mismo folio fiscal que la copia de Folia
    if (f === 'xml') { const u = (new TextDecoder().decode(bytes).match(/UUID="([^"]+)"/) || [])[1]; if (u && u.toUpperCase() !== String(c.uuid).toUpperCase()) throw new Error('El XML del PAC no corresponde a este folio fiscal.'); }
    await ofrecerArchivo(nombre, new Blob([bytes], {type: r.mime || (ext === 'pdf' ? 'application/pdf' : 'application/xml')}));
  } catch (e) { toast(e.message, 'bad'); }
  el.disabled = false; el.textContent = txt;
};
