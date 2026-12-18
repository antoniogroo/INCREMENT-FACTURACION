/* ============ FUNCIÓN "servicios": IA, PORTAL DE AUTOFACTURACIÓN Y MAPAS ============
   Reemplaza al servidor FastAPI de ejemplo (backend/fastapi) para quien usa Supabase: mismos usuarios, misma base y
   las mismas rutas que ya llama la página (FOLIA_CONFIG.api.baseUrl = …/functions/v1/servicios).

   Rutas (las respuestas de error usan {detail}, como FastAPI, porque así las lee la página):
     Con sesión de Supabase:
       POST /ia/chat {messages, contexto}         asistente de ayuda
       POST /ia/borrador {texto}                  factura desde texto
       POST /ia/mercancias {items} | {pdf,nombre} Carta Porte: conceptos y peso estimado
       POST /mapas/ruta {puntos}                  kilómetros (Google Routes si hay GOOGLE_MAPS_API_KEY; si no, OpenStreetMap)
       GET|PUT /portal, GET /portal/solicitudes, DELETE /portal/solicitudes/{id}
         Un portal por empresa: ?emisor=ID en los GET y {emisor} en el PUT. Sin emisor se usa el portal anterior
         (emisor ''), el de antes de separar por empresa. GET /portal?emisor=ID avisa con `heredado` si ese portal
         existe, y PUT /portal {emisor, adoptar: true} se lo pasa a la empresa con el mismo enlace y sus solicitudes.
     Públicas (autofactura.html, sin sesión):
       GET /portal/{codigo}, POST /portal/{codigo}/solicitudes

   Seguridad: la clave de Anthropic y la de Google viven solo como secretos de la función. Límite diario de uso de IA
   por usuario (FOLIA_IA_DIARIO, 100 por omisión) para acotar el gasto. CORS solo para FOLIA_ORIGINS.

   deps = {env, fetch, getUser(jwt), claude(params) → respuesta de Messages API, dormir(ms),
           db: {portal: {get(owner, emisor), porCodigo, upsert, adoptar(owner, emisor)}, sol: {list(owner, emisor), count(owner, emisor), existeTicket(owner, emisor, ticket), insert, del, adoptar(owner, emisor)}, ia: {usar(owner, dia) → n}}} */

export const IA_INSTRUCCIONES = `Eres el asistente de ayuda de Folia, un programa mexicano de facturación electrónica CFDI 4.0 (ingreso, egreso, traslado, Carta Porte 3.1, complemento de pagos 2.0 y retenciones 2.0).
Responde en español de México, en lenguaje sencillo para alguien que no es contador, en pocas líneas (máximo unas 120 palabras salvo que pidan detalle). Usa listas cortas cuando haya pasos.
Cuando la pregunta sea sobre cómo hacer algo en el programa, indica dónde: el menú tiene Inicio, Nueva factura, Cobros (complemento de pago), Comprobantes, Clientes, Productos y "Más opciones" (Carta Porte, Retenciones, Series y folios, Recurrentes, Autofacturación, Bóveda de XML, Facturación masiva, Flota y rutas, Guía, Perfil fiscal). Funciones útiles: en Inicio "Crear una factura escribiéndola" y "Cobros vencidos"; en cada comprobante "Enviar al cliente", "Recordar cobro", "Hacer recurrente" y "Duplicar".
Si algo depende de la situación fiscal particular, dilo y sugiere confirmarlo con su contador. No inventes claves ni reglas del SAT: si no estás seguro, dilo.
El mensaje del sistema puede incluir el contexto de la pantalla del usuario en JSON; úsalo solo como referencia.`;

const BORRADOR_ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['cliente', 'conceptos', 'metodoPago', 'formaPago', 'nota'],
  properties: {
    cliente: {type: 'string', description: 'Nombre o RFC del cliente tal como lo escribió la persona; vacío si no lo dijo'},
    conceptos: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['descripcion', 'cantidad', 'precioUnitario'],
      properties: {descripcion: {type: 'string'}, cantidad: {type: 'number'}, precioUnitario: {type: 'number', description: 'Precio por unidad sin IVA; 0 si no lo dijo'}}}},
    metodoPago: {type: 'string', enum: ['PUE', 'PPD', '']},
    formaPago: {type: 'string', description: 'Clave c_FormaPago de dos dígitos (01 efectivo, 03 transferencia, 04 tarjeta de crédito, 28 tarjeta de débito, 99 por definir) o vacío'},
    nota: {type: 'string', description: 'Aclaración breve si algo no quedó claro; vacío si todo está claro'},
  },
};
const BORRADOR_INSTRUCCIONES = 'Convierte la descripción de una factura mexicana (CFDI 4.0) en datos estructurados. Si el precio incluye IVA ("con IVA", "IVA incluido"), divídelo entre 1.16. "A crédito", "me paga después" o "en parcialidades" es PPD con forma 99; "ya me pagó" o "de contado" es PUE. No inventes datos que no estén en el texto. La nota va en español de México.';

