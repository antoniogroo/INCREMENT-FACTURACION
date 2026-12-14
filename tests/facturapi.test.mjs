// Pruebas del adaptador de Facturapi (supabase/functions/pac/facturapi.js) con una API simulada.
// Ejecuta: node tests/facturapi.test.mjs   (Node 20 o superior; no necesita dependencias)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {manejar} from '../supabase/functions/pac/handler.js';
import {aFacturapi, aRetencionFacturapi, cifrar, descifrar} from '../supabase/functions/pac/facturapi.js';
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
const PAGO = Object.assign({}, base, {CfdiType: 'P', Items: undefined, Currency: 'XXX', Receiver: {Rfc: 'XIA190128J61', Name: 'XENON INDUSTRIAL ARTICLES', CfdiUse: 'CP01', FiscalRegime: '601', TaxZipCode: '76343'},
  Pagos: [{FechaPago: '2026-12-01T10:00:00', FormaDePagoP: '03', MonedaP: 'MXN', TipoCambioP: 1, Monto: 1160, NumOperacion: 'SPEI123',
    DoctoRelacionado: [{IdDocumento: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', Serie: 'A', Folio: '101', MonedaDR: 'MXN', EquivalenciaDR: 1, NumParcialidad: 1, ImpSaldoAnt: 2320, ImpPagado: 1160, ImpSaldoInsoluto: 1160, ObjetoImpDR: '02',
      Impuestos: [{BaseDR: 1000, ImpuestoDR: '002', TipoFactorDR: 'Tasa', TasaOCuotaDR: 0.16, ImporteDR: 160, Retencion: false}]}]}]});
