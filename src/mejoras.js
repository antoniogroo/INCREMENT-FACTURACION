/* ============ MEJORAS INSPIRADAS EN OTROS PROGRAMAS (ver docs/investigacion.md) ============
   1. Facturas recurrentes        4. Validación del RFC (dígito verificador + gancho opcional al SAT/PAC)
   2. Recordatorios de cobro      5. Borrador de factura escrito en lenguaje natural (IA o lector local)
   3. Enviar por correo/WhatsApp  6. Portal de autofacturación (requiere el servidor FastAPI) */

const hoyISO = () => nowLocal().slice(0, 10);
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const copiar = async t => { try { await navigator.clipboard.writeText(t); toast('Copiado.', 'ok'); } catch (e) { toast('No se pudo copiar; selecciona el texto y cópialo a mano.', 'warn'); } };
const apiCfg = () => (window.FOLIA_CONFIG && window.FOLIA_CONFIG.api) || null;
async function apiFetch(ruta, opt = {}) {
  const api = apiCfg(); if (!api) throw new Error('Sin servidor configurado.');
  const headers = Object.assign({'Content-Type': 'application/json'}, api.headers ? await api.headers() : {});
  const r = await fetch(api.baseUrl + ruta, Object.assign({}, opt, {headers}));
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || 'El servidor respondió ' + r.status + '.');
  return j;
}

/* ---------- 1. Facturas recurrentes ---------- */
COLL.recurrente = 'recurrentes'; S.recurrentes = [];
const FRECUENCIAS = [['semanal', 'Cada semana'], ['quincenal', 'Cada quincena'], ['mensual', 'Cada mes'], ['bimestral', 'Cada dos meses'], ['trimestral', 'Cada tres meses'], ['anual', 'Cada año']];
function sumarFrecuencia(f, fr) {
  const d = new Date(f + 'T12:00');
  if (fr === 'semanal') d.setDate(d.getDate() + 7);
  else if (fr === 'quincenal') d.setDate(d.getDate() + 15);
  else {
    const m = {mensual: 1, bimestral: 2, trimestral: 3, anual: 12}[fr] || 1, dia = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + m); d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return nowLocal(d).slice(0, 10);
}
const recMias = () => { const em = EM(); return em ? S.recurrentes.filter(r => r.emisorId === em.id) : []; };
const recPendientes = () => recMias().filter(r => r.activa !== false && r.proxima && diasEntre(hoyISO(), r.proxima) <= 3).sort((a, b) => a.proxima.localeCompare(b.proxima));
function draftDesdePlantilla(base) {
  const d = clone(base), em = EM();
  d.folio = String((em.folios || {})[d.tipo] || 1); d.relacion = {tipo: '', uuids: ''}; delete d.sustituye; delete d.fecha;
  if (d.cp) { d.cp.idccp = idCCP(); d.cp.ubic.forEach(u => u.fecha = ''); }
  return d;
}

VIEWS.recurrentes = () => {
  const rs = recMias().sort((a, b) => (a.proxima || '').localeCompare(b.proxima || ''));
  return `<header class="ph"><div><h1>Facturas recurrentes</h1><p class="hsub">Cobros que se repiten</p></div></header>
  <p class="muted" style="max-width:62ch;margin-bottom:1rem">Rentas, igualas, mensualidades… Abre una factura en <b>Comprobantes</b> y pulsa <b>Hacer recurrente</b>. El día que toque, aparecerá en Inicio lista para emitir.</p>
  ${rs.length ? `<div class="tw"><table><thead><tr><th>Nombre</th><th>Cliente</th><th>Frecuencia</th><th>Próxima</th><th class="n">Total</th><th></th></tr></thead><tbody>
  ${rs.map(r => `<tr><td><b>${esc(r.nombre)}</b>${r.activa === false ? ' ' + chip('En pausa') : ''}</td><td>${esc(r.cliente)}</td><td>${esc(lbl(FRECUENCIAS, r.frecuencia))}</td><td>${fmtDate(r.proxima)}</td><td class="n">${money(r.total, r.draft.moneda)}</td>
  <td class="acts"><button class="btn sm" data-a="recPreparar" data-id="${r.id}">Preparar factura</button><button class="btn sm ghost" data-a="recEditar" data-id="${r.id}">Editar</button><button class="btn sm ghost" data-a="recPausa" data-id="${r.id}">${r.activa === false ? 'Reanudar' : 'Pausar'}</button><button class="btn sm ghost" data-a="recBorrar" data-id="${r.id}">Eliminar</button></td></tr>`).join('')}
  </tbody></table></div>` : '<p class="empty">Aún no tienes facturas recurrentes.</p>'}`;
};
function recForm(r) {
  openForm(r.id ? 'Editar factura recurrente' : 'Hacer recurrente', [
    {k: 'nombre', l: 'Nombre', req: 1, wide: 1, ph: 'ej. Renta oficina centro'},
    {k: 'frecuencia', l: 'Frecuencia', t: 'select', o: FRECUENCIAS, code: false, req: 1},
    {k: 'proxima', l: 'Próxima factura', t: 'date', req: 1}
  ], r, async o => { await saveRec('recurrente', o); toast('Factura recurrente guardada. Te avisaremos en Inicio.', 'ok'); });
}

