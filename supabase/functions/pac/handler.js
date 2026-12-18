/* ============ FUNCIÓN "pac": CSD Y TIMBRADO CON EL PAC (Facturama o Facturapi) ============
   Corre en Supabase Edge Functions. Es el ÚNICO lugar que conoce las credenciales del PAC.

   Reglas de seguridad:
   · Solo atiende a usuarios con sesión válida de Supabase (JWT verificado con auth.getUser).
   · El CSD (.cer, .key y contraseña) se reenvía a la bóveda del PAC y NO se guarda en ninguna base ni se registra
     en logs. Aquí solo quedan los metadatos: RFC, número de certificado y vigencia.
   · Un usuario solo puede timbrar con un RFC cuyo CSD él mismo cargó (tabla folia_csd, escrita solo por esta función).
     Así nadie puede usar el CSD de otro cliente guardado en la misma cuenta del PAC.
   · Solo puede cancelar CFDI que él timbró (tabla folia_timbres).
   · Acción sat_estatus: consulta el estatus real en el servicio público del SAT (consultasat.js), sin credenciales.
   · Límites de tamaño, validación de formato, CORS solo para el origen de la aplicación y errores sin datos internos.
   · Límite de timbres por usuario y día (secreto FOLIA_LIMITE_TIMBRES_DIA, 200 por omisión; 0 lo desactiva), contado en
     folia_timbres por ambiente y por día de la Ciudad de México. Acota el daño si alguien roba una sesión.

   Proveedor: secreto PAC_PROVEEDOR = "facturama" (por omisión) o "facturapi". Ambiente: PAC_AMBIENTE = "pruebas" o
   "produccion" (también se acepta FACTURAMA_AMBIENTE). Detalle en docs/facturacion-real.md.

   deps = {env, fetch, getUser(jwt), db: {csd: {list, upsert}, timbres: {insert, get, update}, orgs: {get, upsert}}, leerCertificado} */

import {crearFacturapi} from './facturapi.js';
import {expresionSat, consultarSat, SAT_MAX_CONSULTAS} from './consultasat.js';

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
const MOTIVOS = ['01', '02', '03', '04'];
const B64_RE = /^[A-Za-z0-9+/=\r\n]+$/;
export const LIMITE_DIA_OMISION = 200;

/* Inicio del día de hoy en la Ciudad de México (UTC−6 todo el año desde 2022), como instante UTC */
export function inicioDiaMx(ahora = new Date()) {
  const mx = new Date(ahora.getTime() - 6 * 3600e3);
  return new Date(Date.UTC(mx.getUTCFullYear(), mx.getUTCMonth(), mx.getUTCDate()) + 6 * 3600e3);
}
export function limiteDiario(env) {
  const v = String(env.FOLIA_LIMITE_TIMBRES_DIA ?? '').trim();
  if (v === '') return LIMITE_DIA_OMISION;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : LIMITE_DIA_OMISION;
}