await prueba('complemento de pagos: del nodo pago20 al formato de Facturapi', () => {
  const o = aFacturapi(PAGO);
  assert.equal(o.type, 'P'); assert.equal(o.items, undefined); assert.equal(o.use, undefined); assert.equal(o.customer.tax_id, 'XIA190128J61');
  const [pg] = o.complements[0].data; assert.equal(o.complements[0].type, 'pago');
  assert.equal(pg.payment_form, '03'); assert.equal(pg.date, '2026-12-01T10:00:00-06:00'); assert.equal(pg.numOperacion, 'SPEI123');
  assert.deepEqual(pg.related_documents[0], {uuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', amount: 1160, installment: 1, last_balance: 2320, taxability: '02', taxes: [{base: 1000, type: 'IVA', rate: 0.16, withholding: false}], series: 'A', folio_number: 101});
});
await prueba('impuestos locales por concepto', () => {
  const o = aFacturapi(Object.assign({}, base, {Items: [Object.assign({}, base.Items[0], {LocalTaxes: [{Name: 'ISH', Rate: 0.03, Base: 1000, IsRetention: false}, {Name: 'Cedular', Rate: 0.01, Base: 1000, IsRetention: true}]})]}));
  assert.deepEqual(o.items[0].product.local_taxes, [{type: 'ISH', rate: 0.03, base: 1000, withholding: false}, {type: 'Cedular', rate: 0.01, base: 1000, withholding: true}]);
});
const RET = {Issuer: {Rfc: 'EKU9003173C9'}, CveRetenc: '01', DescRetenc: '', Receptor: {Rfc: 'XIA190128J61', Nombre: 'XENON INDUSTRIAL ARTICLES', Regimen: '601', CodigoPostal: '76343', Email: ''},
  Periodo: {MesIni: 11, MesFin: 11, Ejercicio: 2026}, Totales: {MontoTotOperacion: 10000, MontoTotExent: 0, ImpRetenidos: [{BaseRet: 10000, Impuesto: '001', MontoRet: 1000, TipoPagoRet: '04'}, {BaseRet: 10000, Impuesto: '002', MontoRet: 1066.67, TipoPagoRet: '01'}]}};
await prueba('CFDI de retenciones al formato de Facturapi', () => {
  assert.deepEqual(aRetencionFacturapi(RET), {customer: {legal_name: 'XENON INDUSTRIAL ARTICLES', tax_id: 'XIA190128J61', tax_system: '601', address: {zip: '76343'}}, cve_retenc: '01', periodo: {mes_ini: 11, mes_fin: 11, ejerc: 2026},
    totales: {monto_tot_operacion: 10000, monto_tot_exent: 0, imp_retenidos: [{base_ret: 10000, impuesto: 'ISR', monto_ret: 1000, tipo_pago_ret: '04'}, {base_ret: 10000, impuesto: 'IVA', monto_ret: 1066.67, tipo_pago_ret: '01'}]}});
});
await prueba('cifra y descifra la llave Live; sin secreto no se guarda', async () => {
  const c = await cifrar(LIVE, SECRETO); assert.ok(!c.includes(LIVE)); assert.equal(await descifrar(c, SECRETO), LIVE);
  await assert.rejects(descifrar(c, 'otro-secreto-de-cifrado-largo-999')); await assert.rejects(cifrar(LIVE, ''), /FOLIA_CIFRADO/);
});

/* ---------- Función completa con Facturapi simulado ---------- */
const filas = {csd: [], timbres: [], orgs: [], fiel: []}, llamadas = [], logs = [];
console.error = (...a) => logs.push(a.join(' '));
const env = {FOLIA_ORIGINS: 'https://app.ejemplo.mx', PAC_PROVEEDOR: 'facturapi', FACTURAPI_USER_KEY: USER, FOLIA_CIFRADO: SECRETO};
const json = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: {'content-type': 'application/json'}});
const deps = {
  env, leerCertificado,
  getUser: async jwt => ({tokA: {id: 'A'}, tokB: {id: 'B'}})[jwt] || null,
  db: {
    csd: {list: async (o, a) => filas.csd.filter(r => r.owner === o && r.ambiente === a), otros: async (o, rfc) => filas.csd.filter(r => r.rfc === rfc && r.owner !== o).length, borrar: async (o, rfc) => { filas.csd = filas.csd.filter(r => !(r.owner === o && r.rfc === rfc)); }, upsert: async r => { filas.csd = filas.csd.filter(x => !(x.owner === r.owner && x.rfc === r.rfc && x.ambiente === r.ambiente)).concat([r]); }},
    timbres: {insert: async r => filas.timbres.push(Object.assign({creado: new Date().toISOString()}, r)), contarDesde: async (o, a, desde) => filas.timbres.filter(t => t.owner === o && t.ambiente === a && t.creado >= desde).length, get: async (o, id) => filas.timbres.find(t => t.owner === o && t.pac_id === id) || null, update: async (o, id, c) => Object.assign(filas.timbres.find(t => t.pac_id === id), c)},
    fiel: {list: async o => filas.fiel.filter(r => r.owner === o), upsert: async r => { filas.fiel = filas.fiel.filter(x => !(x.owner === r.owner && x.rfc === r.rfc)).concat([r]); }, borrar: async (o, rfc) => { filas.fiel = filas.fiel.filter(r => !(r.owner === o && r.rfc === rfc)); }},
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
    if (m === 'GET' && ruta === 'organizations/org_1') return json({id: 'org_1', is_production_ready: false, pending_steps: [{type: 'manifiesto', description: 'Firma la carta manifiesto'}, {type: 'legal', description: 'Completa los datos fiscales'}], certificate: {has_certificate: true, expires_at: '2029-05-31T00:00:00Z'}, legal: {legal_name: 'ESCUELA KEMPER URGATE', tax_system: '601', address: {zip: '64000'}}});
    if (m === 'GET' && ruta === 'organizations/org_1/apikeys/test') return json(TEST);
    if (m === 'PUT' && ruta === 'organizations/org_1/fiel') { assert.ok(opt.body instanceof FormData); return opt.body.get('password') === 'fiel123' ? json({id: 'org_1'}) : json({message: 'Contraseña de la e.firma incorrecta'}, 400); }
    if (m === 'GET' && ruta.startsWith('invoices?')) {
      assert.equal(auth, 'Bearer ' + LIVE, 'la descarga masiva usa la llave Live');
      const q = new URLSearchParams(ruta.split('?')[1]); globalThis.ULTIMA_Q = q;
      const rec = q.get('issuer_type') === 'receiving';
      return json({page: +q.get('page'), total_pages: 2, total_results: 101, data: [{id: rec ? 'sat_1' : 'inv_1', uuid: 'CCCCCCCC-0000-0000-0000-000000000001', date: '2026-11-03T10:00:00Z', type: 'I', total: 1160, currency: 'MXN', status: 'valid', cancellation_status: 'none', series: 'B', folio_number: 7,
        issuer_info: {tax_id: 'XIA190128J61', legal_name: 'XENON INDUSTRIAL ARTICLES'}, customer: {tax_id: 'XIA190128J61', legal_name: 'XENON INDUSTRIAL ARTICLES'}}]});
    }
    if (m === 'GET' && ruta === 'invoices/sat_1/xml') return new Response('<cfdi:Comprobante Total="1160"/>');
    if (m === 'DELETE' && ruta === 'organizations/org_1/certificate') return json({id: 'org_1'});
    if (m === 'PUT' && ruta === 'organizations/org_1/apikeys/live') return json(LIVE);
    if (ruta.startsWith('invoices')) assert.ok([`Bearer ${TEST}`, `Bearer ${LIVE}`].includes(auth), 'las facturas usan la llave de la organización');
    if (m === 'POST' && ruta === 'invoices') { const b = JSON.parse(opt.body); if (b.type === 'P') assert.equal(b.complements[0].type, 'pago'); else assert.equal(b.items[0].product.tax_included, false); if (b.type === 'T') assert.equal(b.complements[0].data.IdCCP, CP.IdCCP); return json({id: 'inv_1', uuid: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', status: 'valid', total: 1160, stamp: {date: '2026-11-30T18:00:00'}}); }
    if (m === 'GET' && ruta === 'invoices/inv_1/pdf') return new Response(new Uint8Array([37, 80, 68, 70, 45]), {headers: {'content-type': 'application/pdf'}});
    if (m === 'GET' && ruta === 'invoices/inv_1/cancellation_receipt/xml') return new Response('<Acuse/>');
    if (m === 'GET' && ruta === 'invoices/inv_1/xml') return new Response('<cfdi:Comprobante Total="1160"/>', {headers: {'content-type': 'application/xml'}});
    if (m === 'POST' && ruta === 'retentions') { const b = JSON.parse(opt.body); assert.equal(b.cve_retenc, '01'); return json({id: 'rt_1', uuid: 'BBBBBBBB-BBBB-CCCC-DDDD-EEEEEEEEEEEE', status: 'valid'}); }
    if (m === 'GET' && ruta === 'retentions/rt_1/xml') return new Response('<retenciones:Retenciones/>');
    if (m === 'DELETE' && ruta.startsWith('retentions/rt_1?')) return json({id: 'rt_1', status: 'canceled'});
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
await prueba('la llave se limpia de espacios y comillas; un 401 dice qué secreto revisar', async () => {
  env.FACTURAPI_USER_KEY = '  "' + USER + '"\r\n'; assert.equal((await pedir({accion: 'estado'})).status, 200, 'llave pegada con comillas y salto de línea'); env.FACTURAPI_USER_KEY = USER;
  const f = deps.fetch; deps.fetch = async () => new Response(JSON.stringify({message: 'La user key proporcionada no es válida'}), {status: 401});
  try { const r = await pedir(Object.assign({accion: 'csd_guardar', rfc: 'EKU9003173C9', cer, key, password: '12345678a'}, {nombre: 'X', regimen: '601', cp: '64000'}), 'tokB'); assert.equal(r.status, 422); assert.match(r.j.error, /FACTURAPI_USER_KEY/); }
  finally { deps.fetch = f; }
});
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
await prueba('si el XML no baja, se reintenta y se responde sin XML, sin volver a timbrar', async () => {
  const orig = deps.fetch; deps.esperar = false; llamadas.length = 0;
  deps.fetch = async (url, opt) => url.endsWith('invoices/inv_1/xml') ? (llamadas.push('GET xml falla'), new Response('{}', {status: 503})) : orig(url, opt);
  const r = await pedir({accion: 'timbrar', cfdi: base});
  deps.fetch = orig; delete deps.esperar;
  assert.equal(r.status, 200); assert.equal(r.j.xml, ''); assert.equal(r.j.id, 'inv_1');
  assert.equal(llamadas.filter(l => l.startsWith('POST invoices')).length, 1); assert.equal(llamadas.filter(l => l === 'GET xml falla').length, 3);
});
await prueba('timbra una Carta Porte con Facturapi', async () => {
  const r = await pedir({accion: 'timbrar', cfdi: Object.assign({}, base, {CfdiType: 'T', CartaPorte: CP})}); assert.equal(r.status, 200);
  assert.equal((await pedir({accion: 'timbrar', cfdi: Object.assign({}, base, {CartaPorte: 'x'})})).status, 400);
  filas.timbres.splice(1);
});
await prueba('timbra un complemento de pagos con Facturapi', async () => {
  const r = await pedir({accion: 'timbrar', cfdi: PAGO}); assert.equal(r.status, 200);
  assert.equal((await pedir({accion: 'timbrar', cfdi: Object.assign({}, PAGO, {Pagos: []})})).status, 400);
  filas.timbres.splice(1);
});
await prueba('timbra y cancela una constancia de retenciones', async () => {
  assert.equal((await pedir({accion: 'retencion', ret: RET}, 'tokB')).status, 403, 'otro usuario no usa el CSD ajeno');
  const r = await pedir({accion: 'retencion', ret: RET}); assert.equal(r.status, 200); assert.equal(r.j.id, 'ret:rt_1'); assert.match(r.j.xml, /Retenciones/);
  const c = await pedir({accion: 'cancelar', pacId: 'ret:rt_1', motivo: '02'}); assert.equal(c.status, 200); assert.equal(c.j.estado, 'Cancelado');
  filas.timbres.splice(1);
});
await prueba('descarga los archivos originales del PAC solo al dueño', async () => {
  const pdf = await pedir({accion: 'descargar', pacId: 'inv_1', formato: 'pdf'}); assert.equal(pdf.status, 200); assert.equal(Buffer.from(pdf.j.archivo, 'base64').toString(), '%PDF-'); assert.equal(pdf.j.mime, 'application/pdf');
  const xml = await pedir({accion: 'descargar', pacId: 'inv_1', formato: 'xml'}); assert.match(Buffer.from(xml.j.archivo, 'base64').toString(), /Comprobante/);
  assert.match(Buffer.from((await pedir({accion: 'descargar', pacId: 'inv_1', formato: 'acuse_xml'})).j.archivo, 'base64').toString(), /Acuse/);
  assert.equal((await pedir({accion: 'descargar', pacId: 'inv_1', formato: 'pdf'}, 'tokB')).status, 404, 'no se descargan comprobantes ajenos');
  assert.equal((await pedir({accion: 'descargar', pacId: 'inv_1', formato: 'zip'})).status, 400);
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
await prueba('al eliminar un emisor: el CSD ajeno se conserva y el propio se retira del PAC', async () => {
  filas.csd.push({owner: 'B', rfc: 'EKU9003173C9', ambiente: 'pruebas', no_certificado: '1'});
  llamadas.length = 0;
  let r = await pedir({accion: 'csd_borrar', rfc: 'EKU9003173C9'});
  assert.equal(r.status, 200); assert.equal(r.j.retirado, false, 'B también lo usa'); assert.ok(!llamadas.some(l => l.includes('certificate')));
  assert.ok(!filas.csd.some(c => c.owner === 'A'), 'se borran los dos ambientes de A'); assert.ok(filas.csd.some(c => c.owner === 'B'));
  r = await pedir({accion: 'csd_borrar', rfc: 'EKU9003173C9'}, 'tokB');
  assert.equal(r.j.retirado, true); assert.deepEqual(llamadas, ['DELETE organizations/org_1/certificate sk_user']);
  assert.equal((await pedir({accion: 'csd_borrar', rfc: 'EKU9003173C9'}, 'tokB')).j.retirado, false, 'sin CSD propio no toca el PAC');
  assert.equal((await pedir({accion: 'csd_borrar', rfc: 'malo'})).status, 400);
});
await prueba('e.firma: rechaza un CSD y guarda la FIEL solo como metadatos', async () => {
  const fielB = {accion: 'fiel_guardar', rfc: 'EKU9003173C9', cer, key, password: 'fiel123'};
  assert.equal((await pedir(fielB)).status, 400, 'el CSD de pruebas no es una e.firma');
  const real = deps.leerCertificado; deps.leerCertificado = b => Object.assign(real(b), {tipo: 'FIEL', hasta: '2030-01-01T00:00:00Z'});
  try {
    assert.equal((await pedir(Object.assign({}, fielB, {password: 'mala'}))).status, 422);
    const r = await pedir(fielB); assert.equal(r.status, 200); assert.equal(filas.fiel.length, 1);
    assert.ok(!JSON.stringify(filas).includes('fiel123') && !JSON.stringify(filas).includes(key.slice(0, 40)));
    const e = await pedir({accion: 'estado'}); assert.equal(e.j.fiel[0].rfc, 'EKU9003173C9'); assert.equal(e.j.descargaMasiva, true);
  } finally { deps.leerCertificado = real; }
});
await prueba('descarga masiva: lista emitidos y recibidos y baja los XML, solo con e.firma propia', async () => {
  const base = {rfc: 'EKU9003173C9', desde: '2026-11-01', hasta: '2026-11-30'};
  assert.equal((await pedir(Object.assign({accion: 'sat_listar', tipo: 'recibidos'}, base), 'tokB')).status, 403, 'sin e.firma propia no hay acceso');
  const r = await pedir(Object.assign({accion: 'sat_listar', tipo: 'recibidos', page: 2}, base));
  assert.equal(r.status, 200); assert.equal(r.j.paginas, 2); assert.equal(r.j.items[0].emisor.rfc, 'XIA190128J61'); assert.equal(r.j.items[0].estado, 'Vigente');
  assert.equal(ULTIMA_Q.get('issuer_type'), 'receiving'); assert.equal(ULTIMA_Q.get('sat_imported'), 'true'); assert.equal(ULTIMA_Q.get('page'), '2'); assert.equal(ULTIMA_Q.get('date[gte]'), '2026-11-01T00:00:00.000Z');
  await pedir(Object.assign({accion: 'sat_listar', tipo: 'emitidos'}, base)); assert.equal(ULTIMA_Q.get('issuer_type'), 'issuing'); assert.equal(ULTIMA_Q.get('sat_imported'), null, 'emitidos incluye lo timbrado en Facturapi');
  assert.equal((await pedir(Object.assign({accion: 'sat_listar', tipo: 'emitidos'}, base, {desde: '2026-12-01'}))).status, 400, 'periodo invertido');
  const x = await pedir({accion: 'sat_xml', rfc: 'EKU9003173C9', ids: ['sat_1', 'nada']}); assert.equal(x.status, 200); assert.match(x.j.xmls[0].xml, /Comprobante/); assert.ok(x.j.xmls[1].error);
  assert.equal((await pedir({accion: 'sat_xml', rfc: 'EKU9003173C9', ids: ['../x']})).status, 400);
  assert.equal((await pedir({accion: 'sat_xml', rfc: 'EKU9003173C9', ids: Array(26).fill('a')})).status, 400);
});
await prueba('estado de la organización: pendientes para producción, solo del RFC propio', async () => {
  filas.csd.push({owner: 'A', rfc: 'EKU9003173C9', ambiente: 'pruebas', no_certificado: '1'});
  const r = await pedir({accion: 'org_estado', rfc: 'EKU9003173C9'}); assert.equal(r.status, 200);
  assert.equal(r.j.registrada, true); assert.equal(r.j.listo, false); assert.deepEqual(r.j.pendientes.map(p => p.type), ['manifiesto', 'legal']); assert.equal(r.j.csd.cargado, true); assert.equal(r.j.legal.regimen, '601');
  assert.equal((await pedir({accion: 'org_estado', rfc: 'XIA190128J61'})).status, 403, 'RFC sin CSD propio');
  assert.equal((await pedir({accion: 'org_estado', rfc: 'malo'})).status, 400);
});
await prueba('los registros de error nunca llevan el CSD, la contraseña ni llaves', () => { const t = logs.join(' '); assert.ok(!t.includes('12345678a') && !t.includes('sk_')); });
console.log(`\n${ok} pruebas correctas`);