/* ---------- 2 y 3. Recordatorios de cobro y envío ---------- */
function vencimiento(c) {
  const cli = S.clientes.find(x => x.rfc === (c.receptor.rfc || '').toUpperCase());
  const dias = num(cli && cli.credito) || 30;
  const d = new Date(c.fecha.slice(0, 10) + 'T12:00'); d.setDate(d.getDate() + dias);
  return {fecha: nowLocal(d).slice(0, 10), dias, email: (cli && cli.email) || ''};
}
const cobrosVencidos = () => { const em = EM(); return S.cfdis.filter(c => c.emisorId === em.id && c.estado !== 'Cancelado' && c.tipo === 'I' && c.metodo === 'PPD' && c.saldo > 0.009)
  .map(c => Object.assign({c}, vencimiento(c))).filter(x => x.fecha < hoyISO()).sort((a, b) => a.fecha.localeCompare(b.fecha)); };
function textoCobro(c) {
  const em = EM();
  return `Hola, ${c.receptor.nombre}. Te recordamos que la factura ${c.serie}${c.folio} del ${fmtDate(c.fecha)} tiene un saldo pendiente de ${money(c.saldo, c.moneda)} (total ${money(c.total, c.moneda)}). Si ya realizaste el pago, compártenos el comprobante para emitir tu complemento de pago. Gracias.\n${em.nombre}`;
}
function textoEnvio(c) {
  const em = EM();
  return `Hola, ${c.receptor.nombre}. Te comparto la factura ${c.serie}${c.folio} por ${money(c.total, c.moneda)}.\nFolio fiscal (UUID): ${c.uuid}\nAdjunto el PDF y el XML.\n${em.nombre}`;
}
function modalMensaje(titulo, texto, email, asunto) {
  openModal(`<header class="mh"><h3>${esc(titulo)}</h3><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
  <div class="fld"><label for="msgtxt">Mensaje (puedes editarlo)</label><textarea id="msgtxt" rows="7">${esc(texto)}</textarea></div>
  <div class="fld"><label for="msgmail">Correo del cliente</label><input id="msgmail" type="email" value="${esc(email || '')}" placeholder="cliente@correo.com"></div>
  <p class="muted small">WhatsApp y el correo se abren con el texto listo. Los archivos no se adjuntan solos: descarga el PDF y el XML desde el comprobante.</p>
  <footer class="mf"><button class="btn ghost" data-a="msgCopiar">Copiar</button><button class="btn ghost" data-a="msgWA">WhatsApp</button><button class="btn" data-a="msgMail" data-asunto="${esc(asunto)}">Correo</button></footer>`);
}

const _verCFDIMej = verCFDI;
verCFDI = function (id, tab = 'res') {
  _verCFDIMej(id, tab); const c = S.cfdis.find(x => x.id === id); if (!c || c.estado === 'Cancelado') return;
  const f = $('#modal .mf'); if (!f) return;
  let b = `<button class="btn ghost" data-a="enviarCFDI" data-id="${c.id}">Enviar al cliente</button>`;
  if (c.tipo === 'I' && c.metodo === 'PPD' && c.saldo > 0.009) b += `<button class="btn ghost" data-a="recordarCobro" data-id="${c.id}">Recordar cobro</button>`;
  if (['I', 'E'].includes(c.tipo) && c.draft && !c.cp) b += `<button class="btn ghost" data-a="hacerRecurrente" data-id="${c.id}">Hacer recurrente</button>`;
  f.insertAdjacentHTML('afterbegin', b);
};

