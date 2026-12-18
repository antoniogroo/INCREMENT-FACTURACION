// Pruebas de la función "servicios" (supabase/functions/servicios): IA, portal de autofacturación y mapas.
// Ejecuta: node tests/servicios.test.mjs   (Node 20 o superior; no necesita dependencias)
import assert from 'node:assert/strict';
import {manejar} from '../supabase/functions/servicios/handler.js';

let ok = 0; const prueba = async (nombre, fn) => { await fn(); ok++; console.log('✓', nombre); };
const logs = []; console.error = (...a) => logs.push(a.join(' '));
const T = {portales: [], sol: [], uso: {}}, llamadas = [], red = [];
let respuestaClaude = {stop_reason: 'end_turn', content: [{type: 'text', text: 'Ve a Cobros.'}]};
const env = {FOLIA_ORIGINS: 'https://app.ejemplo.mx', ANTHROPIC_API_KEY: 'sk-ant-prueba', FOLIA_IA_DIARIO: '3'};
const deps = {
  env,
  getUser: async jwt => ({tokA: {id: 'A'}, tokB: {id: 'B'}})[jwt] || null,
  claude: async p => { llamadas.push(p); return typeof respuestaClaude === 'function' ? respuestaClaude(p) : respuestaClaude; },
  dormir: async () => {},
  fetch: async (url, opt = {}) => {
    red.push(url);
    if (url.startsWith('https://nominatim.openstreetmap.org/')) return new Response(JSON.stringify([{lon: '-100.3', lat: '25.6'}]));
    if (url.startsWith('https://router.project-osrm.org/')) return new Response(JSON.stringify({code: 'Ok', routes: [{legs: [{distance: 725123}]}]}));
    if (url.startsWith('https://routes.googleapis.com/')) { assert.equal(opt.headers['X-Goog-Api-Key'], 'g-key'); return new Response(JSON.stringify({routes: [{legs: [{distanceMeters: 730000}]}]})); }
    return new Response('{}', {status: 500});
  },
  db: {
    portal: {get: async (o, e) => T.portales.find(p => p.owner === o && (p.emisor || '') === e) || null, porCodigo: async c => T.portales.find(p => p.codigo === c) || null,
      upsert: async r => { T.portales = T.portales.filter(p => !(p.owner === r.owner && (p.emisor || '') === r.emisor)).concat([r]); },
      adoptar: async (o, e) => { T.portales.forEach(p => { if (p.owner === o && (p.emisor || '') === '') p.emisor = e; }); }},
    sol: {list: async (o, e) => T.sol.filter(s => s.owner === o && (s.emisor || '') === e), count: async (o, e) => T.sol.filter(s => s.owner === o && (s.emisor || '') === e).length,
      existeTicket: async (o, e, t) => T.sol.some(s => s.owner === o && (s.emisor || '') === e && s.ticket === t),
      insert: async r => T.sol.push(Object.assign({creada: '2026-12-01T10:00:00'}, r)), del: async (o, id) => { T.sol = T.sol.filter(s => !(s.owner === o && s.id === id)); },
      adoptar: async (o, e) => { T.sol.forEach(s => { if (s.owner === o && (s.emisor || '') === '') s.emisor = e; }); }},
    ia: {usar: async (o, dia) => (T.uso[o + dia] = (T.uso[o + dia] || 0) + 1)},
  },
};
const pedir = async (metodo, ruta, body, {jwt = 'tokA', origin = 'https://app.ejemplo.mx', prefijo = '/functions/v1/servicios'} = {}) => {
  const r = await manejar(new Request('https://x.supabase.co' + prefijo + ruta, {method: metodo, headers: Object.assign({'content-type': 'application/json', origin}, jwt ? {authorization: 'Bearer ' + jwt} : {}), body: body && !['GET', 'HEAD'].includes(metodo) ? JSON.stringify(body) : undefined}), deps);
  return {status: r.status, cors: r.headers.get('access-control-allow-origin'), j: r.status === 204 ? null : await r.json()};
};