const MERC_ESQUEMA = {
  type: 'object', additionalProperties: false, required: ['mercancias', 'nota'],
  properties: {
    mercancias: {type: 'array', items: {type: 'object', additionalProperties: false, required: ['clave', 'descripcion', 'cantidad', 'claveUnidad', 'valorMXN', 'pesoKg', 'supuesto'],
      properties: {
        clave: {type: 'string', description: 'ClaveProdServ de 8 dígitos tal como aparece en la factura'}, descripcion: {type: 'string'}, cantidad: {type: 'number'},
        claveUnidad: {type: 'string', description: 'Clave c_ClaveUnidad (H87, KGM, XBX…)'}, valorMXN: {type: 'number', description: 'Importe del concepto en pesos; 0 si no aparece'},
        pesoKg: {type: 'number', description: 'Peso bruto total estimado en kg de toda la cantidad; 0 si no es posible'}, supuesto: {type: 'string', description: 'Criterio breve usado para estimar el peso'},
      }}},
    nota: {type: 'string', description: 'Aviso breve para el usuario; vacío si no hay'},
  },
};
const MERC_INSTRUCCIONES = "Eres un experto en logística de autotransporte en México y en facturas CFDI. Si recibes un documento, extrae cada concepto de la factura (clave SAT, descripción, cantidad, clave de unidad e importe en pesos; si la factura está en otra moneda, convierte con su tipo de cambio). Si recibes una lista, respeta exactamente su orden y datos. Para cada mercancía estima el PESO BRUTO TOTAL en kilogramos de la cantidad indicada, incluido el empaque típico; si la unidad ya es de peso, conviértela. Explica el criterio en 'supuesto' con pocas palabras. Si no hay forma razonable de estimarlo, pon 0 y dilo. No inventes conceptos que no estén en la factura. Responde en español de México.";

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;
const MAX_PENDIENTES = 500;
/* Id de la empresa (emisor) en la página; '' = portal anterior a separar por empresa */
const emisorDe = v => { const e = String(v == null ? '' : v).trim(); if (e && !/^[A-Za-z0-9_-]{1,64}$/.test(e)) throw error(422, 'Empresa no válida.'); return e; };
const geoCache = new Map();