/* ---------- 4. Validación del RFC ---------- */
const RFC_VALORES = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ';
function rfcDigito(rfc) {
  rfc = String(rfc || '').toUpperCase(); if (![12, 13].includes(rfc.length)) return null;
  const b = (rfc.length === 12 ? ' ' : '') + rfc.slice(0, -1); let s = 0;
  for (let i = 0; i < 12; i++) { const v = RFC_VALORES.indexOf(b[i]); if (v < 0) return null; s += v * (13 - i); }
  const r = 11 - (s % 11); return r === 11 ? '0' : r === 10 ? 'A' : String(r);
}
const rfcDigitoOk = rfc => { const t = rfcTipo(rfc); if (t !== 'F' && t !== 'M') return true; const d = rfcDigito(rfc); return d === null || d === rfc.toUpperCase().slice(-1); };
const _validarMej = validar;
validar = function (d, em) {
  const v = _validarMej(d, em);
  if (d && d.receptor && d.receptor.rfc && !rfcDigitoOk(d.receptor.rfc)) v.W.push({m: `El último carácter del RFC ${d.receptor.rfc.toUpperCase()} (dígito verificador) no coincide. Puede ser un error de captura: compáralo con la constancia de situación fiscal del cliente.`, ley: 'Algoritmo del dígito verificador del RFC', attr: 'Rfc'});
  if (d && d.receptor && S.rfcSat && S.rfcSat.rfc === (d.receptor.rfc || '').toUpperCase() && S.rfcSat.ok === false) v.W.push({m: 'Según la consulta al SAT: ' + S.rfcSat.mensaje, ley: 'Lista de RFC inscritos no cancelados', attr: 'Rfc'});
  return v;
};
const _checkRecMej = checkRec;
checkRec = function (coll, o) {
  const r = _checkRecMej(coll, o);
  if (!r && coll === 'cliente' && o.rfc && !rfcDigitoOk(o.rfc)) toast(`Ojo: el dígito verificador del RFC ${o.rfc} no coincide. Revisa que esté bien escrito.`, 'warn');
  return r;
};
/* Consulta opcional al SAT o a tu PAC: define FOLIA_CONFIG.validarRFC(rfc, nombre, cp) → {ok, mensaje} */
async function consultarRFC(R) {
  const fn = window.FOLIA_CONFIG && window.FOLIA_CONFIG.validarRFC; if (!fn) return;
  try { const r = await fn(R.rfc.toUpperCase(), R.nombre, R.cp); S.rfcSat = {rfc: R.rfc.toUpperCase(), ok: !!r.ok, mensaje: r.mensaje || ''}; toast(r.ok ? 'RFC válido en el SAT.' : 'El SAT no reconoce estos datos: ' + (r.mensaje || ''), r.ok ? 'ok' : 'warn'); }
  catch (e) { toast('No se pudo consultar el RFC: ' + (e.message || e), 'warn'); }
  if (S.view === 'factura' || S.view === 'cartaporte') render();
}

/* ---------- 5. Borrador desde texto ---------- */
const BORRADOR_ESQUEMA = {type: 'object', additionalProperties: false, required: ['cliente', 'conceptos', 'metodoPago', 'formaPago', 'nota'], properties: {
  cliente: {type: 'string', description: 'Nombre o RFC del cliente tal como lo escribió la persona; vacío si no lo dijo'},
  conceptos: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['descripcion', 'cantidad', 'precioUnitario'], properties: {
    descripcion: {type: 'string'}, cantidad: {type: 'number'}, precioUnitario: {type: 'number', description: 'Precio por unidad sin IVA; 0 si no lo dijo'}}}},
  metodoPago: {type: 'string', enum: ['PUE', 'PPD', '']}, formaPago: {type: 'string', description: 'Clave c_FormaPago de dos dígitos (01 efectivo, 03 transferencia, 04 tarjeta de crédito, 28 tarjeta de débito, 99 por definir) o vacío'},
  nota: {type: 'string', description: 'Aclaración breve para la persona si algo no quedó claro; vacío si todo está claro'}}};
