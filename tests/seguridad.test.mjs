// Pruebas de la función de timbrado (supabase/functions/pac) y del lector de certificados.
// Ejecuta: node tests/seguridad.test.mjs   (Node 20 o superior; no necesita dependencias)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {manejar, inicioDiaMx, limiteDiario} from '../supabase/functions/pac/handler.js';
import {leerCertificado} from '../supabase/functions/_shared/certsat.js';

const dir = new URL('./fixtures/', import.meta.url);
const cerBytes = fs.readFileSync(new URL('EKU9003173C9.cer', dir)), keyBytes = fs.readFileSync(new URL('EKU9003173C9.key', dir));
const cer = cerBytes.toString('base64'), key = keyBytes.toString('base64');
let ok = 0; const prueba = async (nombre, fn) => { await fn(); ok++; console.log('✓', nombre); };

await prueba('lee el CSD de pruebas del SAT', () => {
  const c = leerCertificado(cerBytes);
  assert.equal(c.noCertificado, '30001000000400002434'); assert.equal(c.rfc, 'EKU9003173C9'); assert.equal(c.tipo, 'CSD'); assert.ok(c.emisorSAT);
});
await prueba('rechaza un .key o datos que no son certificado', () => {
  assert.throws(() => leerCertificado(keyBytes), /no parece un certificado/); assert.throws(() => leerCertificado(Buffer.from('hola')), /no es un certificado/);
});
await prueba('la copia del navegador (src/certsat.js) da el mismo resultado', () => {
  const ctx = {TextDecoder, Uint8Array, Date}; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/certsat.js', import.meta.url), 'utf8') + '\nthis.f = leerCertificado;', ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.f(new Uint8Array(cerBytes)))), JSON.parse(JSON.stringify(leerCertificado(cerBytes))));
});