/* Secretos pegados con espacios, saltos de línea o comillas (frecuente al copiar en Windows): se limpian */
export const limpiarEnv = env => Object.fromEntries(Object.entries(env || {}).map(([k, v]) => [k, typeof v === 'string' ? v.trim().replace(/^(["'])(.*)\1$/s, '$2').trim() : v]));

function cors(origen) {
  return origen ? {'Access-Control-Allow-Origin': origen, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Max-Age': '600'} : {};
}
const resp = (status, body, origen) => new Response(status === 204 ? null : JSON.stringify(body), {status, headers: Object.assign({'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}, cors(origen))});
const error = (status, detail) => Object.assign(new Error(detail), {status, publico: true});
const codigoNuevo = () => { const b = crypto.getRandomValues(new Uint8Array(8)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

/* Llamada a Claude con salida estructurada opcional; el texto o el JSON ya validado */
async function preguntarClaude(deps, {system, messages, effort, schema}) {
  const params = {model: deps.env.FOLIA_IA_MODEL || 'claude-opus-5-5', max_tokens: 16000, system, messages, output_config: Object.assign({effort}, schema ? {format: {type: 'json_schema', schema}} : {})};
  const r = await deps.claude(params);
  if (r.stop_reason === 'refusal') return {rechazo: true};
  if (r.stop_reason === 'max_tokens') throw error(422, 'La solicitud es demasiado larga. Divídela en partes más cortas.');
  const texto = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  if (!schema) return {texto};
  try { return {json: JSON.parse(texto)}; } catch (e) { throw error(502, 'El asistente devolvió una respuesta incompleta. Inténtalo de nuevo.'); }
}

/* ---- Mapas ---- */
async function httpJson(deps, url, opt = {}) {
  const r = await deps.fetch(url, Object.assign({}, opt, {headers: Object.assign({'User-Agent': 'Folia-Facturacion/1.0 (carta porte; uso moderado)'}, opt.headers || {})}));
  if (!r.ok) throw error(502, 'No se pudo consultar el servicio de mapas. Inténtalo en un momento.');
  return r.json();
}
async function rutaGoogle(deps, puntos) {
  const wp = puntos.map(p => ({address: p.texto}));
  const j = await httpJson(deps, 'https://routes.googleapis.com/directions/v2:computeRoutes', {method: 'POST', body: JSON.stringify({origin: wp[0], destination: wp[wp.length - 1], intermediates: wp.slice(1, -1), travelMode: 'DRIVE', units: 'METRIC', regionCode: 'mx'}),
    headers: {'Content-Type': 'application/json', 'X-Goog-Api-Key': deps.env.GOOGLE_MAPS_API_KEY, 'X-Goog-FieldMask': 'routes.legs.distanceMeters'}});
  const legs = ((j.routes || [])[0] || {}).legs || [];
  if (legs.length !== puntos.length - 1) throw error(422, 'Google Maps no encontró una ruta entre las ubicaciones.');
  return legs.map(l => (l.distanceMeters || 0) / 1000);
}
async function ubicarOsm(deps, p) {
  const clave = [p.calle, p.cp, p.municipio, p.estado].join('|');
  if (geoCache.has(clave)) return geoCache.get(clave);
  const intentos = [];
  if (p.calle && p.municipio) intentos.push({street: p.calle, city: p.municipio, state: p.estado || '', postalcode: p.cp || ''});
  if (p.cp) intentos.push({postalcode: p.cp, state: p.estado || ''});
  if (p.municipio) intentos.push({q: `${p.colonia ? p.colonia + ', ' : ''}${p.municipio}, ${p.estado || ''}, México`});
  for (const q of intentos) {
    const res = await httpJson(deps, 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams(Object.assign({format: 'jsonv2', limit: '1', countrycodes: 'mx'}, q)));
    await deps.dormir(1100);   // política de Nominatim: máximo una consulta por segundo
    if (res && res.length) { const c = [+res[0].lon, +res[0].lat]; geoCache.set(clave, c); return c; }
  }
  throw error(422, 'No se pudo ubicar en el mapa: ' + p.texto);
}
async function rutaOsm(deps, puntos) {
  const coords = [];
  for (const p of puntos) coords.push(await ubicarOsm(deps, p));
  const j = await httpJson(deps, 'https://router.project-osrm.org/route/v1/driving/' + coords.map(c => c[0].toFixed(6) + ',' + c[1].toFixed(6)).join(';') + '?overview=false');
  if (j.code !== 'Ok') throw error(502, 'El servicio de rutas no respondió. Inténtalo en un momento.');
  return j.routes[0].legs.map(l => l.distance / 1000);
}

/* ---- Validación de la solicitud pública de factura ---- */
function solicitudValida(b) {
  const s = v => String(v == null ? '' : v).trim();
  const d = {ticket: s(b.ticket), total: Number(b.total), rfc: s(b.rfc).toUpperCase(), nombre: s(b.nombre).toUpperCase(), regimen: s(b.regimen), cp: s(b.cp), uso: s(b.uso).toUpperCase(), email: s(b.email) || null, forma: s(b.forma) || null, fecha: s(b.fecha) || null};
  if (!d.ticket || d.ticket.length > 40) throw error(422, 'Escribe el número de ticket.');
  if (!(d.total > 0 && d.total <= 1e9)) throw error(422, 'El total no es válido.');
  if (!RFC_RE.test(d.rfc)) throw error(422, 'El RFC no es válido.');
  if (!d.nombre || d.nombre.length > 254) throw error(422, 'Escribe tu nombre o razón social.');
  if (!/^\d{3}$/.test(d.regimen) || !/^\d{5}$/.test(d.cp) || !/^([A-Z]\d{2}|CP01|CN01)$/.test(d.uso)) throw error(422, 'Revisa régimen, código postal y uso del CFDI.');
  if (d.email && (d.email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email))) throw error(422, 'El correo no es válido.');
  if (d.forma && !/^\d{2}$/.test(d.forma)) throw error(422, 'La forma de pago no es válida.');
  if (d.fecha && d.fecha.length > 10) throw error(422, 'La fecha no es válida.');
  return d;
}

export async function manejar(req, deps) {
  const env = limpiarEnv(deps.env); deps = Object.assign({}, deps, {env});
  const permitidos = String(env.FOLIA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origen = req.headers.get('origin') || '', ok = !origen || permitidos.includes(origen), ori = ok && origen ? origen : '';
  if (req.method === 'OPTIONS') return resp(ok ? 204 : 403, {}, ori);
  if (!ok) return resp(403, {detail: 'Origen no permitido'}, '');
  if (+(req.headers.get('content-length') || 0) > 30_000_000) return resp(413, {detail: 'Solicitud demasiado grande'}, ori);

  // La ruta después de /servicios (Supabase entrega /functions/v1/servicios/… o /servicios/…)
  const ruta = new URL(req.url).pathname.replace(/^.*?\/servicios(?=\/|$)/, '') || '/', qs = new URL(req.url).searchParams;
  const leer = async () => { try { return await req.json(); } catch (e) { throw error(400, 'Solicitud no válida'); } };
  const usuario = async () => {
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const u = jwt ? await deps.getUser(jwt).catch(() => null) : null;
    if (!u || !u.id) throw error(401, 'Tu sesión expiró. Vuelve a iniciar sesión.');
    return u;
  };
  const cuotaIa = async u => {
    const lim = parseInt(env.FOLIA_IA_DIARIO || '100', 10), n = await deps.db.ia.usar(u.id, new Date().toISOString().slice(0, 10));
    if (n > lim) throw error(429, `Llegaste al límite de ${lim} consultas de IA por hoy. Vuelve a intentarlo mañana.`);
  };
  const conIa = () => { if (!env.ANTHROPIC_API_KEY) throw error(503, 'El asistente no está configurado (falta ANTHROPIC_API_KEY en Supabase).'); };
  const M = req.method;

  try {
    /* ---- Portal: rutas públicas ---- */
    let m = ruta.match(/^\/portal\/([A-Za-z0-9_-]{6,20})(\/solicitudes)?$/);
    if (m && m[1] !== 'solicitudes') {
      const p = await deps.db.portal.porCodigo(m[1]);
      if (!p) throw error(404, 'Este enlace de facturación no existe o ya no está activo.');
      if (!m[2] && M === 'GET') return resp(200, {nombre: p.nombre}, ori);
      if (m[2] && M === 'POST') {
        const d = solicitudValida(await leer());
        const em = p.emisor || '';
        if (await deps.db.sol.count(p.owner, em) >= MAX_PENDIENTES) throw error(429, 'El negocio tiene muchas solicitudes pendientes. Inténtalo más tarde.');
        if (await deps.db.sol.existeTicket(p.owner, em, d.ticket)) throw error(409, 'Ya recibimos una solicitud para ese ticket.');
        await deps.db.sol.insert({id: codigoNuevo() + codigoNuevo(), owner: p.owner, emisor: em, ticket: d.ticket, data: d});
        return resp(201, {ok: true}, ori);
      }
      throw error(405, 'Método no permitido');
    }

    /* ---- Todo lo demás requiere sesión ---- */
    const u = await usuario();

    if (ruta === '/portal' && M === 'GET') {
      const em = emisorDe(qs.get('emisor')), p = await deps.db.portal.get(u.id, em), out = p ? {codigo: p.codigo, nombre: p.nombre} : {};
      if (!p && em) { const h = await deps.db.portal.get(u.id, ''); if (h) out.heredado = {codigo: h.codigo, nombre: h.nombre}; }
      return resp(200, out, ori);
    }
    if (ruta === '/portal' && M === 'PUT') {
      const b = await leer(), nombre = String(b.nombre || '').trim(), em = emisorDe(b.emisor);
      if (!nombre || nombre.length > 254) throw error(422, 'Escribe el nombre que verán tus clientes.');
      let prev = await deps.db.portal.get(u.id, em);
      if (!prev && em && b.adoptar === true && await deps.db.portal.get(u.id, '')) {
        await deps.db.portal.adoptar(u.id, em); await deps.db.sol.adoptar(u.id, em); prev = await deps.db.portal.get(u.id, em);
      }
      const codigo = prev ? prev.codigo : codigoNuevo();
      await deps.db.portal.upsert({owner: u.id, emisor: em, codigo, nombre});
      return resp(200, {codigo, nombre}, ori);
    }
    if (ruta === '/portal/solicitudes' && M === 'GET') return resp(200, (await deps.db.sol.list(u.id, emisorDe(qs.get('emisor')))).map(r => Object.assign({}, r.data, {id: r.id, creada: r.creada})), ori);
    m = ruta.match(/^\/portal\/solicitudes\/([A-Za-z0-9_-]{1,64})$/);
    if (m && M === 'DELETE') { await deps.db.sol.del(u.id, m[1]); return resp(204, {}, ori); }

    if (ruta === '/mapas/ruta' && M === 'POST') {
      const b = await leer(), pts = Array.isArray(b.puntos) ? b.puntos : [];
      if (pts.length < 2 || pts.length > 25) throw error(422, 'Indica entre 2 y 25 ubicaciones.');
      const puntos = pts.map(p => ({texto: String(p.texto || '').slice(0, 400), calle: String(p.calle || '').slice(0, 200), colonia: String(p.colonia || '').slice(0, 200), cp: String(p.cp || '').slice(0, 5), municipio: String(p.municipio || '').slice(0, 150), estado: String(p.estado || '').slice(0, 100)}));
      const google = !!env.GOOGLE_MAPS_API_KEY;
      const tramos = (google ? await rutaGoogle(deps, puntos) : await rutaOsm(deps, puntos)).map(t => Math.round(t * 100) / 100);
      return resp(200, {tramos_km: tramos, total_km: Math.round(tramos.reduce((a, t) => a + t, 0) * 100) / 100, fuente: google ? 'Google Maps (Routes API)' : 'OpenStreetMap (Nominatim + OSRM)'}, ori);
    }

    if (ruta === '/ia/chat' && M === 'POST') {
      conIa(); const b = await leer();
      const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-20).filter(x => x && ['user', 'assistant'].includes(x.role) && typeof x.content === 'string' && x.content.trim()).map(x => ({role: x.role, content: x.content.slice(0, 4000)}));
      if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw error(400, 'Falta la pregunta.');
      await cuotaIa(u);
      const r = await preguntarClaude(deps, {system: IA_INSTRUCCIONES + '\n\nContexto de la pantalla (JSON): ' + JSON.stringify(b.contexto || {}).slice(0, 4000), messages: msgs, effort: 'low'});
      return resp(200, {respuesta: r.rechazo ? 'No puedo ayudarte con esa pregunta. Intenta reformularla o consulta a tu contador.' : (r.texto || 'No obtuve respuesta. Inténtalo de nuevo.')}, ori);
    }
    if (ruta === '/ia/borrador' && M === 'POST') {
      conIa(); const b = await leer(), texto = String(b.texto || '').trim();
      if (texto.length < 3 || texto.length > 2000) throw error(422, 'Escribe la factura en 3 a 2,000 caracteres.');
      await cuotaIa(u);
      const r = await preguntarClaude(deps, {system: BORRADOR_INSTRUCCIONES, messages: [{role: 'user', content: texto}], effort: 'low', schema: BORRADOR_ESQUEMA});
      if (r.rechazo) throw error(422, 'No se pudo interpretar ese texto. Escríbelo de otra forma.');
      return resp(200, r.json, ori);
    }
    if (ruta === '/ia/mercancias' && M === 'POST') {
      conIa(); const b = await leer();
      let contenido;
      if (b.pdf) {
        if (typeof b.pdf !== 'string' || b.pdf.length > 28_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b.pdf.slice(0, 2000))) throw error(422, 'El PDF no es válido.');
        contenido = [{type: 'document', source: {type: 'base64', media_type: 'application/pdf', data: b.pdf.replace(/\s/g, '')}}, {type: 'text', text: `Factura de la mercancía (${String(b.nombre || 'factura.pdf').slice(0, 200)}). Extrae los conceptos y estima el peso de cada uno.`}];
      } else if (Array.isArray(b.items) && b.items.length && b.items.length <= 200) {
        contenido = 'Mercancías (en este orden):\n' + JSON.stringify(b.items.map(i => ({clave: String(i.clave || '').slice(0, 8), descripcion: String(i.descripcion || '').slice(0, 1000), cantidad: Number(i.cantidad) || 0, claveUnidad: String(i.claveUnidad || '').slice(0, 3)})));
      } else throw error(400, 'Envía la lista de mercancías o el PDF de la factura.');
      await cuotaIa(u);
      const r = await preguntarClaude(deps, {system: MERC_INSTRUCCIONES, messages: [{role: 'user', content: contenido}], effort: 'medium', schema: MERC_ESQUEMA});
      if (r.rechazo) throw error(422, 'No se pudo procesar esta factura.');
      return resp(200, r.json, ori);
    }
    throw error(404, 'Ruta no encontrada');
  } catch (e) {
    if (e && e.publico) return resp(e.status || 400, {detail: e.message}, ori);
    console.error('servicios', M, ruta, e && e.name);   // nunca el cuerpo: puede llevar datos fiscales
    return resp(500, {detail: 'Error interno del servidor.'}, ori);
  }
}
export {solicitudValida};