const BORRADOR_PROMPT = 'Convierte la descripción de una factura mexicana (CFDI 4.0) en datos estructurados. Si el precio incluye IVA ("con IVA", "IVA incluido"), divídelo entre 1.16. "A crédito", "me paga después" o "en parcialidades" es PPD con forma 99; "ya me pagó" o "de contado" es PUE. No inventes datos que no estén en el texto.';

function borradorLocal(t) {
  const txt = t.replace(/\s+/g, ' ').trim(), n = s => num(String(s).replace(/[$,\s]/g, ''));
  const conceptos = [];
  const re = /(\d+(?:[.,]\d+)?)\s+(.+?)\s+(?:a|de|por|en|x)\s+\$?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*(?:pesos|mxn))?(?=$|[.;]|\s+y\s|\s*,)/gi; let m;
  while ((m = re.exec(txt))) conceptos.push({descripcion: m[2].replace(/^(de|del)\s+/i, ''), cantidad: n(m[1].replace(',', '.')), precioUnitario: n(m[3])});
  if (!conceptos.length) { const p = txt.match(/\$\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:pesos|mxn)/i); conceptos.push({descripcion: '', cantidad: 1, precioUnitario: p ? n(p[1] || p[2]) : 0}); }
  if (/iva incluido|con iva/i.test(txt)) conceptos.forEach(c => { c.precioUnitario = r2(c.precioUnitario / 1.16); });
  const cm = txt.match(/\b(?:a|para)\s+([A-ZÁÉÍÓÚÑ0-9][^,.;]*?)(?=\s+\d|\s*[,.;]|$)/);
  return {cliente: cm ? cm[1] : '', conceptos, metodoPago: /cr[eé]dito|parcialidad|despu[eé]s/i.test(txt) ? 'PPD' : /pag[oó]|contado/i.test(txt) ? 'PUE' : '', formaPago: /efectivo/i.test(txt) ? '01' : /tarjeta/i.test(txt) ? '04' : /transfer/i.test(txt) ? '03' : '', nota: ''};
}
async function borradorIA(texto) {
  const motor = await ayudaMotor();
  if (motor === 'servidor') {
    const cfg = window.FOLIA_CONFIG, api = cfg.api;
    const headers = Object.assign({'Content-Type': 'application/json'}, api && api.headers ? await api.headers() : {});
    const r = await fetch(cfg.ia.endpoint.replace(/\/chat$/, '/borrador'), {method: 'POST', headers, body: JSON.stringify({texto})});
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.detail || 'El asistente no respondió.');
    return Object.assign(j, {_motor: 'IA'});
  }
  if (motor === 'claude') {
    const v = await AYUDA.sample.json(`${BORRADOR_PROMPT}\nResponde SOLO con un objeto JSON que cumpla este esquema: ${JSON.stringify(BORRADOR_ESQUEMA)}\n\nTexto: ${texto}`);
    return Object.assign(v, {_motor: 'IA'});
  }
  return Object.assign(borradorLocal(texto), {_motor: 'local'});
}
const normTxt = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9& ]/g, ' ').replace(/\s+/g, ' ').trim();
function buscarCliente(q) {
  const t = normTxt(q); if (!t) return null;
  const exact = S.clientes.find(c => c.rfc === q.toUpperCase().trim()); if (exact) return exact;
  const pal = t.split(' ').filter(w => w.length > 2);
  let mejor = null, pts = 0;
  for (const c of S.clientes) { const n = normTxt(c.nombre), p = pal.filter(w => n.includes(w)).length; if (p > pts) { mejor = c; pts = p; } }
  return mejor;
}
function buscarProducto(desc) {
  const pal = normTxt(desc).split(' ').filter(w => w.length > 3); if (!pal.length) return null;
  let mejor = null, pts = 0;
  for (const p of S.productos) { const n = normTxt(p.descripcion), k = pal.filter(w => n.includes(w)).length; if (k > pts) { mejor = p; pts = k; } }
  return pts ? mejor : null;
}
function aplicarBorrador(b) {
  const d = newDraft('I'), avisos = [];
  const cli = buscarCliente(b.cliente);
  if (cli) { Object.assign(d.receptor, {rfc: cli.rfc, nombre: cli.nombre, regimen: cli.regimen, cp: cli.cp, uso: cli.uso || d.receptor.uso}); if (cli.preset) applyPreset(d, cli.preset); }
  else if (b.cliente) avisos.push(`No encontré a "${b.cliente}" en tus clientes: captura sus datos.`);
  const cs = (b.conceptos || []).filter(c => c.descripcion || c.precioUnitario);
  if (cs.length) d.conceptos = cs.map(c => { const p = buscarProducto(c.descripcion), k = newConcepto(p); k.cantidad = String(c.cantidad || 1); if (c.descripcion && !p) k.descripcion = c.descripcion; if (c.precioUnitario) k.vu = String(r2(c.precioUnitario)); if (!p) avisos.push(`Falta la clave SAT de "${c.descripcion || 'concepto'}".`); return k; });
  if (cli && cli.preset) applyPreset(d, cli.preset);
  if (b.metodoPago === 'PPD') { d.metodoPago = 'PPD'; d.formaPago = '99'; } else if (b.metodoPago === 'PUE') d.metodoPago = 'PUE';
  if (/^\d{2}$/.test(b.formaPago || '') && d.metodoPago !== 'PPD') d.formaPago = b.formaPago;
  if (b.nota) avisos.unshift(b.nota);
  S.draft = d; S.view = 'factura'; render(); window.scrollTo(0, 0);
  toast((b._motor === 'IA' ? 'Borrador creado con IA.' : 'Borrador creado.') + (avisos.length ? ' ' + avisos.slice(0, 2).join(' ') : ' Revisa los datos antes de emitir.'), avisos.length ? 'warn' : 'ok');
}

