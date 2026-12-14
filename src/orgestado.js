/* ============ PERFIL FISCAL: QUÉ LE FALTA A CADA EMISOR EN FACTURAPI ============
   Facturapi informa por organización (una por RFC) los pasos pendientes para facturar con validez: datos fiscales,
   CSD, Carta Manifiesto y logotipo. Se consulta al abrir Perfil fiscal (función pac, acción org_estado) y se muestra en
   la tarjeta de cada emisor con CSD cargado:
     · Ambiente de pruebas (antes de pagar): una línea discreta para dejarlo listo con tiempo.
     · Producción (ya con suscripción): aviso visible, porque sin esos pasos Facturapi no timbra.
   La suscripción no aparece en lo que reporta Facturapi: se recuerda en pruebas. */

PAC.orgs = {};
const ORG_TTL = 5 * 60e3;
const FAPI_PANEL = 'https://dashboard.facturapi.io';
const ORG_PASOS = {
  legal: {t: 'Datos fiscales incompletos', ayuda: 'Completa razón social, régimen y domicilio en Configuración → Datos fiscales.', url: FAPI_PANEL, boton: 'Abrir el panel de Facturapi'},
  manifiesto: {t: 'Falta firmar la Carta Manifiesto', ayuda: 'Se firma con la e.firma (FIEL) del RFC: .cer, .key y contraseña. Es un requisito del SAT.', url: FAPI_PANEL + '/settings/manifiesto', boton: 'Firmar en el panel', url2: 'https://www.facturapi.io/manifiesto', boton2: 'Portal público (para tu cliente)'},
  certificate: {t: 'Falta el CSD', ayuda: 'Carga el CSD de este RFC desde Folia (Cargar CSD): se envía solo a Facturapi.'},
  logo: {t: 'Sin logotipo (opcional)', ayuda: 'Súbelo en Configuración → Personalización para que aparezca en los PDF de Facturapi.', url: FAPI_PANEL, boton: 'Abrir el panel de Facturapi', opcional: true},
};

/* Resumen para Configuración, Inicio y el editor: ¿se puede facturar con validez con este emisor? null = no aplica */
function listoProduccion(em) {
  const E = PAC.estado; if (!pacCfg() || esDemo() || !E || !em) return null;
  if (!E.ok) return {tono: 'bad', texto: 'Sin conexión con el servidor de timbrado'};
  if (E.ambiente !== 'produccion') return null;
  if (!csdDe(em.rfc)) return {tono: 'bad', texto: `Producción: falta cargar el CSD de ${em.rfc}`};
  if (E.proveedor !== 'facturapi') return {tono: 'ok', texto: 'Producción: listo para facturar con validez'};
  const k = em.rfc.toUpperCase(), o = PAC.orgs[k];
  if (!o || (!o.datos && !o.error)) { orgConsultar(k); return {tono: 'warn', texto: 'Producción: revisando en Facturapi…'}; }
  if (o.error) return {tono: 'warn', texto: 'Producción: no se pudo revisar en Facturapi'};
  const pend = (o.datos.pendientes || []).map(p => ORG_PASOS[p.type] || {t: p.description || p.type}).filter(p => !p.opcional);
  return pend.length ? {tono: 'bad', texto: 'Producción, pendiente en Facturapi: ' + pend.map(p => p.t).join(' · ')} : {tono: 'ok', texto: 'Producción: listo para facturar con validez'};
}

async function orgConsultar(rfc, forzar) {
  const k = String(rfc || '').toUpperCase(), o = PAC.orgs[k];
  if (!forzar && o && (o.cargando || Date.now() - o.ts < ORG_TTL)) return;
  PAC.orgs[k] = Object.assign({}, o, {cargando: true});
  try { const r = await pacLlamar('org_estado', {rfc: k}); PAC.orgs[k] = {datos: r, ts: Date.now()}; }
  catch (e) { PAC.orgs[k] = {error: e.message, ts: Date.now()}; }
  if (['perfil', 'inicio'].includes(S.view) && $('#modal').hidden) render();
  else if (['factura', 'cartaporte'].includes(S.view) && typeof updateSide === 'function') updateSide();
}

