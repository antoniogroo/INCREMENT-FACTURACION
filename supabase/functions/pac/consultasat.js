/* ============ CONSULTA REAL DEL ESTATUS DE UN CFDI EN EL SAT (ConsultaCFDIService) ============
   El servicio SOAP público del SAT (el mismo que usa verificacfdi.facturaelectronica.sat.gob.mx) no admite llamadas
   desde el navegador por CORS, así que la página lo consulta a través de esta función. No necesita credenciales: solo
   la expresión impresa del comprobante (RFC emisor, RFC receptor, total, UUID y últimos 8 caracteres del sello).
   Responde Estado (Vigente / Cancelado / No Encontrado), EsCancelable, EstatusCancelacion y ValidacionEFOS. */

export const SAT_CONSULTA_URL = 'https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc';
export const SAT_CONSULTA_ACTION = 'http://tempuri.org/IConsultaCFDIService/Consulta';
export const SAT_MAX_CONSULTAS = 20;

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
const UUID_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const TT_RE = /^\d{1,18}(\.\d{1,6})?$/;
const FE_RE = /^[A-Za-z0-9+/=]{8}$/;
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlDes = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

/* Valida los datos de una consulta y arma la expresión impresa; null si algo no es válido */
export function expresionSat(q) {
  if (!q || typeof q !== 'object') return null;
  const re = String(q.re || '').toUpperCase().trim(), rr = String(q.rr || '').toUpperCase().trim(), id = String(q.id || '').toUpperCase().trim();
  const tt = String(q.tt ?? '').trim(), fe = String(q.fe || '').trim();
  if (!RFC_RE.test(re) || !RFC_RE.test(rr) || !UUID_RE.test(id) || !TT_RE.test(tt) || (fe && !FE_RE.test(fe))) return null;
  return `?re=${re}&rr=${rr}&tt=${tt}&id=${id}` + (fe ? `&fe=${fe}` : '');
}

export const sobreSat = expr => '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Header/><soapenv:Body><tem:Consulta>'
  + `<tem:expresionImpresa>${xmlEsc(expr)}</tem:expresionImpresa></tem:Consulta></soapenv:Body></soapenv:Envelope>`;

/* Lee la respuesta SOAP del SAT. Los campos vienen con prefijo (a:Estado) y pueden venir vacíos (<a:EsCancelable/>). */
export function leerRespuestaSat(xml) {
  const s = String(xml || '');
  const campo = n => { const m = s.match(new RegExp(`<(?:[\\w-]+:)?${n}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${n}>`)); return m ? xmlDes(m[1]).trim() : ''; };
  const r = {CodigoEstatus: campo('CodigoEstatus'), Estado: campo('Estado'), EsCancelable: campo('EsCancelable'), EstatusCancelacion: campo('EstatusCancelacion'), ValidacionEFOS: campo('ValidacionEFOS')};
  if (!r.CodigoEstatus && !r.Estado) throw Object.assign(new Error('El SAT dio una respuesta que no se pudo leer. Inténtalo más tarde.'), {publico: true, status: 502});
  return r;
}

/* Consulta un comprobante en el SAT. fetchFn es el fetch del entorno (inyectado para las pruebas). */
export async function consultarSat(fetchFn, expr, ms = 15000) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), ms) : null;
  let r;
  try {
    r = await fetchFn(SAT_CONSULTA_URL, {method: 'POST', headers: {'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${SAT_CONSULTA_ACTION}"`}, body: sobreSat(expr), signal: ctl ? ctl.signal : undefined});
  } catch (e) {
    throw Object.assign(new Error('No se pudo conectar con el servicio de consulta del SAT. Inténtalo en unos minutos.'), {publico: true, status: 503});
  } finally { if (t) clearTimeout(t); }
  const texto = await r.text().catch(() => '');
  if (!r.ok) throw Object.assign(new Error(`El servicio de consulta del SAT respondió ${r.status}. Inténtalo en unos minutos.`), {publico: true, status: 502});
  return leerRespuestaSat(texto);
}