/* ---------- 6. Portal de autofacturación ---------- */
S.solicitudes = null; S.portal = null;
let portalCarga = 0;
/* Un portal por empresa: el enlace, el nombre y las solicitudes son de la empresa activa (?emisor=) */
const portalQ = () => '?emisor=' + encodeURIComponent((EM() || {}).id || '');
async function cargarSolicitudes(forzar) {
  if (!apiCfg() || !S.acct || !EM()) return;
  const emId = EM().id; if (S.portalEm !== emId) { S.portalEm = emId; S.portal = null; S.solicitudes = null; S.portalErr = ''; forzar = true; }
  if (!forzar && Date.now() - portalCarga < 60e3) return; portalCarga = Date.now();
  try {
    const [p, l] = await Promise.all([apiFetch('/portal' + portalQ()), apiFetch('/portal/solicitudes' + portalQ())]);
    if (S.portalEm !== emId) return;   // cambiaron de empresa mientras cargaba
    const antes = JSON.stringify([S.portal, S.solicitudes]); S.portal = p; S.solicitudes = l;
    if (JSON.stringify([S.portal, S.solicitudes]) !== antes && ['inicio', 'autofactura'].includes(S.view) && $('#modal').hidden) render();
  } catch (e) { S.portalErr = e.message; }
}
const portalLink = codigo => new URL('autofactura.html?c=' + encodeURIComponent(codigo), location.href).href;
VIEWS.autofactura = () => {
  const head = `<header class="ph"><div><h1>Autofacturación</h1><p class="hsub">Tus clientes piden su factura</p></div></header>`;
  if (!apiCfg()) return head + `<div class="note" style="max-width:64ch">Comparte un enlace para que tus clientes de mostrador o de tienda en línea capturen sus datos fiscales y su número de ticket. Tú recibes la solicitud aquí y emites con un clic.<br><br>Necesita el servidor: configura la <b>Opción B</b> (FastAPI) en <code>folia.config.js</code>.</div>`;
  cargarSolicitudes();
  const ls = S.solicitudes || [], P = S.portal;
  const emN = esc((EM() || {}).nombre || '');
  return head + `<section class="card" style="max-width:52rem"><h2>Tu enlace${S.emisores.length > 1 ? ' · ' + emN : ''}</h2>${S.emisores.length > 1 ? '<p class="muted small">Cada empresa tiene su propio enlace y recibe solo sus solicitudes.</p>' : ''}
  ${P && P.codigo ? `<p class="muted small">Compártelo en tus tickets, tu sitio web o por WhatsApp.</p><div class="inline"><input readonly value="${esc(portalLink(P.codigo))}" class="mono" id="plink"><button class="btn ghost" data-a="portalCopiar">Copiar</button></div>
  <p class="small"><button class="link" data-a="portalActivar">Cambiar el nombre que ven tus clientes</button> · Se muestra como: <b>${esc(P.nombre)}</b></p>`
  : P && P.heredado ? `<p>Tienes un enlace creado antes de separar la información por empresa, que se muestra como <b>${esc(P.heredado.nombre)}</b>. ¿Es de ${emN}?</p>
  <div class="row wrap"><button class="btn" data-a="portalAdoptar">Sí, usarlo para ${emN}</button><button class="btn ghost" data-a="portalActivar">No, crear uno nuevo</button></div><p class="muted small">Al usarlo se conserva el mismo enlace y sus solicitudes pendientes pasan a ${emN}.</p>`
  : `<p class="muted">Aún no tienes portal${S.emisores.length > 1 ? ' para esta empresa' : ''}. Al activarlo se crea un enlace público con el nombre de tu empresa.</p><button class="btn" data-a="portalActivar">Activar portal</button>`}</section>
  <section class="block"><div class="bh"><h2>Solicitudes pendientes</h2><button class="link" data-a="portalRefrescar">Actualizar</button></div>
  ${S.portalErr && !S.solicitudes ? `<p class="ferr">${esc(S.portalErr)}</p>` : ''}
  ${ls.length ? `<div class="tw"><table><thead><tr><th>Recibida</th><th>Cliente</th><th>Ticket</th><th class="n">Total</th><th></th></tr></thead><tbody>
  ${ls.map(s => `<tr><td>${fmtDate(s.creada)}</td><td><b>${esc(s.nombre)}</b><br><span class="mono small">${esc(s.rfc)}</span>${s.email ? `<br><small class="muted">${esc(s.email)}</small>` : ''}</td><td class="mono">${esc(s.ticket)}</td><td class="n">${money(s.total)}</td>
  <td class="acts"><button class="btn sm" data-a="solFacturar" data-id="${s.id}">Crear factura</button><button class="btn sm ghost" data-a="solDescartar" data-id="${s.id}">Descartar</button></td></tr>`).join('')}</tbody></table></div>`
  : `<p class="empty">${S.solicitudes ? 'No hay solicitudes pendientes.' : 'Cargando…'}</p>`}</section>`;
};