const filas = {csd: [], timbres: []}, logs = [];
console.error = (...a) => logs.push(a.join(' '));
const deps = {
  env: {FOLIA_ORIGINS: 'https://app.ejemplo.mx', FACTURAMA_USUARIO: 'u', FACTURAMA_PASSWORD: 'p'}, leerCertificado,
  getUser: async jwt => ({tokA: {id: 'A'}, tokB: {id: 'B'}})[jwt] || null,
  db: {csd: {list: async (o, a) => filas.csd.filter(r => r.owner === o && r.ambiente === a), otros: async (o, rfc) => filas.csd.filter(r => r.rfc === rfc && r.owner !== o).length, borrar: async (o, rfc) => { filas.csd = filas.csd.filter(r => !(r.owner === o && r.rfc === rfc)); }, upsert: async r => { filas.csd = filas.csd.filter(x => !(x.owner === r.owner && x.rfc === r.rfc)).concat([r]); }},
       timbres: {insert: async r => filas.timbres.push(Object.assign({creado: new Date().toISOString()}, r)), contarDesde: async (o, a, desde) => filas.timbres.filter(t => t.owner === o && t.ambiente === a && t.creado >= desde).length, get: async (o, id) => filas.timbres.find(t => t.owner === o && t.pac_id === id) || null, update: async (o, id, c) => Object.assign(filas.timbres.find(t => t.pac_id === id), c)}},
  fetch: async (url, opt) => {
    assert.equal(opt.headers.Authorization, 'Basic ' + Buffer.from('u:p').toString('base64'));
    assert.ok(url.startsWith('https://apisandbox.facturama.mx/'), 'por omisión usa el ambiente de pruebas');
    if (url.endsWith('api-lite/csds')) { const b = JSON.parse(opt.body); const bien = b.PrivateKeyPassword === '12345678a'; return new Response(JSON.stringify(bien ? {} : {Message: 'Contraseña incorrecta'}), {status: bien ? 200 : 400}); }
    if (url.includes('api-lite/csds/')) return new Response('{}', {status: 404});
    if (url.endsWith('api-lite/3/cfdis')) return new Response(JSON.stringify({Id: 'F1', Complement: {TaxStamp: {Uuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'}}}), {status: 201});
    if (url.includes('cfdi/pdf/issuedLite/')) return new Response(JSON.stringify({Content: Buffer.from('%PDF-').toString('base64')}));
    if (url.includes('cfdi/xml/issuedLite/')) return new Response(JSON.stringify({Content: Buffer.from('<x/>').toString('base64')}));
    if (opt.method === 'DELETE') return new Response(JSON.stringify({Status: 'canceled'}));
    return new Response('{}', {status: 500});
  }
};
const pedir = async (body, {jwt = 'tokA', origin = 'https://app.ejemplo.mx', method = 'POST'} = {}) => {
  const r = await manejar(new Request('https://x/functions/v1/pac', {method, headers: Object.assign({'content-type': 'application/json', origin}, jwt ? {authorization: 'Bearer ' + jwt} : {}), body: method === 'POST' ? JSON.stringify(body) : undefined}), deps);
  return {status: r.status, cors: r.headers.get('access-control-allow-origin'), j: r.status === 204 ? null : await r.json()};
};
await prueba('CORS solo para el origen de la aplicación', async () => { assert.equal((await pedir({accion: 'estado'}, {origin: 'https://malo.com'})).status, 403); assert.equal((await pedir(null, {method: 'OPTIONS'})).cors, 'https://app.ejemplo.mx'); });
await prueba('sin sesión no hay acceso', async () => assert.equal((await pedir({accion: 'estado'}, {jwt: ''})).status, 401));
await prueba('no acepta un CSD de otro RFC', async () => assert.equal((await pedir({accion: 'csd_guardar', rfc: 'XIA190128J61', cer, key, password: '12345678a'})).status, 400));
await prueba('el PAC valida la contraseña', async () => assert.equal((await pedir({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: 'mala'})).status, 422));
await prueba('guarda el CSD en el PAC y solo metadatos en la base', async () => {
  const r = await pedir({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: '12345678a'});
  assert.equal(r.status, 200); assert.equal(r.j.csd.no_certificado, '30001000000400002434');
  assert.ok(!JSON.stringify(filas).includes('12345678a') && !JSON.stringify(filas).includes(key.slice(0, 40)));
});
await prueba('otro usuario no puede timbrar con ese RFC', async () => assert.equal((await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]}}, {jwt: 'tokB'})).status, 403));
await prueba('el dueño sí timbra y se registra el timbre', async () => { const r = await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]}}); assert.equal(r.status, 200); assert.equal(r.j.uuid, 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'); assert.equal(filas.timbres.length, 1); });
await prueba('con Facturama la Carta Porte se rechaza en vez de timbrarse sin complemento', async () => assert.equal((await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}], CartaPorte: {Ubicaciones: [], Mercancias: {}}}})).status, 422));
await prueba('con Facturama, pagos, retenciones e impuestos locales se rechazan', async () => {
  assert.equal((await pedir({accion: 'timbrar', cfdi: {CfdiType: 'P', Issuer: {Rfc: 'EKU9003173C9'}, Pagos: [{}]}})).status, 422);
  assert.equal((await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{LocalTaxes: [{}]}]}})).status, 422);
  assert.equal((await pedir({accion: 'retencion', ret: {Issuer: {Rfc: 'EKU9003173C9'}, Receptor: {}, Totales: {ImpRetenidos: []}}})).status, 422);
});
await prueba('con Facturama no hay descarga masiva desde Folia', async () => {
  assert.equal((await pedir({accion: 'sat_listar', rfc: 'EKU9003173C9', tipo: 'recibidos', desde: '2026-11-01', hasta: '2026-11-30'})).status, 422);
  assert.equal((await pedir({accion: 'fiel_guardar', rfc: 'EKU9003173C9', cer, key, password: 'x'})).status, 422);
});
await prueba('descarga el PDF del PAC solo al dueño', async () => {
  const r = await pedir({accion: 'descargar', pacId: 'F1', formato: 'pdf'}); assert.equal(r.status, 200); assert.equal(Buffer.from(r.j.archivo, 'base64').toString(), '%PDF-');
  assert.equal((await pedir({accion: 'descargar', pacId: 'F1', formato: 'pdf'}, {jwt: 'tokB'})).status, 404);
});
await prueba('otro usuario no puede cancelar lo ajeno', async () => assert.equal((await pedir({accion: 'cancelar', pacId: 'F1', motivo: '02'}, {jwt: 'tokB'})).status, 404));
await prueba('motivo 01 exige el UUID sustituto', async () => assert.equal((await pedir({accion: 'cancelar', pacId: 'F1', motivo: '01'})).status, 400));
await prueba('el dueño cancela', async () => assert.equal((await pedir({accion: 'cancelar', pacId: 'F1', motivo: '02'})).status, 200));
await prueba('el día del límite empieza a la medianoche de la Ciudad de México', () => {
  assert.equal(inicioDiaMx(new Date('2026-12-10T05:59:00Z')).toISOString(), '2026-12-09T06:00:00.000Z');
  assert.equal(inicioDiaMx(new Date('2026-12-10T06:00:00Z')).toISOString(), '2026-12-10T06:00:00.000Z');
  assert.equal(limiteDiario({}), 200); assert.equal(limiteDiario({FOLIA_LIMITE_TIMBRES_DIA: '0'}), 0); assert.equal(limiteDiario({FOLIA_LIMITE_TIMBRES_DIA: 'x'}), 200);
});
await prueba('límite diario: al llegar al tope no se llama al PAC', async () => {
  const cfdi = {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]};
  filas.timbres.push({owner: 'A', rfc: 'EKU9003173C9', ambiente: 'pruebas', pac_id: 'AYER', creado: new Date(Date.now() - 2 * 86400e3).toISOString()});
  filas.timbres.push({owner: 'A', rfc: 'EKU9003173C9', ambiente: 'produccion', pac_id: 'PROD', creado: new Date().toISOString()});
  deps.env.FOLIA_LIMITE_TIMBRES_DIA = '2';
  // Hoy, en pruebas, A lleva 1 (el de ayer y el de producción no cuentan): el 2.º pasa y el 3.º se rechaza
  assert.equal((await pedir({accion: 'timbrar', cfdi})).status, 200);
  const antes = filas.timbres.length, r = await pedir({accion: 'timbrar', cfdi});
  assert.equal(r.status, 429); assert.match(r.j.error, /límite de 2 timbres/); assert.equal(filas.timbres.length, antes);
  assert.equal((await pedir({accion: 'retencion', ret: {Issuer: {Rfc: 'EKU9003173C9'}, Receptor: {}, Totales: {ImpRetenidos: []}}})).status, 422, 'retenciones: Facturama las rechaza antes');
  deps.env.FOLIA_LIMITE_TIMBRES_DIA = '0';
  assert.equal((await pedir({accion: 'timbrar', cfdi})).status, 200, '0 desactiva el límite');
  delete deps.env.FOLIA_LIMITE_TIMBRES_DIA;
});
await prueba('límite diario: si la base no responde, no se timbra', async () => {
  const orig = deps.db.timbres.contarDesde; deps.db.timbres.contarDesde = async () => { throw new Error('db caída'); };
  const r = await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]}});
  deps.db.timbres.contarDesde = orig; assert.equal(r.status, 500);
});
await prueba('si el XML no baja, responde con éxito, sin XML y con el timbre registrado (no invita a timbrar de nuevo)', async () => {
  const orig = deps.fetch, llamadas = []; deps.esperar = false;
  deps.fetch = async (url, opt) => { llamadas.push(url); if (url.includes('cfdi/xml/issuedLite/')) return new Response('{}', {status: 500}); return orig(url, opt); };
  const antes = filas.timbres.length, r = await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]}});
  deps.fetch = orig;
  assert.equal(r.status, 200); assert.equal(r.j.xml, ''); assert.equal(r.j.uuid, 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE');
  assert.equal(filas.timbres.length, antes + 1); assert.equal(llamadas.filter(u => u.includes('cfdi/xml/')).length, 3, 'reintenta 3 veces');
  assert.equal(llamadas.filter(u => u.endsWith('api-lite/3/cfdis')).length, 1, 'timbra una sola vez');
});
await prueba('si la base no registra el timbre, igual responde con éxito', async () => {
  const orig = deps.db.timbres.insert; deps.db.timbres.insert = async () => { throw new Error('db caída'); };
  const r = await pedir({accion: 'timbrar', cfdi: {Issuer: {Rfc: 'EKU9003173C9'}, Items: [{}]}});
  deps.db.timbres.insert = orig; delete deps.esperar;
  assert.equal(r.status, 200); assert.ok(r.j.xml.length > 0);
});
await prueba('al eliminar el emisor se retira su CSD de Facturama', async () => {
  const r = await pedir({accion: 'csd_borrar', rfc: 'EKU9003173C9'}); assert.equal(r.status, 200); assert.equal(r.j.retirado, true); assert.equal(filas.csd.length, 0);
});
await prueba('los registros de error nunca llevan el CSD ni la contraseña', () => assert.ok(!logs.join(' ').includes('12345678a')));
console.log(`\n${ok} pruebas correctas`);