await prueba('CORS solo para el origen de la aplicación', async () => {
  assert.equal((await pedir('POST', '/ia/chat', {}, {origin: 'https://malo.com'})).status, 403);
  assert.equal((await pedir('OPTIONS', '/ia/chat')).cors, 'https://app.ejemplo.mx');
});
await prueba('las rutas privadas exigen sesión; las del portal público no', async () => {
  for (const [m, r] of [['POST', '/ia/chat'], ['POST', '/ia/borrador'], ['POST', '/ia/mercancias'], ['POST', '/mapas/ruta'], ['GET', '/portal'], ['GET', '/portal/solicitudes']]) assert.equal((await pedir(m, r, {}, {jwt: ''})).status, 401, r);
  assert.equal((await pedir('GET', '/portal/NOEXISTE1', null, {jwt: ''})).status, 404);
});
await prueba('portal: se crea, recibe solicitudes públicas y solo el dueño las ve y borra', async () => {
  const p = await pedir('PUT', '/portal', {nombre: 'Tacos Kemper'}); assert.equal(p.status, 200); assert.ok(p.j.codigo.length >= 8);
  const p2 = await pedir('PUT', '/portal', {nombre: 'Tacos Kemper SA'}); assert.equal(p2.j.codigo, p.j.codigo, 'el enlace no cambia al renombrar');
  const c = p.j.codigo;
  assert.deepEqual((await pedir('GET', '/portal/' + c, null, {jwt: ''})).j, {nombre: 'Tacos Kemper SA'});
  const sol = {ticket: 'T-100', total: 580, rfc: 'xia190128j61', nombre: 'Xenon Industrial Articles', regimen: '601', cp: '76343', uso: 'G03', email: 'compras@xenon.mx'};
  assert.equal((await pedir('POST', `/portal/${c}/solicitudes`, sol, {jwt: ''})).status, 201);
  assert.equal((await pedir('POST', `/portal/${c}/solicitudes`, sol, {jwt: ''})).status, 409, 'ticket repetido');
  assert.equal((await pedir('POST', `/portal/${c}/solicitudes`, Object.assign({}, sol, {ticket: 'T-2', rfc: 'MALO'}), {jwt: ''})).status, 422);
  assert.equal((await pedir('POST', `/portal/${c}/solicitudes`, Object.assign({}, sol, {ticket: 'T-3', total: -1}), {jwt: ''})).status, 422);
  const l = await pedir('GET', '/portal/solicitudes'); assert.equal(l.j.length, 1); assert.equal(l.j[0].rfc, 'XIA190128J61'); assert.equal(l.j[0].nombre, 'XENON INDUSTRIAL ARTICLES');
  assert.equal((await pedir('GET', '/portal/solicitudes', null, {jwt: 'tokB'})).j.length, 0, 'otro usuario no ve solicitudes ajenas');
  await pedir('DELETE', '/portal/solicitudes/' + l.j[0].id, null, {jwt: 'tokB'}); assert.equal(T.sol.length, 1, 'otro usuario no borra lo ajeno');
  assert.equal((await pedir('DELETE', '/portal/solicitudes/' + l.j[0].id)).status, 204); assert.equal(T.sol.length, 0);
});
await prueba('portal por empresa: cada emisor tiene su enlace y sus solicitudes; el anterior se hereda', async () => {
  T.portales = []; T.sol = [];
  const viejo = await pedir('PUT', '/portal', {nombre: 'Portal de antes'});
  const sol = {ticket: 'V-1', total: 100, rfc: 'XIA190128J61', nombre: 'XENON INDUSTRIAL ARTICLES', regimen: '601', cp: '76343', uso: 'G03', email: '', forma: '01'};
  assert.equal((await pedir('POST', `/portal/${viejo.j.codigo}/solicitudes`, sol, {jwt: ''})).status, 201);
  const g1 = await pedir('GET', '/portal?emisor=em1'); assert.equal(g1.j.codigo, undefined); assert.deepEqual(g1.j.heredado, {codigo: viejo.j.codigo, nombre: 'Portal de antes'});
  const a = await pedir('PUT', '/portal', {nombre: 'Empresa Uno', emisor: 'em1', adoptar: true}); assert.equal(a.j.codigo, viejo.j.codigo, 'conserva el enlace');
  assert.equal((await pedir('GET', '/portal/solicitudes?emisor=em1')).j.length, 1, 'se lleva sus solicitudes');
  const b = await pedir('PUT', '/portal', {nombre: 'Empresa Dos', emisor: 'em2'}); assert.notEqual(b.j.codigo, a.j.codigo);
  assert.equal((await pedir('GET', '/portal?emisor=em2')).j.heredado, undefined, 'el anterior ya tiene dueño');
  assert.equal((await pedir('POST', `/portal/${b.j.codigo}/solicitudes`, sol, {jwt: ''})).status, 201, 'mismo ticket en otra empresa');
  assert.equal((await pedir('GET', '/portal/solicitudes?emisor=em2')).j.length, 1);
  assert.equal((await pedir('GET', '/portal/solicitudes?emisor=em1')).j.length, 1, 'no se mezclan');
  assert.deepEqual((await pedir('GET', '/portal/' + b.j.codigo, null, {jwt: ''})).j, {nombre: 'Empresa Dos'});
  assert.equal((await pedir('GET', '/portal?emisor=../x')).status, 422);
  T.portales = []; T.sol = [];
});
await prueba('asistente: Claude Opus 5.5, esfuerzo bajo, contexto acotado y respuesta en texto', async () => {
  llamadas.length = 0;
  const r = await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: '¿Cómo registro un pago?'}], contexto: {vista: 'pagos'}});
  assert.equal(r.status, 200); assert.equal(r.j.respuesta, 'Ve a Cobros.');
  const p = llamadas[0]; assert.equal(p.model, 'claude-opus-5-5'); assert.equal(p.output_config.effort, 'low'); assert.equal(p.output_config.format, undefined); assert.match(p.system, /"vista":"pagos"/);
  assert.equal((await pedir('POST', '/ia/chat', {messages: [{role: 'assistant', content: 'hola'}]})).status, 400, 'falta la pregunta');
  respuestaClaude = {stop_reason: 'refusal', content: []};
  assert.match((await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'x'}]})).j.respuesta, /No puedo ayudarte/);
});
await prueba('límite diario de IA por usuario', async () => {
  respuestaClaude = {stop_reason: 'end_turn', content: [{type: 'text', text: 'ok'}]};
  assert.equal((await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'tercera'}]})).status, 200, 'la tercera del día aún entra');
  const r = await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'cuarta'}]}); assert.equal(r.status, 429); assert.match(r.j.detail, /límite de 3/);
  assert.equal((await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'otra'}]}, {jwt: 'tokB'})).status, 200, 'cada usuario tiene su cuota');
});
await prueba('borrador desde texto con salida estructurada', async () => {
  respuestaClaude = p => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({cliente: 'Xenon', conceptos: [{descripcion: 'Consultoría', cantidad: 1, precioUnitario: 1000}], metodoPago: 'PUE', formaPago: '03', nota: ''})}]});
  llamadas.length = 0;
  const r = await pedir('POST', '/ia/borrador', {texto: 'Consultoría a Xenon por 1000 más IVA'}, {jwt: 'tokB'});
  assert.equal(r.status, 200); assert.equal(r.j.conceptos[0].precioUnitario, 1000);
  assert.equal(llamadas[0].output_config.format.type, 'json_schema'); assert.deepEqual(llamadas[0].output_config.format.schema.required, ['cliente', 'conceptos', 'metodoPago', 'formaPago', 'nota']);
  assert.equal((await pedir('POST', '/ia/borrador', {texto: 'x'}, {jwt: 'tokB'})).status, 422);
});
await prueba('mercancías: PDF como documento y esfuerzo medio', async () => {
  respuestaClaude = {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({mercancias: [], nota: ''})}]};
  T.uso = {}; llamadas.length = 0;
  const r = await pedir('POST', '/ia/mercancias', {pdf: Buffer.from('%PDF-1.4').toString('base64'), nombre: 'f.pdf'});
  assert.equal(r.status, 200); const c = llamadas[0].messages[0].content;
  assert.equal(c[0].type, 'document'); assert.equal(c[0].source.media_type, 'application/pdf'); assert.equal(llamadas[0].output_config.effort, 'medium');
  assert.equal((await pedir('POST', '/ia/mercancias', {})).status, 400);
  respuestaClaude = {stop_reason: 'end_turn', content: [{type: 'text', text: '{incompleto'}]};
  assert.equal((await pedir('POST', '/ia/mercancias', {items: [{clave: '1', descripcion: 'a', cantidad: 1}]})).status, 502);
});
await prueba('la clave de Anthropic pegada con espacios o comillas también sirve', async () => {
  env.ANTHROPIC_API_KEY = ' "sk-ant-prueba" '; T.uso = {}; respuestaClaude = {stop_reason: 'end_turn', content: [{type: 'text', text: 'ok'}]};
  assert.equal((await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'x'}]})).status, 200);
});
await prueba('sin clave de Anthropic, la IA responde 503 con un mensaje claro', async () => {
  delete env.ANTHROPIC_API_KEY; const r = await pedir('POST', '/ia/chat', {messages: [{role: 'user', content: 'x'}]}); assert.equal(r.status, 503); assert.match(r.j.detail, /ANTHROPIC_API_KEY/); env.ANTHROPIC_API_KEY = 'k';
});
await prueba('mapas: OpenStreetMap por omisión y Google si hay clave', async () => {
  const puntos = [{texto: 'Apodaca, NL', cp: '66600', municipio: 'Apodaca', estado: 'NLE'}, {texto: 'El Marqués, QRO', cp: '76343', municipio: 'El Marqués', estado: 'QUE'}];
  let r = await pedir('POST', '/mapas/ruta', {puntos}); assert.equal(r.status, 200); assert.equal(r.j.total_km, 725.12); assert.match(r.j.fuente, /OpenStreetMap/);
  env.GOOGLE_MAPS_API_KEY = 'g-key'; r = await pedir('POST', '/mapas/ruta', {puntos}, {prefijo: '/servicios'}); assert.equal(r.j.total_km, 730); assert.match(r.j.fuente, /Google/); delete env.GOOGLE_MAPS_API_KEY;
  assert.equal((await pedir('POST', '/mapas/ruta', {puntos: [puntos[0]]})).status, 422);
});
await prueba('errores internos sin datos de la solicitud en los registros', async () => {
  const antes = deps.db.portal.get; deps.db.portal.get = async () => { throw new Error('db caída con RFC XIA190128J61'); };
  const r = await pedir('GET', '/portal'); assert.equal(r.status, 500); assert.equal(r.j.detail, 'Error interno del servidor.'); deps.db.portal.get = antes;
  assert.ok(!logs.join(' ').includes('XIA190128J61') && !logs.join(' ').includes('compras@xenon.mx'));
});
console.log(`\n${ok} pruebas correctas`);