/* ---------- Inicio ---------- */
const _inicioMej = VIEWS.inicio;
VIEWS.inicio = () => {
  let h = _inicioMej(); const em = EM(); if (!em) return h;
  cargarSolicitudes();
  const ven = cobrosVencidos(), recs = recPendientes(), sol = (S.solicitudes || []).length, extra = [];
  extra.push(`<section class="block"><h2>Crear una factura escribiéndola</h2><div class="card tight"><div class="row wrap"><textarea id="bortxt" class="grow" rows="2" placeholder="ej. Factura a Xenon Industrial 3 horas de consultoría a 1,200 pesos, transferencia"></textarea><button class="btn" data-a="borrador">Crear borrador</button></div><p class="muted small">Se arma un borrador con tus clientes y productos guardados; lo revisas antes de emitir.</p></div></section>`);
  if (sol) extra.push(`<section class="alerts"><div class="alert info"><span>Tienes ${sol} ${sol === 1 ? 'solicitud' : 'solicitudes'} de factura de tus clientes.</span><button class="link" data-a="go" data-v="autofactura">Ver</button></div></section>`);
  if (recs.length) extra.push(`<section class="block"><div class="bh"><h2>Facturas recurrentes por emitir</h2><button class="link" data-a="go" data-v="recurrentes">Ver todas</button></div><div class="tw"><table><tbody>
    ${recs.map(r => `<tr><td><b>${esc(r.nombre)}</b><br><small class="muted">${esc(r.cliente)}</small></td><td>${r.proxima < hoyISO() ? chip('Atrasada ' + diasEntre(r.proxima, hoyISO()) + ' d', 'bad') : r.proxima === hoyISO() ? chip('Hoy', 'warn') : chip(fmtDate(r.proxima))}</td><td class="n">${money(r.total, r.draft.moneda)}</td><td class="acts"><button class="btn sm" data-a="recPreparar" data-id="${r.id}">Preparar factura</button></td></tr>`).join('')}</tbody></table></div></section>`);
  if (ven.length) extra.push(`<section class="block"><div class="bh"><h2>Cobros vencidos</h2><span class="muted small">Según los días de crédito de cada cliente (30 si no tiene)</span></div><div class="tw"><table><tbody>
    ${ven.slice(0, 8).map(x => `<tr><td class="mono">${esc(x.c.serie)}${esc(x.c.folio)}</td><td>${esc(x.c.receptor.nombre)}</td><td>${chip('Venció hace ' + diasEntre(x.fecha, hoyISO()) + ' d', 'bad')}</td><td class="n"><b>${money(x.c.saldo, x.c.moneda)}</b></td><td class="acts"><button class="btn sm ghost" data-a="recordarCobro" data-id="${x.c.id}">Recordar</button></td></tr>`).join('')}</tbody></table></div></section>`);
  const ancla = '<section class="block"><h2>¿Qué necesitas hacer?</h2>';
  return h.includes(ancla) ? h.replace(ancla, extra.join('') + ancla) : h + extra.join('');
};