function orgAvisoHTML(em) {
  const E = PAC.estado;
  if (!pacCfg() || esDemo() || !E || !E.ok || E.proveedor !== 'facturapi' || !csdDe(em.rfc)) return '';
  const k = em.rfc.toUpperCase(), o = PAC.orgs[k];
  if (!o || (!o.datos && !o.error)) { orgConsultar(k); return '<p class="muted small">Revisando en Facturapi…</p>'; }
  const prod = E.ambiente === 'produccion', revisar = `<button class="link small" data-a="orgRevisar" data-rfc="${esc(k)}">Volver a revisar</button>`;
  if (o.error) return `<p class="muted small">No se pudo revisar en Facturapi: ${esc(o.error)} ${revisar}</p>`;
  const d = o.datos; if (!d.soportado) return '';
  const pend = (d.pendientes || []).map(p => Object.assign({type: p.type, desc: p.description}, ORG_PASOS[p.type] || {t: p.description || p.type}));
  const obligatorios = pend.filter(p => !p.opcional);
  if (!obligatorios.length) {
    const opc = pend.length ? ` · ${pend.map(p => esc(p.t)).join(', ')}` : '';
    return `<p class="small">${chip(prod ? 'Listo para facturar con validez' : 'Listo para producción', 'ok')}<span class="muted">${opc}</span>${prod ? '' : '<br><span class="muted">Al pagar, activa en Facturapi el servicio API de facturación (Cuenta → Suscripción).</span>'}</p>`;
  }
  const lista = `<ul class="plain small orgpend">${pend.map(p => `<li><b>${esc(p.t)}</b>${p.ayuda ? `<br><span class="muted">${esc(p.ayuda)}</span>` : ''}
    ${p.url ? `<br><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.boton)}</a>` : ''}${p.url2 ? ` · <a href="${esc(p.url2)}" target="_blank" rel="noopener">${esc(p.boton2)}</a>` : ''}
    ${p.type === 'certificate' ? (EM() && EM().id === em.id ? ' <button class="link" data-a="csdAbrir">Cargar CSD</button>' : ' <span class="muted">(usa este emisor para cargarlo)</span>') : ''}</li>`).join('')}</ul>`;
  if (prod) return `<div class="alert warn orgaviso"><span><b>Facturapi no timbrará con este RFC hasta completar:</b>${lista}${revisar}</span></div>`;
  return `<details class="small orgaviso"><summary>Para facturar con validez te falta: ${obligatorios.map(p => esc(p.t.toLowerCase())).join(', ')}</summary>${lista}<p class="muted">Y al pagar, activa el servicio API de facturación (Cuenta → Suscripción). ${revisar}</p></details>`;
}

/* Inicio: si estás en producción y no se puede facturar con validez, se dice qué falta */
const _inicioOrg = VIEWS.inicio;
VIEWS.inicio = () => {
  const h = _inicioOrg(), lp = listoProduccion(EM());
  if (!lp || lp.tono === 'ok' || /revisando/.test(lp.texto)) return h;
  const av = `<div class="alert ${lp.tono === 'bad' ? 'bad' : 'warn'}" role="status"><span><b>Todavía no puedes facturar con validez.</b> ${esc(lp.texto)}.</span><button class="btn sm" data-a="go" data-v="perfil" data-t="certificados">Revisar</button></div>`;
  const i = h.indexOf('</header>'); return i < 0 ? av + h : h.slice(0, i + 9) + av + h.slice(i + 9);
};

/* Se inserta en la tarjeta de cada emisor, antes de sus botones */
const _perfilOrg = VIEWS.perfil;
VIEWS.perfil = () => {
  let h = _perfilOrg();
  for (const e of S.emisores) {
    const ancla = `<div class="row wrap"><button class="btn sm ghost" data-a="editEm" data-id="${e.id}"`, av = orgAvisoHTML(e);
    // Si el CSD está en el PAC pero el emisor no lo tiene anotado (por ejemplo, se cargó desde otro equipo), se muestra el del PAC
    const c = csdDe(e.rfc), ini = h.indexOf(`<p class="eyebrow mono">${esc(e.rfc)}</p>`), fin = h.indexOf(ancla);
    if (c && !e.csdNo && ini >= 0 && fin > ini) { const tarjeta = h.slice(ini, fin); h = h.slice(0, ini) + tarjeta.replace(chip('Sin CSD registrado', 'warn'), `CSD <span class="mono">${esc(c.no_certificado)}</span>${c.vence ? ' · vence ' + fmtDate(c.vence) : ''}`) + h.slice(fin); }
    if (av && h.includes(ancla)) h = h.replace(ancla, av + ancla);
  }
  return h;
};
A.orgRevisar = el => orgConsultar(el.dataset.rfc, true);
/* Tras cargar un CSD, el estado de la organización cambia: se vuelve a consultar */
const _csdSubirOrg = A.csdSubir;
A.csdSubir = async el => { const em = EM(); await _csdSubirOrg(el); if (em) delete PAC.orgs[em.rfc.toUpperCase()]; };
const _logoutOrg = logout;
logout = function () { PAC.orgs = {}; return _logoutOrg.apply(this, arguments); };