/* Secretos pegados con espacios, saltos de línea o comillas (frecuente al copiar en Windows): se limpian */
export const limpiarEnv = env => Object.fromEntries(Object.entries(env || {}).map(([k, v]) => [k, typeof v === 'string' ? v.trim().replace(/^(["'])(.*)\1$/s, '$2').trim() : v]));

export function respuesta(status, body, origen) {
  return new Response(status === 204 ? null : JSON.stringify(body), {status, headers: Object.assign({'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}, cors(origen))});
}
function cors(origen) {
  return origen ? {'Access-Control-Allow-Origin': origen, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600'} : {};
}
const b64aBytes = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0));
const bytesAB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };

/* Mensaje del PAC para el usuario, sin datos internos */
async function errorPac(r) {
  let j = null; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  const m = j && (j.Message || j.message || (j.ModelState && Object.values(j.ModelState).flat().join(' ')) || '');
  return (m || `El PAC respondió ${r.status}`).toString().slice(0, 400);
}

export async function manejar(req, deps) {
  const env = limpiarEnv(deps.env);
  const permitidos = String(env.FOLIA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origen = req.headers.get('origin') || '';
  const ok = !origen || permitidos.includes(origen);
  const ori = ok && origen ? origen : '';
  if (req.method === 'OPTIONS') return respuesta(ok ? 204 : 403, {}, ori);
  if (!ok) return respuesta(403, {error: 'Origen no permitido'}, '');
  if (req.method !== 'POST') return respuesta(405, {error: 'Método no permitido'}, ori);
  if (+(req.headers.get('content-length') || 0) > 2_000_000) return respuesta(413, {error: 'Solicitud demasiado grande'}, ori);

  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = jwt ? await deps.getUser(jwt).catch(() => null) : null;
  if (!user || !user.id) return respuesta(401, {error: 'Tu sesión expiró. Vuelve a iniciar sesión.'}, ori);

  let body; try { body = await req.json(); } catch (e) { return respuesta(400, {error: 'Solicitud no válida'}, ori); }

  // Estatus real en el SAT (ConsultaCFDIService). No usa el PAC ni sus credenciales, así que funciona aunque el timbrado
  // no esté configurado. Se consulta de uno en uno (el SAT limita las ráfagas) y cada comprobante trae su propio resultado.
  if (body && body.accion === 'sat_estatus') {
    const qs = Array.isArray(body.consultas) ? body.consultas : [];
    if (!qs.length || qs.length > SAT_MAX_CONSULTAS) return respuesta(400, {error: `Envía entre 1 y ${SAT_MAX_CONSULTAS} comprobantes por consulta.`}, ori);
    const resultados = [];
    for (const q of qs) {
      const expr = expresionSat(q), id = String((q && q.id) || '').toUpperCase().slice(0, 36);
      if (!expr) { resultados.push({id, error: 'Datos de consulta no válidos (RFC, total, UUID o sello).'}); continue; }
      try { resultados.push(Object.assign({id, expr, ts: new Date().toISOString()}, await consultarSat(deps.fetch, expr))); }
      catch (e) { resultados.push({id, error: e && e.publico ? e.message : 'No se pudo consultar el SAT.'}); }
    }
    return respuesta(200, {resultados}, ori);
  }
  const ambiente = (env.PAC_AMBIENTE || env.FACTURAMA_AMBIENTE) === 'produccion' ? 'produccion' : 'pruebas';
  const nombrePac = String(env.PAC_PROVEEDOR || 'facturama').toLowerCase();
  const pac = nombrePac === 'facturapi' ? crearFacturapi({env, deps, ambiente, errorPac}) : crearFacturama({env, deps, ambiente});
  if (!pac) return respuesta(503, {error: 'El timbrado no está configurado en el servidor.'}, ori);

  // Límite de timbres por usuario y día: se revisa ANTES de llamar al PAC (cada timbre cuesta). Si la base no responde,
  // no se timbra (falla cerrada). Varias solicitudes simultáneas pueden pasarlo por unas cuantas: es un tope de daño,
  // no un contador exacto.
  const revisarLimite = async () => {
    const max = limiteDiario(env); if (!max) return null;
    const hechos = await deps.db.timbres.contarDesde(user.id, ambiente, inicioDiaMx().toISOString());
    if (hechos < max) return null;
    return respuesta(429, {error: `Llegaste al límite de ${max} timbres por día de tu cuenta. Se reinicia a la medianoche (hora del centro de México). Si necesitas más, pide al administrador que suba FOLIA_LIMITE_TIMBRES_DIA.`, limite: max}, ori);
  };

  // El comprobante ya existe ante el SAT: si la base falla al registrarlo, se avisa en los registros pero se responde con
  // éxito, para que nadie lo timbre otra vez. (Sin el registro, ese comprobante no se puede cancelar ni descargar desde Folia.)
  const registrarTimbre = async (t, rfc) => {
    try { await deps.db.timbres.insert({owner: user.id, rfc, ambiente, pac_id: t.id, uuid: t.uuid, estado: 'Vigente'}); }
    catch (e) { console.error('pac', 'registro_timbre', t.uuid, e && e.name); }
  };

  try {
    switch (body.accion) {
      case 'estado': {
        const csd = await deps.db.csd.list(user.id, ambiente);
        const fiel = deps.db.fiel ? await deps.db.fiel.list(user.id) : [];
        return respuesta(200, {ambiente, proveedor: pac.nombre, csd, fiel, descargaMasiva: !!pac.satListar}, ori);
      }

      case 'csd_guardar': {
        const rfc = String(body.rfc || '').toUpperCase().trim();
        if (!RFC_RE.test(rfc)) return respuesta(400, {error: 'RFC no válido'}, ori);
        if (!body.cer || !body.key || !body.password) return respuesta(400, {error: 'Faltan el .cer, el .key o la contraseña'}, ori);
        if (String(body.cer).length > 20000 || String(body.key).length > 20000 || String(body.password).length > 100 || !B64_RE.test(body.cer) || !B64_RE.test(body.key)) return respuesta(400, {error: 'Archivos no válidos'}, ori);
        const cer = b64aBytes(body.cer), key = b64aBytes(body.key);
        let info; try { info = deps.leerCertificado(cer); } catch (e) { return respuesta(400, {error: e.message}, ori); }
        if (info.tipo !== 'CSD') return respuesta(400, {error: 'Ese certificado es de e.firma (FIEL). Para facturar se usa el Certificado de Sello Digital (CSD).'}, ori);
        if (info.rfc !== rfc) return respuesta(400, {error: `El certificado es del RFC ${info.rfc}, no de ${rfc}.`}, ori);
        if (ambiente === 'produccion' && info.hasta && new Date(info.hasta) < new Date()) return respuesta(400, {error: 'El certificado está vencido. Renueva tu CSD en el portal del SAT.'}, ori);
        const legal = {nombre: String(body.nombre || '').trim().slice(0, 100), regimen: String(body.regimen || ''), cp: String(body.cp || '')};
        // El PAC valida que el .key y la contraseña correspondan al .cer
        await pac.guardarCsd({rfc, cer, key, cerB64: String(body.cer).replace(/\s/g, ''), keyB64: String(body.key).replace(/\s/g, ''), password: String(body.password), info, legal});
        const meta = {owner: user.id, rfc, ambiente, no_certificado: info.noCertificado, vence: info.hasta, nombre: info.nombre};
        await deps.db.csd.upsert(meta);
        return respuesta(200, {ok: true, csd: {rfc, ambiente, no_certificado: info.noCertificado, vence: info.hasta, nombre: info.nombre}}, ori);
      }

      case 'org_estado': {
        // Qué le falta a la organización del PAC para facturar con validez (solo para quien cargó el CSD de ese RFC)
        const rfc = String(body.rfc || '').toUpperCase().trim();
        if (!RFC_RE.test(rfc)) return respuesta(400, {error: 'RFC no válido'}, ori);
        const mios = (await deps.db.csd.list(user.id, 'pruebas')).concat(await deps.db.csd.list(user.id, 'produccion'));
        if (!mios.some(c => c.rfc === rfc)) return respuesta(403, {error: `No has cargado el CSD de ${rfc}.`}, ori);
        if (!pac.orgEstado) return respuesta(200, {soportado: false}, ori);
        return respuesta(200, Object.assign({soportado: true}, await pac.orgEstado(rfc)), ori);
      }

      case 'csd_borrar': {
        // Al eliminar un emisor: se borran los registros de su CSD de ESTE usuario (los dos ambientes) y, si ningún otro
        // usuario de Folia lo usa, se retira también de la bóveda del PAC. Los registros de timbres se conservan.
        const rfc = String(body.rfc || '').toUpperCase().trim();
        if (!RFC_RE.test(rfc)) return respuesta(400, {error: 'RFC no válido'}, ori);
        if (deps.db.fiel) await deps.db.fiel.borrar(user.id, rfc);
        const mios = (await deps.db.csd.list(user.id, 'pruebas')).concat(await deps.db.csd.list(user.id, 'produccion')).filter(c => c.rfc === rfc);
        if (!mios.length) return respuesta(200, {ok: true, retirado: false}, ori);
        const otros = await deps.db.csd.otros(user.id, rfc);
        if (!otros) await pac.borrarCsd(rfc);
        await deps.db.csd.borrar(user.id, rfc);
        return respuesta(200, {ok: true, retirado: !otros}, ori);
      }

      case 'fiel_guardar': {
        // e.firma para la descarga masiva del SAT. Igual que el CSD: va a la bóveda del PAC y aquí solo quedan metadatos.
        if (!pac.guardarFiel) return respuesta(422, {error: 'La descarga masiva desde Folia usa Facturapi.'}, ori);
        const rfc = String(body.rfc || '').toUpperCase().trim();
        if (!RFC_RE.test(rfc)) return respuesta(400, {error: 'RFC no válido'}, ori);
        if (!body.cer || !body.key || !body.password) return respuesta(400, {error: 'Faltan el .cer, el .key o la contraseña'}, ori);
        if (String(body.cer).length > 20000 || String(body.key).length > 20000 || String(body.password).length > 100 || !B64_RE.test(body.cer) || !B64_RE.test(body.key)) return respuesta(400, {error: 'Archivos no válidos'}, ori);
        const cer = b64aBytes(body.cer), key = b64aBytes(body.key);
        let info; try { info = deps.leerCertificado(cer); } catch (e) { return respuesta(400, {error: e.message}, ori); }
        if (info.tipo !== 'FIEL') return respuesta(400, {error: 'Ese certificado es un CSD (sello digital). Para la descarga masiva se usa la e.firma (FIEL).'}, ori);
        if (info.rfc !== rfc) return respuesta(400, {error: `La e.firma es del RFC ${info.rfc}, no de ${rfc}.`}, ori);
        if (info.hasta && new Date(info.hasta) < new Date()) return respuesta(400, {error: 'La e.firma está vencida. Renuévala en el SAT.'}, ori);
        await pac.guardarFiel({rfc, cer, key, password: String(body.password), info});
        await deps.db.fiel.upsert({owner: user.id, rfc, no_certificado: info.noCertificado, vence: info.hasta, nombre: info.nombre});
        return respuesta(200, {ok: true, fiel: {rfc, no_certificado: info.noCertificado, vence: info.hasta, nombre: info.nombre}}, ori);
      }

      case 'sat_listar': case 'sat_xml': {
        // CFDI emitidos y recibidos que el PAC descargó del SAT. Solo para quien cargó la e.firma de ese RFC.
        if (!pac.satListar) return respuesta(422, {error: 'La descarga masiva desde Folia usa Facturapi.'}, ori);
        const rfc = String(body.rfc || '').toUpperCase().trim();
        if (!RFC_RE.test(rfc)) return respuesta(400, {error: 'RFC no válido'}, ori);
        if (!(await deps.db.fiel.list(user.id)).some(f => f.rfc === rfc)) return respuesta(403, {error: `No has cargado la e.firma de ${rfc}. Cárgala en la Bóveda de XML.`}, ori);
        if (body.accion === 'sat_xml') {
          const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
          if (!ids.length || ids.length > 25 || ids.some(i => !/^[A-Za-z0-9_-]{1,64}$/.test(i))) return respuesta(400, {error: 'Lista de comprobantes no válida'}, ori);
          return respuesta(200, {xmls: await pac.satXml(rfc, ids)}, ori);
        }
        const tipo = body.tipo === 'recibidos' ? 'recibidos' : 'emitidos', F = /^\d{4}-\d{2}-\d{2}$/;
        if (!F.test(body.desde || '') || !F.test(body.hasta || '') || body.desde > body.hasta) return respuesta(400, {error: 'Periodo no válido'}, ori);
        const page = Math.max(1, Math.min(30, parseInt(body.page, 10) || 1));
        return respuesta(200, await pac.satListar({rfc, tipo, desde: body.desde, hasta: body.hasta, page}), ori);
      }

      case 'timbrar': {
        const cfdi = body.cfdi;
        const esPago = cfdi && cfdi.CfdiType === 'P';
        if (!cfdi || typeof cfdi !== 'object' || !cfdi.Issuer || (esPago ? !Array.isArray(cfdi.Pagos) || !cfdi.Pagos.length || cfdi.Pagos.length > 50 : !Array.isArray(cfdi.Items) || !cfdi.Items.length || cfdi.Items.length > 500)) return respuesta(400, {error: 'Comprobante no válido'}, ori);
        if (pac.nombre !== 'facturapi' && (esPago || (cfdi.Items || []).some(i => i && i.LocalTaxes))) return respuesta(422, {error: 'Los complementos de pago y los impuestos locales solo se timbran desde Folia con Facturapi.'}, ori);
        if (cfdi.CartaPorte !== undefined && (typeof cfdi.CartaPorte !== 'object' || !Array.isArray(cfdi.CartaPorte.Ubicaciones) || !cfdi.CartaPorte.Mercancias)) return respuesta(400, {error: 'Carta Porte no válida'}, ori);
        if (cfdi.CartaPorte && pac.nombre !== 'facturapi') return respuesta(422, {error: 'La Carta Porte solo se timbra desde Folia con Facturapi. Con Facturama emítela en su portal.'}, ori);
        const rfc = String(cfdi.Issuer.Rfc || '').toUpperCase();
        const propios = await deps.db.csd.list(user.id, ambiente);
        if (!propios.some(c => c.rfc === rfc)) return respuesta(403, {error: `No has cargado el CSD de ${rfc} en este ambiente. Cárgalo en Perfil fiscal.`}, ori);
        { const tope = await revisarLimite(); if (tope) return tope; }
        const t = await pac.timbrar(cfdi, rfc);
        await registrarTimbre(t, rfc);
        return respuesta(200, {id: t.id, uuid: t.uuid, fecha: t.fecha, ambiente, proveedor: pac.nombre, xml: t.xml}, ori);
      }

      case 'retencion': {
        const ret = body.ret;
        if (!ret || typeof ret !== 'object' || !ret.Issuer || !ret.Receptor || !ret.Totales || !Array.isArray(ret.Totales.ImpRetenidos) || ret.Totales.ImpRetenidos.length > 20) return respuesta(400, {error: 'Constancia no válida'}, ori);
        if (!pac.retencion) return respuesta(422, {error: 'La constancia de retenciones solo se timbra desde Folia con Facturapi.'}, ori);
        const rfc = String(ret.Issuer.Rfc || '').toUpperCase();
        const propios = await deps.db.csd.list(user.id, ambiente);
        if (!propios.some(c => c.rfc === rfc)) return respuesta(403, {error: `No has cargado el CSD de ${rfc} en este ambiente. Cárgalo en Perfil fiscal.`}, ori);
        { const tope = await revisarLimite(); if (tope) return tope; }
        const t = await pac.retencion(ret, rfc);
        await registrarTimbre(t, rfc);
        return respuesta(200, {id: t.id, uuid: t.uuid, fecha: t.fecha, ambiente, proveedor: pac.nombre, xml: t.xml}, ori);
      }

      case 'descargar': {
        // Archivos originales del PAC: XML, PDF del PAC y acuse de cancelación. Solo de comprobantes timbrados por el mismo usuario.
        const id = String(body.pacId || ''), formato = String(body.formato || '');
        if (!id || id.length > 64 || !['xml', 'pdf', 'acuse_xml', 'acuse_pdf'].includes(formato)) return respuesta(400, {error: 'Solicitud de descarga no válida'}, ori);
        const t = await deps.db.timbres.get(user.id, id);
        if (!t) return respuesta(404, {error: 'Ese comprobante no fue timbrado desde tu cuenta.'}, ori);
        const a = await pac.descargar({id, formato, timbre: t});
        return respuesta(200, {archivo: bytesAB64(a.bytes), mime: a.mime}, ori);
      }

      case 'cancelar': {
        const id = String(body.pacId || ''), motivo = String(body.motivo || ''), sust = String(body.sustituye || '');
        if (!id || id.length > 64 || !MOTIVOS.includes(motivo)) return respuesta(400, {error: 'Datos de cancelación no válidos'}, ori);
        if (motivo === '01' && !/^[0-9A-F-]{36}$/i.test(sust)) return respuesta(400, {error: 'Con motivo 01 indica el UUID que lo sustituye'}, ori);
        const t = await deps.db.timbres.get(user.id, id);
        if (!t) return respuesta(404, {error: 'Ese comprobante no fue timbrado desde tu cuenta.'}, ori);
        const r = await pac.cancelar({id, motivo, sustituye: motivo === '01' ? sust : '', timbre: t});
        await deps.db.timbres.update(user.id, id, {estado: r.estado});
        return respuesta(200, {ok: true, estado: r.estado, mensaje: r.mensaje || ''}, ori);
      }

      default: return respuesta(400, {error: 'Acción desconocida'}, ori);
    }
  } catch (e) {
    // Errores del PAC con mensaje para el usuario (sin datos internos)
    if (e && e.publico) return respuesta(e.status || 422, {error: e.message}, ori);
    // Nunca se registra el cuerpo de la solicitud (lleva el CSD y la contraseña): solo el tipo de error
    console.error('pac', body && body.accion, e && e.name);
    return respuesta(500, {error: 'Error interno del servidor de timbrado.'}, ori);
  }
}

/* ---------- Facturama (API Multiemisor) ---------- */
function crearFacturama({env, deps, ambiente}) {
  if (!env.FACTURAMA_USUARIO || !env.FACTURAMA_PASSWORD) return null;
  const base = ambiente === 'produccion' ? 'https://api.facturama.mx/' : 'https://apisandbox.facturama.mx/';
  const auth = 'Basic ' + btoa(`${env.FACTURAMA_USUARIO}:${env.FACTURAMA_PASSWORD}`);
  const pac = (ruta, opt = {}) => deps.fetch(base + ruta, Object.assign({}, opt, {headers: Object.assign({'Authorization': auth, 'Content-Type': 'application/json', 'User-Agent': 'Folia'}, opt.headers || {})}));
  const falla = async (r, pre, status = 422) => Object.assign(new Error(pre + await errorPac(r)), {publico: true, status});
  return {
    nombre: 'facturama',
    async guardarCsd({rfc, cerB64, keyB64, password}) {
      const datos = JSON.stringify({Rfc: rfc, Certificate: cerB64, PrivateKey: keyB64, PrivateKeyPassword: password});
      // Si el RFC ya existe en la bóveda del PAC se actualiza; si no, se crea.
      let r = await pac('api-lite/csds', {method: 'POST', body: datos});
      if (!r.ok && (r.status === 400 || r.status === 409)) {
        const prev = await pac('api-lite/csds/' + rfc, {method: 'GET'});
        if (prev.ok) r = await pac('api-lite/csds/' + rfc, {method: 'PUT', body: datos});
      }
      if (!r.ok) throw await falla(r, 'El PAC no aceptó el CSD: ');
    },
    async timbrar(cfdi) {
      const r = await pac(env.FACTURAMA_RUTA_CFDI || 'api-lite/3/cfdis', {method: 'POST', body: JSON.stringify(cfdi)});
      if (!r.ok) throw await falla(r, 'El PAC rechazó el comprobante: ');
      const res = await r.json();
      const id = res.Id, tfd = (res.Complement && res.Complement.TaxStamp) || {};
      // Ya está timbrado: si el XML no baja, se devuelve vacío (la página lo vuelve a pedir) en lugar de un error
      let xml = '';
      for (let i = 0; i < 3 && !xml; i++) {
        try { const x = await pac('cfdi/xml/issuedLite/' + encodeURIComponent(id), {method: 'GET'}); if (x.ok) xml = new TextDecoder('utf-8').decode(b64aBytes((await x.json()).Content || '')); } catch (e) { /* se reintenta */ }
        if (!xml && i < 2 && deps.esperar !== false) await new Promise(ok => setTimeout(ok, 700 * (i + 1)));
      }
      return {id, uuid: tfd.Uuid || '', fecha: tfd.Date || '', xml};
    },
    async borrarCsd(rfc) {
      const r = await pac('api-lite/csds/' + encodeURIComponent(rfc), {method: 'DELETE'});
      if (!r.ok && r.status !== 404) throw await falla(r, 'El PAC no retiró el CSD: ');
    },
    async descargar({id, formato}) {
      // Facturama Multiemisor: {cfdi|acuse}/{xml|pdf}/issuedLite/{id} → {Content: base64}
      const [grupo, fmt] = formato.startsWith('acuse_') ? ['acuse', formato.slice(6)] : ['cfdi', formato];
      const r = await pac(`${grupo}/${fmt}/issuedLite/${encodeURIComponent(id)}`, {method: 'GET'});
      if (!r.ok) throw await falla(r, 'El PAC no entregó el archivo: ', r.status === 404 ? 404 : 422);
      const j = await r.json();
      return {bytes: b64aBytes(j.Content || ''), mime: fmt === 'pdf' ? 'application/pdf' : 'application/xml'};
    },
    async cancelar({id, motivo, sustituye}) {
      const r = await pac(`api-lite/cfdis/${encodeURIComponent(id)}?motive=${motivo}&uuidReplacement=${sustituye ? encodeURIComponent(sustituye) : 'null'}`, {method: 'DELETE'});
      if (!r.ok) throw await falla(r, 'El PAC no pudo cancelar: ');
      let res = {}; try { res = await r.json(); } catch (e) { /* sin cuerpo */ }
      return {estado: String(res.Status || res.status || 'en proceso'), mensaje: res.Message || ''};
    },
  };
}
export {b64aBytes, bytesAB64};