/* ---------- Menú, emisión y acciones ---------- */
NAV.splice(NAV.findIndex(n => n[0] === 'masiva'), 0, ['recurrentes', 'Recurrentes'], ['autofactura', 'Autofacturación']);
const _logoutMej = logout;
logout = function () { S.recurrentes = []; S.solicitudes = null; S.portal = null; S.portalEm = null; S.rfcSat = null; portalCarga = 0; return _logoutMej.apply(this, arguments); };

const _emitirMej = emitirDraft;
emitirDraft = async function (d, o = {}) {
  const recId = d._recId, solId = d._solId; delete d._recId; delete d._solId;
  const rec = await _emitirMej(d, o);
  if (rec && recId) { const r = S.recurrentes.find(x => x.id === recId); if (r) { r.proxima = sumarFrecuencia(r.proxima || hoyISO(), r.frecuencia); r.ultima = rec.fecha; await saveRec('recurrente', r); } }
  if (rec && solId) { apiFetch('/portal/solicitudes/' + encodeURIComponent(solId), {method: 'DELETE'}).then(() => cargarSolicitudes(true)).catch(() => {}); }
  return rec;
};

Object.assign(A, {
  enviarCFDI: el => { const c = S.cfdis.find(x => x.id === el.dataset.id); const v = vencimiento(c); modalMensaje('Enviar factura al cliente', textoEnvio(c), v.email, `Factura ${c.serie}${c.folio}`); },
  recordarCobro: el => { const c = S.cfdis.find(x => x.id === el.dataset.id); const v = vencimiento(c); modalMensaje('Recordatorio de cobro', textoCobro(c), v.email, `Recordatorio de pago · factura ${c.serie}${c.folio}`); },
  msgCopiar: () => copiar($('#msgtxt').value),
  msgWA: () => window.open('https://wa.me/?text=' + encodeURIComponent($('#msgtxt').value), '_blank', 'noopener'),
  msgMail: el => { location.href = 'mailto:' + encodeURIComponent($('#msgmail').value.trim()) + '?subject=' + encodeURIComponent(el.dataset.asunto || '') + '&body=' + encodeURIComponent($('#msgtxt').value); },
  hacerRecurrente: el => { const c = S.cfdis.find(x => x.id === el.dataset.id); recForm({nombre: c.receptor.nombre, cliente: c.receptor.nombre, total: c.total, frecuencia: 'mensual', proxima: sumarFrecuencia(c.fecha.slice(0, 10), 'mensual'), draft: clone(c.draft), emisorId: c.emisorId, activa: true}); },
  recEditar: el => recForm(S.recurrentes.find(x => x.id === el.dataset.id)),
  recPausa: async el => { const r = S.recurrentes.find(x => x.id === el.dataset.id); r.activa = r.activa === false; await saveRec('recurrente', r); render(); },
  recBorrar: async el => { if (!confirm('¿Eliminar esta factura recurrente? Las facturas ya emitidas no cambian.')) return; await delRec('recurrente', el.dataset.id); render(); },
  recPreparar: el => { const r = S.recurrentes.find(x => x.id === el.dataset.id); const d = draftDesdePlantilla(r.draft); d._recId = r.id; S.draft = d; closeModal(); S.view = 'factura'; render(); window.scrollTo(0, 0); toast('Factura preparada. Revisa importes y emite; la siguiente quedará programada.'); },
  borrador: async el => {
    const t = ($('#bortxt') || {}).value || ''; if (!t.trim()) { toast('Escribe qué quieres facturar.', 'warn'); return; }
    el.disabled = true; el.textContent = 'Creando…';
    try { aplicarBorrador(await borradorIA(t)); }
    catch (e) { if (e && e.code === 'not_granted') { AYUDA.motor = 'local'; aplicarBorrador(Object.assign(borradorLocal(t), {_motor: 'local'})); } else { toast(e.message || 'No se pudo crear el borrador.', 'bad'); el.disabled = false; el.textContent = 'Crear borrador'; } }
  },
  validarRfcSat: () => { if (S.draft) consultarRFC(S.draft.receptor); },
  portalCopiar: () => copiar($('#plink').value),
  portalRefrescar: () => cargarSolicitudes(true).then(render),
  portalActivar: () => {
    const em = EM();
    openForm('Portal de autofacturación', [{k: 'nombre', l: 'Nombre que verán tus clientes', req: 1, wide: 1}], {nombre: (S.portal && S.portal.nombre) || em.nombre}, async o => {
      try { S.portal = await apiFetch('/portal', {method: 'PUT', body: JSON.stringify({nombre: o.nombre, emisor: em.id})}); toast('Portal listo. Comparte tu enlace.', 'ok'); }
      catch (e) { return {error: e.message}; }
    }, S.emisores.length > 1 ? `Es el portal de ${esc(em.nombre)}. Las solicitudes que lleguen por este enlace solo se verán en esta empresa.` : '');
  },
  portalAdoptar: async el => {
    const em = EM(), h = S.portal && S.portal.heredado; if (!em || !h) return; el.disabled = true;
    try { S.portal = await apiFetch('/portal', {method: 'PUT', body: JSON.stringify({nombre: h.nombre, emisor: em.id, adoptar: true})}); await cargarSolicitudes(true); render(); toast(`El enlace ahora es de ${em.nombre}.`, 'ok'); }
    catch (e) { el.disabled = false; toast(e.message, 'bad'); }
  },
  solDescartar: async el => { if (!confirm('¿Descartar esta solicitud?')) return; try { await apiFetch('/portal/solicitudes/' + encodeURIComponent(el.dataset.id), {method: 'DELETE'}); await cargarSolicitudes(true); render(); } catch (e) { toast(e.message, 'bad'); } },
  solFacturar: el => {
    const s = (S.solicitudes || []).find(x => x.id === el.dataset.id); if (!s) return;
    const d = newDraft('I'); Object.assign(d.receptor, {rfc: s.rfc, nombre: s.nombre, regimen: s.regimen, cp: s.cp, uso: s.uso || 'G03'});
    const k = d.conceptos[0]; k.descripcion = `Venta según ticket ${s.ticket}`; k.cantidad = '1'; k.vu = String(r2(num(s.total) / (1 + num(k.iva))));
    if (s.forma) d.formaPago = s.forma; d._solId = s.id; S.draft = d; S.view = 'factura'; render(); window.scrollTo(0, 0);
    toast('Borrador listo con los datos del cliente. Agrega la clave SAT y revisa el importe (se tomó el total con IVA incluido).', 'warn');
  }
});

/* Botón opcional "Validar con el SAT" junto a la sección del receptor (solo si configuraste FOLIA_CONFIG.validarRFC) */
const _updSideMej = updateSide;
updateSide = function () {
  _updSideMej();
  if (!(window.FOLIA_CONFIG && window.FOLIA_CONFIG.validarRFC) || !S.draft) return;
  const b = $('#side .sidebtns'); if (b && !b.querySelector('[data-a="validarRfcSat"]')) b.insertAdjacentHTML('afterbegin', '<button class="btn ghost block" data-a="validarRfcSat">Validar RFC del cliente con el SAT</button>');
};
