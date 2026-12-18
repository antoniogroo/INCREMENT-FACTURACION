// Pruebas de la consulta real del estatus en el SAT (supabase/functions/pac/consultasat.js y acción sat_estatus).
// Ejecuta: node tests/consultasat.test.mjs   (Node 20 o superior; no necesita dependencias ni red)
import assert from 'node:assert/strict';
import {manejar} from '../supabase/functions/pac/handler.js';
import {expresionSat, leerRespuestaSat, consultarSat, sobreSat, SAT_CONSULTA_URL} from '../supabase/functions/pac/consultasat.js';

let ok = 0; const prueba = async (nombre, fn) => { await fn(); ok++; console.log('✓', nombre); };
const resp = (estado, esCanc, estCanc, efos, codigo = 'S - Comprobante obtenido satisfactoriamente.') => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><ConsultaResponse xmlns="http://tempuri.org/"><ConsultaResult xmlns:a="http://schemas.datacontract.org/2004/07/Sat.Cfdi.Negocio.ConsultaCfdi.Servicio" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><a:CodigoEstatus>${codigo}</a:CodigoEstatus>${esCanc ? `<a:EsCancelable>${esCanc}</a:EsCancelable>` : '<a:EsCancelable/>'}<a:Estado>${estado}</a:Estado>${estCanc ? `<a:EstatusCancelacion>${estCanc}</a:EstatusCancelacion>` : '<a:EstatusCancelacion/>'}${efos ? `<a:ValidacionEFOS>${efos}</a:ValidacionEFOS>` : '<a:ValidacionEFOS/>'}</ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`;
const Q = {re: 'EKU9003173C9', rr: 'XIA190128J61', tt: '0000001160.000000', id: '5fb2822e-396d-4725-8521-cdc4bdd20ccf', fe: 'abc+/12='};

await prueba('arma la expresión impresa y rechaza datos inválidos', () => {
  assert.equal(expresionSat(Q), '?re=EKU9003173C9&rr=XIA190128J61&tt=0000001160.000000&id=5FB2822E-396D-4725-8521-CDC4BDD20CCF&fe=abc+/12=');
  assert.equal(expresionSat({...Q, fe: ''}), '?re=EKU9003173C9&rr=XIA190128J61&tt=0000001160.000000&id=5FB2822E-396D-4725-8521-CDC4BDD20CCF');
  for (const malo of [{re: 'X'}, {rr: 'abc'}, {id: 'no-uuid'}, {tt: '12,5'}, {tt: '1<2'}, {fe: '<script>'}]) assert.equal(expresionSat({...Q, ...malo}), null);
});
await prueba('el sobre SOAP escapa el & de la expresión y de RFC con &', () => {
  const s = sobreSat(expresionSat({...Q, re: 'A&B010101AB1'}));
  assert.ok(s.includes('?re=A&amp;B010101AB1&amp;rr=')); assert.ok(!/&(?!amp;)/.test(s.replace(/<[^>]+>/g, '')));
});
await prueba('lee la respuesta del SAT (vigente, cancelado, en proceso, no encontrado)', () => {
  assert.deepEqual(leerRespuestaSat(resp('Vigente', 'Cancelable con aceptación', '', '200')), {CodigoEstatus: 'S - Comprobante obtenido satisfactoriamente.', Estado: 'Vigente', EsCancelable: 'Cancelable con aceptación', EstatusCancelacion: '', ValidacionEFOS: '200'});
  assert.equal(leerRespuestaSat(resp('Cancelado', 'Cancelable sin aceptación', 'Cancelado sin aceptación', '200')).EstatusCancelacion, 'Cancelado sin aceptación');
  assert.equal(leerRespuestaSat(resp('Vigente', 'Cancelable con aceptación', 'En proceso', '200')).EstatusCancelacion, 'En proceso');
  const nf = leerRespuestaSat(resp('No Encontrado', '', '', '', 'N - 602: Comprobante no encontrado.'));
  assert.equal(nf.Estado, 'No Encontrado'); assert.equal(nf.EsCancelable, '');
  assert.throws(() => leerRespuestaSat('<html>error</html>'), /no se pudo leer/);
});
await prueba('consulta al servicio del SAT con SOAPAction y la expresión', async () => {
  let visto;
  const r = await consultarSat(async (url, opt) => { visto = {url, opt}; return new Response(resp('Vigente', 'No cancelable', '', '200')); }, expresionSat(Q));
  assert.equal(visto.url, SAT_CONSULTA_URL); assert.equal(visto.opt.method, 'POST'); assert.equal(visto.opt.headers.SOAPAction, '"http://tempuri.org/IConsultaCFDIService/Consulta"');
  assert.ok(visto.opt.body.includes('5FB2822E-396D-4725-8521-CDC4BDD20CCF')); assert.equal(r.EsCancelable, 'No cancelable');
  await assert.rejects(consultarSat(async () => new Response('x', {status: 500}), expresionSat(Q)), /respondió 500/);
  await assert.rejects(consultarSat(async () => { throw new Error('red'); }, expresionSat(Q)), /No se pudo conectar/);
});

const llamadas = [];
const deps = {
  env: {FOLIA_ORIGINS: 'https://app.ejemplo.mx'},  // sin PAC configurado: la consulta al SAT funciona igual
  getUser: async jwt => (jwt === 'tokA' ? {id: 'A'} : null),
  db: {}, leerCertificado: () => ({}),
  fetch: async (url, opt) => { llamadas.push(url); assert.equal(url, SAT_CONSULTA_URL); return new Response(opt.body.includes('CDC4BDD20CCF') ? resp('Cancelado', 'Cancelable sin aceptación', 'Cancelado sin aceptación', '200') : resp('Vigente', 'Cancelable con aceptación', '', '200')); }
};
const pedir = async (body, jwt = 'tokA') => { const r = await manejar(new Request('https://x/functions/v1/pac', {method: 'POST', headers: Object.assign({'content-type': 'application/json', origin: 'https://app.ejemplo.mx'}, jwt ? {authorization: 'Bearer ' + jwt} : {}), body: JSON.stringify(body)}), deps); return {status: r.status, j: await r.json()}; };

await prueba('sat_estatus requiere sesión', async () => assert.equal((await pedir({accion: 'sat_estatus', consultas: [Q]}, '')).status, 401));
await prueba('sat_estatus consulta cada comprobante en el SAT aunque no haya PAC configurado', async () => {
  const r = await pedir({accion: 'sat_estatus', consultas: [Q, {...Q, id: 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE'}, {...Q, rr: 'malo'}]});
  assert.equal(r.status, 200); assert.equal(r.j.resultados.length, 3); assert.equal(llamadas.length, 2);
  assert.equal(r.j.resultados[0].id, '5FB2822E-396D-4725-8521-CDC4BDD20CCF'); assert.equal(r.j.resultados[0].Estado, 'Cancelado'); assert.equal(r.j.resultados[0].EstatusCancelacion, 'Cancelado sin aceptación');
  assert.equal(r.j.resultados[1].Estado, 'Vigente'); assert.match(r.j.resultados[2].error, /no válidos/);
});
await prueba('sat_estatus limita el tamaño del lote', async () => {
  assert.equal((await pedir({accion: 'sat_estatus', consultas: []})).status, 400);
  assert.equal((await pedir({accion: 'sat_estatus', consultas: Array(21).fill(Q)})).status, 400);
});
console.log(`\n${ok} pruebas correctas`);
