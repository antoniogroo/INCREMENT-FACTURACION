// Pruebas del adaptador de Facturapi (supabase/functions/pac/facturapi.js) con una API simulada.
// Ejecuta: node tests/facturapi.test.mjs   (Node 20 o superior; no necesita dependencias)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {manejar} from '../supabase/functions/pac/handler.js';
import {aFacturapi, cifrar, descifrar} from '../supabase/functions/pac/facturapi.js';
import {leerCertificado} from '../supabase/functions/_shared/certsat.js';

const dir = new URL('./fixtures/', import.meta.url);
const cer = fs.readFileSync(new URL('EKU9003173C9.cer', dir)).toString('base64'), key = fs.readFileSync(new URL('EKU9003173C9.key', dir)).toString('base64');
let ok = 0; const prueba = async (nombre, fn) => { await fn(); ok++; console.log('✓', nombre); };
const USER = 'sk_user_PRUEBA', TEST = 'sk_test_ORG1', LIVE = 'sk_live_ORG1', SECRETO = 'un-secreto-de-cifrado-largo-123';

/* ---------- Traducción del comprobante ---------- */
const base = {
  CfdiType: 'I', Currency: 'MXN', ExpeditionPlace: '64000', Folio: '101', Serie: 'A', Exportation: '01', PaymentForm: '03', PaymentMethod: 'PUE',
  Issuer: {Rfc: 'EKU9003173C9', Name: 'ESCUELA KEMPER URGATE', FiscalRegime: '601'},
  Receiver: {Rfc: 'XIA190128J61', Name: 'XENON INDUSTRIAL ARTICLES', CfdiUse: 'G03', FiscalRegime: '601', TaxZipCode: '76343'},
  Items: [
    {ProductCode: '81111500', Description: 'Consultoría', UnitCode: 'E48', Unit: 'Servicio', Quantity: 2, UnitPrice: 500, Subtotal: 1000, TaxObject: '02', Total: 1053.33,
      Taxes: [{Name: 'IVA', Base: 1000, Rate: 0.16, Total: 160, IsRetention: false}, {Name: 'ISR', Base: 1000, Rate: 0.1, Total: 100, IsRetention: true}, {Name: 'IVA', Base: 1000, Rate: 0.106667, Total: 106.67, IsRetention: true}]},
    {ProductCode: '01010101', Description: 'Libro', UnitCode: 'H87', Quantity: 1, UnitPrice: 200, Subtotal: 200, Discount: 20, TaxObject: '02', Total: 180, Taxes: [{Name: 'IVA Exento', Base: 180, Rate: 0, Total: 0, IsRetention: false}]},
    {ProductCode: '50202306', Description: 'Refresco', UnitCode: 'H87', Quantity: 1, UnitPrice: 100, Subtotal: 100, TaxObject: '02', Total: 124.64,
      Taxes: [{Name: 'IEPS', Base: 100, Rate: 0.08, Total: 8, IsRetention: false}, {Name: 'IVA', Base: 108, Rate: 0.16, Total: 17.28, IsRetention: false}]},
    {ProductCode: '84111506', Description: 'Sin objeto', UnitCode: 'E48', Quantity: 1, UnitPrice: 50, Subtotal: 50, TaxObject: '01', Total: 50},
  ],
};
await prueba('traduce conceptos e impuestos al formato de Facturapi', () => {
  const o = aFacturapi(base);
  assert.equal(o.type, 'I'); assert.equal(o.use, 'G03'); assert.equal(o.payment_form, '03'); assert.equal(o.payment_method, 'PUE');
  assert.deepEqual(o.customer, {legal_name: 'XENON INDUSTRIAL ARTICLES', tax_id: 'XIA190128J61', tax_system: '601', address: {zip: '76343'}});
  assert.deepEqual(o.address, {zip: '64000'}); assert.equal(o.series, 'A'); assert.equal(o.folio_number, 101);
  const [a, b, c, d] = o.items;
  assert.equal(a.quantity, 2); assert.equal(a.product.price, 500); assert.equal(a.product.tax_included, false, 'el precio va sin impuestos');
  assert.deepEqual(a.product.taxes, [{type: 'IVA', rate: 0.16, factor: 'Tasa', withholding: false}, {type: 'ISR', rate: 0.1, factor: 'Tasa', withholding: true}, {type: 'IVA', rate: 0.106667, factor: 'Tasa', withholding: true}]);
  assert.deepEqual(b.product.taxes, [{type: 'IVA', factor: 'Exento'}]); assert.equal(b.discount, 20);
  assert.equal(c.product.taxes[0].ieps_mode, 'sum_before_taxes', 'el IEPS forma parte de la base del IVA');
  assert.deepEqual(d.product.taxes, [], 'sin impuestos explícitos Facturapi agregaría IVA 16 %'); assert.equal(d.product.taxability, '01');
});
await prueba('factura global, extranjero, moneda, relacionados y traslado', () => {
  const g = aFacturapi(Object.assign({}, base, {Receiver: {Rfc: 'XAXX010101000', Name: 'PUBLICO EN GENERAL', CfdiUse: 'S01', FiscalRegime: '616', TaxZipCode: '64000'}, GlobalInformation: {Periodicity: '04', Months: '11', Year: 2026}}));
  assert.deepEqual(g.global, {periodicity: 'month', months: '11', year: 2026}); assert.equal(g.customer.tax_system, '616');
  const x = aFacturapi(Object.assign({}, base, {Currency: 'USD', ExchangeRate: 18.25, Receiver: {Rfc: 'XEXX010101000', Name: 'ACME INC', CfdiUse: 'S01', FiscalRegime: '616', TaxZipCode: '64000', TaxResidence: 'USA', TaxRegistrationNumber: '123456789'}}));
  assert.deepEqual(x.customer, {legal_name: 'ACME INC', tax_id: '123456789', address: {country: 'USA'}}); assert.equal(x.exchange, 18.25); assert.equal(x.currency, 'USD');
  const e = aFacturapi(Object.assign({}, base, {CfdiType: 'E', Relations: {Type: '01', Cfdis: [{Uuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'}]}}));
  assert.deepEqual(e.related_documents, [{relationship: '01', documents: ['AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE']}]);
  const t = aFacturapi(Object.assign({}, base, {CfdiType: 'T'})); assert.equal(t.payment_form, undefined); assert.equal(t.payment_method, undefined);
});
const CP = {IdCCP: 'CCC5A2B3-1D4E-4F60-8A7B-9C0D1E2F3A4B', TranspInternac: 'No', TotalDistRec: 250,
  Ubicaciones: [{TipoUbicacion: 'Origen', IDUbicacion: 'OR000001', RFCRemitenteDestinatario: 'EKU9003173C9', FechaHoraSalidaLlegada: '2026-12-02T08:00:00', Domicilio: {Estado: 'NLE', Pais: 'MEX', CodigoPostal: '64000'}},
    {TipoUbicacion: 'Destino', IDUbicacion: 'DE000001', RFCRemitenteDestinatario: 'XIA190128J61', FechaHoraSalidaLlegada: '2026-12-02T14:00:00', DistanciaRecorrida: 250, Domicilio: {Estado: 'COA', Pais: 'MEX', CodigoPostal: '25000'}}],
  Mercancias: {PesoBrutoTotal: 1200, UnidadPeso: 'KGM', NumTotalMercancias: 1, Mercancia: [{BienesTransp: '31181701', Descripcion: 'Cajas', Cantidad: 100, ClaveUnidad: 'H87', PesoEnKg: 1200}],
    Autotransporte: {PermSCT: 'TPXX00', NumPermisoSCT: 'Permiso no contemplado en el catálogo', IdentificacionVehicular: {ConfigVehicular: 'C2', PesoBrutoVehicular: 10, PlacaVM: 'ABC1234', AnioModeloVM: '2022'}, Seguros: {AseguraRespCivil: 'ASEG', PolizaRespCivil: '123'}}},
  FiguraTransporte: [{TipoFigura: '01', RFCFigura: 'VAAM130719H60', NumLicencia: 'LIC123', NombreFigura: 'OPERADOR'}]};
await prueba('Carta Porte: traslado propio e ingreso por flete llevan el complemento', () => {
  const t = aFacturapi(Object.assign({}, base, {CfdiType: 'T', CartaPorte: CP}));
  assert.deepEqual(t.complements, [{type: 'carta_porte', data: CP}]); assert.equal(t.export, undefined, 'el traslado de Facturapi no lleva export'); assert.equal(t.pdf_options.render_carta_porte, true);
  const i = aFacturapi(Object.assign({}, base, {CartaPorte: CP})); assert.equal(i.type, 'I'); assert.equal(i.complements[0].type, 'carta_porte'); assert.equal(i.export, '01');
  assert.equal(aFacturapi(base).complements, undefined);
});
await prueba('cifra y descifra la llave Live; sin secreto no se guarda', async () => {
  const c = await cifrar(LIVE, SECRETO); assert.ok(!c.includes(LIVE)); assert.equal(await descifrar(c, SECRETO), LIVE);
  await assert.rejects(descifrar(c, 'otro-secreto-de-cifrado-largo-999')); await assert.rejects(cifrar(LIVE, ''), /FOLIA_CIFRADO/);
});

/* ---------- Función completa con Facturapi simulado ---------- */
const filas = {csd: [], timbres: [], orgs: []}, llamadas = [], logs = [];
console.error = (...a) => logs.push(a.join(' '));
const env = {FOLIA_ORIGINS: 'https://app.ejemplo.mx', PAC_PROVEEDOR: 'facturapi', FACTURAPI_USER_KEY: USER, FOLIA_CIFRADO: SECRETO};
const json = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json'}});
const deps = {
  env, leerCertificado,
  getUser: async jwt => ({tokA: {id: 'A'}, tokB: {id: 'B'}})[jwt] || null,
  db: {
    csd: {list: async (o, a) => filas.csd.filter(r => r.owner === o && r.ambiente === a), upsert: async r => { filas.csd = filas.csd.filter(x => !(x.owner === r.owner && x.rfc === r.rfc && x.ambiente === r.ambiente)).concat([r]); }},
    timbres: {insert: async r => filas.timbres.push(r), get: async (o, id) => filas.timbres.find(t => t.owner === o && t.pac_id === id) || null, update: async (o, id, c) => Object.assign(filas.timbres.find(t => t.pac_id === id), c)},
    orgs: {get: async (p, rfc) => filas.orgs.find(r => r.proveedor === p && r.rfc === rfc) || null, upsert: async r => { const i = filas.orgs.findIndex(x => x.proveedor === r.proveedor && x.rfc === r.rfc); if (i >= 0) Object.assign(filas.orgs[i], r); else filas.orgs.push(Object.assign({}, r)); }},
  },
  fetch: async (url, opt) => {
    assert.ok(url.startsWith('https://www.facturapi.io/v2/'));
    const ruta = url.slice('https://www.facturapi.io/v2/'.length), auth = opt.headers.Authorization, m = opt.method;
    llamadas.push(`${m} ${ruta.split('?')[0]} ${auth.slice(7, 14)}`);
    if (ruta.startsWith('organizations')) assert.equal(auth, 'Bearer ' + USER, 'las organizaciones se administran con la User Key');
    if (m === 'GET' && ruta.startsWith('organizations?')) return json({data: []});
    if (m === 'POST' && ruta === 'organizations') return json({id: 'org_1'});
    if (m === 'PUT' && ruta === 'organizations/org_1/legal') { const b = JSON.parse(opt.body); assert.equal(b.tax_system, '601'); assert.equal(b.address.zip, '64000'); return json({id: 'org_1'}); }
    if (m === 'PUT' && ruta === 'organizations/org_1/certificate') { assert.ok(opt.body instanceof FormData); const bien = opt.body.get('password') === '12345678a'; return bien ? json({id: 'org_1'}) : json({message: 'La contraseña de la llave privada es incorrecta'}, 400); }
    if (m === 'GET' && ruta === 'organizations/org_1/apikeys/test') return json(TEST);
    if (m === 'PUT' && ruta === 'organizations/org_1/apikeys/live') return json(LIVE);
    if (ruta.startsWith('invoices')) assert.ok([`Bearer ${TEST}`, `Bearer ${LIVE}`].includes(auth), 'las facturas usan la llave de la organización');
    if (m === 'POST' && ruta === 'invoices') { const b = JSON.parse(opt.body); assert.equal(b.items[0].product.tax_included, false); if (b.type === 'T') assert.equal(b.complements[0].data.IdCCP, CP.IdCCP); return json({id: 'inv_1', uuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', status: 'valid', total: 1160, stamp: {date: '2026-11-30T18:00:00'}}); }
    if (m === 'GET' && ruta === 'invoices/inv_1/xml') return new Response('<cfdi:Comprobante Total="1160"/>', {headers: {'content-type': 'application/xml'}});
    if (m === 'DELETE' && ruta.startsWith('invoices/inv_1?')) { assert.ok(ruta.includes('motive=02')); return json({id: 'inv_1', status: 'valid', cancellation_status: 'pending'}); }
    return json({message: 'ruta no simulada ' + m + ' ' + ruta}, 500);
  },
};
const pedir = async (body, jwt = 'tokA') => {
  const r = await manejar(new Request('https://x/functions/v1/pac', {method: 'POST', headers: {'content-type': 'application/json', origin: 'https://app.ejemplo.mx', authorization: 'Bearer ' + jwt}, body: JSON.stringify(body)}), deps);
  return {status: r.status, j: await r.json()};
};
const legal = {nombre: 'ESCUELA KEMPER URGATE', regimen: '601', cp: '64000'};

await prueba('estado informa el proveedor y el ambiente', async () => { const r = await pedir({accion: 'estado'}); assert.equal(r.status, 200); assert.equal(r.j.proveedor, 'facturapi'); assert.equal(r.j.ambiente, 'pruebas'); });
await prueba('sin User Key válida no hay timbrado', async () => {
  env.FACTURAPI_USER_KEY = 'sk_test_ORG1'; assert.equal((await pedir({accion: 'estado'})).status, 503, 'una llave de organización no sirve como User Key'); env.FACTURAPI_USER_KEY = USER;
});
await prueba('exige régimen y código postal del emisor', async () => assert.equal((await pedir({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: '12345678a'})).status, 400));
await prueba('Facturapi valida la contraseña del CSD', async () => { const r = await pedir(Object.assign({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: 'mala'}, legal)); assert.equal(r.status, 422); assert.match(r.j.error, /contraseña/); });
await prueba('crea la organización, sube datos fiscales y CSD; solo guarda metadatos', async () => {
  llamadas.length = 0;
  const r = await pedir(Object.assign({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: '12345678a'}, legal));
  assert.equal(r.status, 200); assert.equal(filas.orgs.length, 1, 'la organización se reutiliza'); assert.equal(filas.orgs[0].org_id, 'org_1');
  assert.deepEqual(llamadas, ['PUT organizations/org_1/legal sk_user', 'PUT organizations/org_1/certificate sk_user']);
  assert.ok(!JSON.stringify(filas).includes('12345678a') && !JSON.stringify(filas).includes(key.slice(0, 40)));
});
await prueba('otro usuario no puede timbrar con ese RFC', async () => assert.equal((await pedir({accion: 'timbrar', cfdi: base}, 'tokB')).status, 403));
await prueba('timbra en pruebas con la llave de prueba de la organización', async () => {
  llamadas.length = 0;
  const r = await pedir({accion: 'timbrar', cfdi: base});
  assert.equal(r.status, 200); assert.equal(r.j.uuid, 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'); assert.equal(r.j.id, 'inv_1'); assert.match(r.j.xml, /Comprobante/);
  assert.deepEqual(llamadas, ['GET organizations/org_1/apikeys/test sk_user', 'POST invoices sk_test', 'GET invoices/inv_1/xml sk_test']);
  assert.equal(filas.timbres[0].pac_id, 'inv_1');
});
await prueba('timbra una Carta Porte con Facturapi', async () => {
  const r = await pedir({accion: 'timbrar', cfdi: Object.assign({}, base, {CfdiType: 'T', CartaPorte: CP})}); assert.equal(r.status, 200);
  assert.equal((await pedir({accion: 'timbrar', cfdi: Object.assign({}, base, {CartaPorte: 'x'})})).status, 400);
  filas.timbres.splice(1);
});
await prueba('otro usuario no puede cancelar lo ajeno; el dueño sí', async () => {
  assert.equal((await pedir({accion: 'cancelar', pacId: 'inv_1', motivo: '02'}, 'tokB')).status, 404);
  const r = await pedir({accion: 'cancelar', pacId: 'inv_1', motivo: '02'}); assert.equal(r.status, 200); assert.match(r.j.estado, /Pendiente/);
});
await prueba('en producción crea la llave Live una vez y la guarda cifrada', async () => {
  env.PAC_AMBIENTE = 'produccion';
  filas.csd.push({owner: 'A', rfc: 'EKU9003173C9', ambiente: 'produccion', no_certificado: '1'});
  llamadas.length = 0;
  assert.equal((await pedir({accion: 'timbrar', cfdi: base})).status, 200);
  assert.ok(filas.orgs[0].llave_live && !filas.orgs[0].llave_live.includes(LIVE), 'la llave Live queda cifrada');
  filas.timbres.length = 0;
  assert.equal((await pedir({accion: 'timbrar', cfdi: base})).status, 200);
  assert.equal(llamadas.filter(l => l.includes('apikeys/live')).length, 1, 'no se crea una llave nueva en cada factura');
  delete env.PAC_AMBIENTE;
});
await prueba('los registros de error nunca llevan el CSD, la contraseña ni llaves', () => { const t = logs.join(' '); assert.ok(!t.includes('12345678a') && !t.includes('sk_')); });
console.log(`\n${ok} pruebas correctas`);
