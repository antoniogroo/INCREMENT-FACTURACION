/* ============ BÓVEDA DE XML: descarga masiva, guardado y reportes ============
   Reúne CFDI emitidos y recibidos de tres fuentes y los trata igual:
     · Folia: lo que emitiste aquí (gratis, al instante).
     · Tu equipo: archivos .xml, paquetes .zip (como los del SAT) o una carpeta completa (gratis).
     · El SAT por medio de Facturapi: con tu e.firma y el servicio "Descarga masiva CFDI" (tiene costo en Facturapi).
   Después: filtros, guardado en la carpeta que elijas (o ZIP) con la estructura que prefieras y reportes en Excel/CSV
   con columnas elegibles y plantillas guardadas. Ideas tomadas de otros sistemas: carpetas RFC/año/mes/tipo, reportes
   de IVA con criterio de flujo (PUE por emisión, PPD por complemento de pago), base para DIOT por proveedor, control de
   PPD sin complemento y aviso de duplicados y cancelados.
   Los XML viven en la memoria de esta pestaña: no se suben a ningún servidor. */

const bovDe = () => { const em = EM(); if (!em) return null; S.bovPor = S.bovPor || {}; return S.bovPor[em.id] || (S.bovPor[em.id] = {docs: [], uuids: new Set(), log: [], f: {desde: '', hasta: '', dir: '', tipo: '', estado: 'Vigente', metodo: '', moneda: '', q: ''}, rep: 'listado', cols: null, pag: 0}); };
const BOV_TIPO = {I: 'Ingreso', E: 'Egreso', P: 'Pago', T: 'Traslado', N: 'Nómina', R: 'Retenciones'};
const tasaIgual = (t, v) => Math.abs(num(t) - v) < 0.0001;

/* ---- Lectura de un XML a un resumen uniforme ---- */
function resumenCfdi(xml, origen, extra = {}) {
  const m = modelCFDI(xml), em = EM(), rfc = String(em.rfc).toUpperCase();
  const uuid = String((m.tfd || {}).UUID || '').toUpperCase();
  if (!uuid) throw new Error('No tiene timbre fiscal (UUID).');
  const er = String(m.emisor.rfc || '').toUpperCase(), rr = String(m.receptor.rfc || '').toUpperCase();
  const dir = er === rfc ? 'Emitido' : rr === rfc ? 'Recibido' : 'Otro RFC';
  const d = {uuid, xml, origen, dir, tipo: m.tipo, version: m.version || '', fecha: String(m.fecha || '').slice(0, 19), serie: m.serie, folio: m.folio,
    emisorRfc: er, emisorNombre: m.emisor.nombre || '', receptorRfc: rr, receptorNombre: m.receptor.nombre || '', uso: m.receptor.uso || '',
    metodo: m.metodoPago || '', forma: m.formaPago || '', moneda: m.moneda || 'MXN', tc: num(m.tipoCambio) || 1, estado: extra.estado || 'Sin verificar',
    subtotal: num(m.subtotal), descuento: num(m.descuento), total: num(m.total), iva16: 0, iva8: 0, iva0Base: 0, exentoBase: 0, ieps: 0, retIva: 0, retIsr: 0, locTras: 0, locRet: 0,
    relacionados: (m.relacionados || []).map(r => r.tipo + ':' + r.uuids.join(' ')).join(' | '), conceptos: m.conceptos || [], pagos: m.pagos || null, cartaPorte: !!m.cp};
  if (m.kind === 'ret') Object.assign(d, {tipo: 'R', total: num((m.totales || {}).MontoTotOperacion), retIsr: m.imps.filter(i => i.ImpuestoRet === '001').reduce((a, i) => a + num(i.MontoRet), 0), retIva: m.imps.filter(i => i.ImpuestoRet === '002').reduce((a, i) => a + num(i.MontoRet), 0)});
  else {
    (m.impuestos.tras || []).forEach(t => {
      if (t.imp === '002') { if (t.factor === 'Exento') d.exentoBase += t.base; else if (tasaIgual(t.tasa, 0.16)) d.iva16 += t.importe; else if (tasaIgual(t.tasa, 0.08)) d.iva8 += t.importe; else if (tasaIgual(t.tasa, 0)) d.iva0Base += t.base; }
      if (t.imp === '003') d.ieps += t.importe;
    });
    (m.impuestos.ret || []).forEach(t => { if (t.imp === '002') d.retIva += t.importe; if (t.imp === '001') d.retIsr += t.importe; });
    if (m.locales) { d.locTras = m.locales.tras.reduce((a, t) => a + num(t.Importe), 0); d.locRet = m.locales.ret.reduce((a, t) => a + num(t.Importe), 0); }
  }
  ['iva16', 'iva8', 'iva0Base', 'exentoBase', 'ieps', 'retIva', 'retIsr'].forEach(k => { d[k] = r2(d[k]); });
  d.totalMxn = r2(d.total * (['MXN', 'XXX'].includes(d.moneda) ? 1 : d.tc));
  d.contraRfc = dir === 'Emitido' ? rr : er; d.contraNombre = dir === 'Emitido' ? d.receptorNombre : d.emisorNombre;
  return d;
}
function bovAgregar(xml, origen, nombre, extra) {
  const B = bovDe();
  try {
    const d = resumenCfdi(xml, origen, extra);
    if (B.uuids.has(d.uuid)) { B.dup = (B.dup || 0) + 1; const prev = B.docs.find(x => x.uuid === d.uuid); if (prev && extra && extra.estado && prev.estado === 'Sin verificar') prev.estado = extra.estado; return 'dup'; }
    B.uuids.add(d.uuid); B.docs.push(d); return 'ok';
  } catch (e) { B.log.unshift(`${nombre || 'XML'}: ${e.message}`); return 'err'; }
}

/* ---- Fuentes ---- */
async function bovDesdeArchivos(files) {
  const B = bovDe(), r = {ok: 0, dup: 0, err: 0};
  for (const f of files) {
    const n = f.webkitRelativePath || f.name;
    if (/\.zip$/i.test(f.name)) {
      let z; try { z = await unzip(await f.arrayBuffer()); } catch (e) { B.log.unshift(`${n}: no es un ZIP válido.`); r.err++; continue; }
      for (const name of z.names.filter(x => /\.xml$/i.test(x))) { try { r[bovAgregar(await z.read(name), 'Archivo', `${n} › ${name}`)]++; } catch (e) { B.log.unshift(`${n} › ${name}: ${e.message}`); r.err++; } }
    } else if (/\.xml$/i.test(f.name)) r[bovAgregar(await f.text(), 'Archivo', n)]++;
  }
  return r;
}
function bovDesdeFolia() {
  const em = EM(), r = {ok: 0, dup: 0, err: 0};
  S.cfdis.filter(c => c.emisorId === em.id && c.xml && !/RfcProvCertif="DEMO/.test(c.xml)).forEach(c => { r[bovAgregar(c.xml, c.pac ? 'Folia' : c.externo ? 'Importado' : 'Folia', c.serie + c.folio, {estado: c.estado || 'Vigente'})]++; });
  return r;
}
function mesesEntre(desde, hasta) {
  const out = []; let [y, m] = desde.split('-').map(Number); const [y2, m2] = hasta.split('-').map(Number);
  while (y < y2 || (y === y2 && m <= m2)) {
    const ini = `${y}-${String(m).padStart(2, '0')}-01`, fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    out.push([ini < desde ? desde : ini, fin > hasta ? hasta : fin]); m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
async function bovDesdeSat({tipos, desde, hasta}, prog) {
  const em = EM(), B = bovDe(), rfc = em.rfc.toUpperCase(), r = {ok: 0, dup: 0, err: 0, avisos: []};
  const pend = [];
  for (const [d1, d2] of mesesEntre(desde, hasta)) for (const tipo of tipos) {
    if (B.cancelar) throw new Error('Descarga detenida.');
    let page = 1, paginas = 1;
    do {
      prog(`Consultando ${tipo} del ${fmtDate(d1)} al ${fmtDate(d2)} (página ${page})…`);
      const j = await pacLlamar('sat_listar', {rfc, tipo, desde: d1, hasta: d2, page});
      paginas = j.paginas || 1;
      if (page === 1 && j.total > 3000) r.avisos.push(`${tipo} de ${d1.slice(0, 7)}: hay ${j.total} comprobantes y Facturapi entrega hasta 3,000 por consulta. Divide ese mes en periodos más cortos.`);
      (j.items || []).forEach(it => { if (it.uuid && B.uuids.has(String(it.uuid).toUpperCase())) r.dup++; else pend.push(it); });
      page++;
    } while (page <= Math.min(paginas, 30));
  }
  for (let i = 0; i < pend.length; i += 25) {
    if (B.cancelar) throw new Error(`Descarga detenida: se guardaron ${r.ok} XML.`);
    prog(`Descargando XML ${Math.min(i + 25, pend.length)} de ${pend.length}…`);
    const lote = pend.slice(i, i + 25), j = await pacLlamar('sat_xml', {rfc, ids: lote.map(x => x.id)});
    (j.xmls || []).forEach(x => { const it = lote.find(y => y.id === x.id) || {}; if (x.xml) r[bovAgregar(x.xml, 'SAT', it.uuid || x.id, {estado: it.estado})]++; else { r.err++; B.log.unshift(`${it.uuid || x.id}: ${x.error}`); } });
  }
  return r;
}

/* ---- Filtros ---- */
function bovFiltrados() {
  const B = bovDe(), f = B.f, q = normH(f.q || '');
  return B.docs.filter(d => (!f.desde || d.fecha.slice(0, 10) >= f.desde) && (!f.hasta || d.fecha.slice(0, 10) <= f.hasta) && (!f.dir || d.dir === f.dir) && (!f.tipo || d.tipo === f.tipo)
    && (!f.estado || d.estado === f.estado || (f.estado === 'Vigente' && d.estado === 'Sin verificar')) && (!f.metodo || d.metodo === f.metodo) && (!f.moneda || d.moneda === f.moneda)
    && (!q || normH([d.uuid, d.serie + d.folio, d.contraRfc, d.contraNombre, d.conceptos.map(c => c.desc).join(' ')].join(' ')).includes(q)))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/* ---- Columnas y reportes ---- */
const COLS_LISTADO = [
  ['fecha', 'Fecha', d => d.fecha.replace('T', ' ')], ['dir', 'Emitido / Recibido', d => d.dir], ['tipo', 'Tipo', d => BOV_TIPO[d.tipo] || d.tipo], ['estado', 'Estado', d => d.estado],
  ['serie', 'Serie', d => d.serie], ['folio', 'Folio', d => d.folio], ['uuid', 'UUID', d => d.uuid],
  ['emisorRfc', 'RFC emisor', d => d.emisorRfc], ['emisorNombre', 'Nombre emisor', d => d.emisorNombre], ['receptorRfc', 'RFC receptor', d => d.receptorRfc], ['receptorNombre', 'Nombre receptor', d => d.receptorNombre],
  ['contraRfc', 'RFC cliente/proveedor', d => d.contraRfc], ['contraNombre', 'Cliente/proveedor', d => d.contraNombre],
  ['uso', 'Uso CFDI', d => d.uso], ['metodo', 'Método de pago', d => d.metodo], ['forma', 'Forma de pago', d => d.forma], ['moneda', 'Moneda', d => d.moneda], ['tc', 'Tipo de cambio', d => d.tc],
  ['subtotal', 'Subtotal', d => d.subtotal], ['descuento', 'Descuento', d => d.descuento], ['iva16', 'IVA 16%', d => d.iva16], ['iva8', 'IVA 8%', d => d.iva8], ['iva0Base', 'Base IVA 0%', d => d.iva0Base], ['exentoBase', 'Base exenta', d => d.exentoBase],
  ['ieps', 'IEPS', d => d.ieps], ['retIva', 'IVA retenido', d => d.retIva], ['retIsr', 'ISR retenido', d => d.retIsr], ['locTras', 'Imp. locales trasladados', d => d.locTras], ['locRet', 'Imp. locales retenidos', d => d.locRet],
  ['total', 'Total', d => d.total], ['totalMxn', 'Total en MXN', d => d.totalMxn], ['relacionados', 'CFDI relacionados', d => d.relacionados], ['cartaPorte', 'Carta Porte', d => d.cartaPorte ? 'Sí' : ''], ['version', 'Versión', d => d.version], ['origen', 'Origen', d => d.origen],
];
const COLS_DEF = ['fecha', 'dir', 'tipo', 'estado', 'serie', 'folio', 'uuid', 'contraRfc', 'contraNombre', 'metodo', 'forma', 'moneda', 'subtotal', 'descuento', 'iva16', 'iva8', 'retIva', 'retIsr', 'total'];
const REPORTES = {
  listado: 'Listado de comprobantes (una fila por CFDI)',
  conceptos: 'Conceptos (una fila por producto o servicio)',
  iva: 'IVA por mes: facturado, cobrado y acreditable',
  rfc: 'Por cliente y proveedor (base para la DIOT)',
  ppd: 'Facturas PPD sin pagar por completo',
  pagos: 'Complementos de pago (detalle por factura)',
  todo: 'Libro completo (todas las hojas)',
};
/* Pagos registrados en los complementos (tipo P) por UUID de factura */
function pagosPorFactura(docs) {
  const mapa = new Map();
  docs.filter(d => d.tipo === 'P' && d.estado !== 'Cancelado' && d.pagos).forEach(p => p.pagos.pagos.forEach(pg => (pg.doctos || []).forEach(dr => {
    const k = String(dr.IdDocumento || '').toUpperCase(), iva = (dr.tras || []).filter(t => t.ImpuestoDR === '002').reduce((a, t) => a + num(t.ImporteDR), 0);
    (mapa.get(k) || mapa.set(k, []).get(k)).push({pago: p, fecha: String(pg.FechaPago || p.fecha).slice(0, 10), forma: pg.FormaDePagoP, moneda: pg.MonedaP, monto: num(pg.Monto), parc: dr.NumParcialidad, ant: num(dr.ImpSaldoAnt), pagado: num(dr.ImpPagado), insoluto: num(dr.ImpSaldoInsoluto), iva, tieneIva: (dr.tras || []).length > 0, serieFolio: (dr.Serie || '') + (dr.Folio || '')});
  })));
  return mapa;
}
function hojaReporte(tipo, docs, cols) {
  const vig = docs.filter(d => d.estado !== 'Cancelado');
  if (tipo === 'listado') { const C = COLS_LISTADO.filter(c => cols.includes(c[0])); return {name: 'Comprobantes', rows: [C.map(c => c[1])].concat(docs.map(d => C.map(c => c[2](d))))}; }
  if (tipo === 'conceptos') {
    const rows = [['Fecha', 'Emitido / Recibido', 'Tipo', 'UUID', 'Serie y folio', 'RFC cliente/proveedor', 'Cliente/proveedor', 'Clave prod/serv', 'No. identificación', 'Descripción', 'Cantidad', 'Clave unidad', 'Unidad', 'Valor unitario', 'Importe', 'Descuento', 'Objeto imp.', 'IVA tasa', 'IVA', 'IEPS', 'IVA retenido', 'ISR retenido']];
    docs.forEach(d => d.conceptos.forEach(c => { const iva = (c.tras || []).find(t => t.imp === '002'); rows.push([d.fecha.slice(0, 10), d.dir, BOV_TIPO[d.tipo] || d.tipo, d.uuid, d.serie + d.folio, d.contraRfc, d.contraNombre, c.clave, c.noIdent, c.desc, num(c.cantidad), c.claveUnidad, c.unidad, num(c.vu), num(c.importe), num(c.descuento), c.objeto, iva ? (iva.factor === 'Exento' ? 'Exento' : num(iva.tasa)) : '', iva ? num(iva.importe) : 0, (c.tras || []).filter(t => t.imp === '003').reduce((a, t) => a + num(t.importe), 0), (c.ret || []).filter(t => t.imp === '002').reduce((a, t) => a + num(t.importe), 0), (c.ret || []).filter(t => t.imp === '001').reduce((a, t) => a + num(t.importe), 0)]); }));
    return {name: 'Conceptos', rows};
  }
  if (tipo === 'iva') {
    // Criterio de flujo: PUE en el mes de emisión; PPD en el mes de su complemento de pago (LIVA arts. 1-B y 5)
    const M = {}, mes = f => String(f).slice(0, 7), add = (k, campo, v) => { M[k] = M[k] || {fact: 0, cob: 0, acr: 0, retCli: 0, retMio: 0}; M[k][campo] = r2(M[k][campo] + v); };
    const signo = d => d.tipo === 'E' ? -1 : 1, iva = d => d.iva16 + d.iva8;
    const pagos = pagosPorFactura(docs);
    vig.filter(d => ['I', 'E'].includes(d.tipo)).forEach(d => {
      const k = mes(d.fecha), s = signo(d);
      if (d.dir === 'Emitido') { add(k, 'fact', s * iva(d)); add(k, 'retCli', s * d.retIva); if (d.metodo !== 'PPD') add(k, 'cob', s * iva(d)); }
      if (d.dir === 'Recibido') { add(k, 'retMio', s * d.retIva); if (d.metodo !== 'PPD') add(k, 'acr', s * iva(d)); }
      if (d.metodo === 'PPD') (pagos.get(d.uuid) || []).forEach(p => { const v = p.tieneIva ? p.iva : (d.total ? iva(d) * p.pagado / d.total : 0); add(mes(p.fecha), d.dir === 'Emitido' ? 'cob' : 'acr', r2(v)); });
    });
    const rows = [['Mes', 'IVA trasladado facturado', 'IVA cobrado (PUE + complementos)', 'IVA acreditable pagado (PUE + complementos)', 'IVA que te retuvieron tus clientes', 'IVA que retuviste a proveedores', 'Diferencia estimada (cobrado − acreditable − retenido por clientes)']];
    Object.keys(M).sort().forEach(k => { const x = M[k]; rows.push([k, x.fact, x.cob, x.acr, x.retCli, x.retMio, r2(x.cob - x.acr - x.retCli)]); });
    rows.push([]); rows.push(['Estimación con los XML cargados y vigentes. No sustituye el cálculo de tu contador: revisa requisitos de deducibilidad, prorrateo y saldos a favor.']);
    return {name: 'IVA por mes', rows};
  }
  if (tipo === 'rfc') {
    const G = {};
    vig.filter(d => ['I', 'E'].includes(d.tipo) && d.dir !== 'Otro RFC').forEach(d => {
      const k = d.dir + '|' + d.contraRfc, s = d.tipo === 'E' ? -1 : 1;
      const g = G[k] = G[k] || {dir: d.dir, rfc: d.contraRfc, nombre: d.contraNombre, nI: 0, nE: 0, base: 0, iva16: 0, iva8: 0, base0: 0, exento: 0, retIva: 0, retIsr: 0, total: 0};
      g[d.tipo === 'E' ? 'nE' : 'nI']++; g.base = r2(g.base + s * (d.subtotal - d.descuento)); ['iva16', 'iva8', 'retIva', 'retIsr'].forEach(c => { g[c] = r2(g[c] + s * d[c]); }); g.base0 = r2(g.base0 + s * d.iva0Base); g.exento = r2(g.exento + s * d.exentoBase); g.total = r2(g.total + s * d.totalMxn);
    });
    const rows = [['Emitido / Recibido', 'RFC', 'Nombre', 'Tipo de tercero (DIOT)', 'Facturas', 'Notas de crédito', 'Base (subtotal − descuento, neto de notas)', 'IVA 16%', 'IVA 8%', 'Base IVA 0%', 'Base exenta', 'IVA retenido', 'ISR retenido', 'Total MXN']];
    Object.values(G).sort((a, b) => a.dir.localeCompare(b.dir) || b.total - a.total).forEach(g => rows.push([g.dir, g.rfc, g.nombre, g.rfc === 'XEXX010101000' ? 'Extranjero' : g.rfc === 'XAXX010101000' ? 'Global' : 'Nacional', g.nI, g.nE, g.base, g.iva16, g.iva8, g.base0, g.exento, g.retIva, g.retIsr, g.total]));
    rows.push([]); rows.push(['Base por devengo (fecha de emisión). Para la DIOT usa el IVA efectivamente pagado: revisa la hoja "IVA por mes" y los complementos.']);
    return {name: 'Por RFC', rows};
  }
  if (tipo === 'ppd') {
    const pagos = pagosPorFactura(docs), hoy = Date.now();
    const rows = [['Emitido / Recibido', 'Fecha', 'Serie y folio', 'UUID', 'RFC cliente/proveedor', 'Cliente/proveedor', 'Moneda', 'Total', 'Pagado según complementos', 'Saldo', 'Última parcialidad', 'Fecha del último pago', 'Días desde la emisión']];
    vig.filter(d => d.tipo === 'I' && d.metodo === 'PPD').forEach(d => {
      const ps = (pagos.get(d.uuid) || []).sort((a, b) => a.fecha.localeCompare(b.fecha)), pagado = r2(ps.reduce((a, p) => a + p.pagado, 0)), saldo = ps.length ? Math.min(r2(d.total - pagado), ps[ps.length - 1].insoluto) : d.total;
      if (saldo > 0.009) rows.push([d.dir, d.fecha.slice(0, 10), d.serie + d.folio, d.uuid, d.contraRfc, d.contraNombre, d.moneda, d.total, pagado, saldo, ps.length ? ps[ps.length - 1].parc : '', ps.length ? ps[ps.length - 1].fecha : '', Math.floor((hoy - new Date(d.fecha).getTime()) / 864e5)]);
    });
    return {name: 'PPD pendientes', rows};
  }
  if (tipo === 'pagos') {
    const rows = [['Emitido / Recibido', 'Fecha de pago', 'UUID del complemento', 'Serie y folio del complemento', 'Forma de pago', 'Moneda', 'Monto del pago', 'UUID de la factura', 'Serie y folio de la factura', 'Parcialidad', 'Saldo anterior', 'Importe pagado', 'Saldo insoluto', 'IVA pagado']];
    pagosPorFactura(docs).forEach((ps, uuid) => ps.forEach(p => rows.push([p.pago.dir, p.fecha, p.pago.uuid, p.pago.serie + p.pago.folio, p.forma, p.moneda, p.monto, uuid, p.serieFolio, num(p.parc), p.ant, p.pagado, p.insoluto, r2(p.iva)])));
    return {name: 'Complementos de pago', rows};
  }
}
function libroReporte(B, docs) {
  const tipos = B.rep === 'todo' ? ['listado', 'conceptos', 'iva', 'rfc', 'ppd', 'pagos'] : [B.rep];
  const hojas = tipos.map(t => hojaReporte(t, docs, B.cols || COLS_DEF));
  const f = B.f, em = EM();
  hojas.push({name: 'Filtros', rows: [['Reporte', REPORTES[B.rep]], ['RFC', em.rfc + ' · ' + em.nombre], ['Generado', nowLocal().replace('T', ' ')], ['Periodo', (f.desde || 'inicio') + ' a ' + (f.hasta || 'hoy')], ['Emitido / Recibido', f.dir || 'Todos'], ['Tipo', BOV_TIPO[f.tipo] || 'Todos'], ['Estado', f.estado || 'Todos'], ['Método de pago', f.metodo || 'Todos'], ['Moneda', f.moneda || 'Todas'], ['Búsqueda', f.q || '—'], ['Comprobantes incluidos', docs.length]]});
  return hojas;
}

/* ---- Guardado en carpeta o ZIP ---- */
function rutaDoc(d, est, nom) {
  const y = d.fecha.slice(0, 4), m = d.fecha.slice(5, 7), lim = s => String(s || '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  const carpeta = est === 'plano' ? [] : est === 'mes' ? [y, m] : [EM().rfc.toUpperCase(), y, m, d.dir === 'Emitido' ? 'Emitidos' : d.dir === 'Recibido' ? 'Recibidos' : 'Otros'];
  const sf = lim(d.serie + d.folio), base = nom === 'uuid' ? d.uuid : nom === 'folio' ? (sf ? sf + '_' : '') + d.uuid : `${lim(d.contraRfc)}_${sf ? sf + '_' : ''}${d.uuid}`;
  return {carpeta, base};
}
async function bovGuardarCarpeta(docs, op, prog) {
  const raiz = await window.showDirectoryPicker({id: 'folia-boveda', mode: 'readwrite'});
  const r = {nuevos: 0, existentes: 0, pdf: 0};
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i], {carpeta, base} = rutaDoc(d, op.est, op.nom); prog(`Guardando ${i + 1} de ${docs.length}…`);
    let dir = raiz; for (const c of carpeta) dir = await dir.getDirectoryHandle(c, {create: true});
    const escribir = async (nombre, datos) => {
      try { await dir.getFileHandle(nombre); r.existentes++; return false; } catch (e) { /* no existe: se crea */ }
      const fh = await dir.getFileHandle(nombre, {create: true}), w = await fh.createWritable(); await w.write(datos); await w.close(); return true;
    };
    if (await escribir(base + '.xml', d.xml)) r.nuevos++;
    if (op.pdf) { const b = await pdfBytes({xml: d.xml, emisorId: EM().id, estado: d.estado, uuid: d.uuid, serie: d.serie, folio: d.folio}); if (await escribir(base + '.pdf', new Blob([b], {type: 'application/pdf'}))) r.pdf++; }
  }
  return r;
}
async function bovZip(docs, op, prog) {
  const files = [];
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i], {carpeta, base} = rutaDoc(d, op.est, op.nom), p = carpeta.length ? carpeta.join('/') + '/' : ''; prog(`Preparando ${i + 1} de ${docs.length}…`);
    files.push({name: p + base + '.xml', data: d.xml});
    if (op.pdf) files.push({name: p + base + '.pdf', data: await pdfBytes({xml: d.xml, emisorId: EM().id, estado: d.estado, uuid: d.uuid, serie: d.serie, folio: d.folio})});
  }
  return makeZip(files);
}

/* ---- e.firma (FIEL) para la descarga masiva ---- */
let FIEL_TMP = null;
function abrirFiel() {
  const em = EM(); FIEL_TMP = {cer: null, key: null, info: null};
  openModal(`<header class="mh"><div><p class="eyebrow">${esc(em.rfc)} · ${esc(em.nombre)}</p><h3>e.firma para la descarga masiva del SAT</h3></div><button class="x" data-a="fielCerrar" aria-label="Cerrar">×</button></header>
  <div class="alert warn"><span>La <b>e.firma</b> es tu firma legal ante el SAT: con ella se pueden hacer trámites a tu nombre. Folia no la guarda: se envía una sola vez a <b>Facturapi</b>, que la usa solo para descargar tus CFDI del SAT. Puedes revocarla en el SAT cuando quieras.</span></div>
  <div class="grid2">
    <div class="fld"><label for="fiel_cer">Certificado de la e.firma (.cer)</label><input type="file" id="fiel_cer" accept=".cer" data-a2="fielCer"></div>
    <div class="fld"><label for="fiel_key">Llave privada (.key)</label><input type="file" id="fiel_key" accept=".key" data-a2="fielKey"></div>
    <div class="fld wide"><label for="fiel_pass">Contraseña de la llave privada</label><input type="password" id="fiel_pass" autocomplete="off" maxlength="100"></div>
  </div><div id="fiel_info"></div>
  <label class="check"><input type="checkbox" id="fiel_ok"> Autorizo que mi e.firma se resguarde en Facturapi únicamente para descargar mis CFDI emitidos y recibidos del SAT.</label>
  <p class="muted small">Facturapi cobra el servicio "Descarga masiva CFDI" por organización y cada documento importado del SAT. Revisa tu plan antes de activarlo.</p>
  <p class="ferr" id="fiel_err" hidden></p>
  <footer class="mf"><button class="btn ghost" data-a="fielCerrar">Cancelar</button><button class="btn" data-a="fielSubir">Validar y guardar en Facturapi</button></footer>`);
}
const fielErr = m => { const e = $('#fiel_err'); if (e) { e.hidden = !m; e.textContent = m || ''; } };
A2.fielCer = async el => {
  const f = el.files && el.files[0]; fielErr(''); if (!f || !FIEL_TMP) return;
  try {
    const info = leerCertificado(new Uint8Array(await f.arrayBuffer())), em = EM(), av = [];
    if (info.tipo !== 'FIEL') av.push(['bad', 'Este certificado es un CSD (sello digital). Para descargar del SAT se usa la e.firma.']);
    if (info.rfc !== em.rfc.toUpperCase()) av.push(['bad', `La e.firma es del RFC ${info.rfc}, pero el emisor activo es ${em.rfc}.`]);
    if (info.hasta && new Date(info.hasta) < new Date()) av.push(['bad', `La e.firma venció el ${fmtDate(info.hasta)}.`]);
    FIEL_TMP.info = info; FIEL_TMP.cer = f;
    $('#fiel_info').innerHTML = `<p class="small">Titular <b>${esc(info.nombre)}</b> · RFC <span class="mono">${esc(info.rfc)}</span> · vigente hasta ${fmtDate(info.hasta)}</p>${av.map(a => `<div class="alert ${a[0]}"><span>${esc(a[1])}</span></div>`).join('')}`;
  } catch (e) { FIEL_TMP.cer = null; fielErr(e.message); el.value = ''; }
};
A2.fielKey = el => { const f = el.files && el.files[0]; fielErr(''); if (!f || !FIEL_TMP) return; if (f.size > 10000 || !/\.key$/i.test(f.name)) { fielErr('Elige el archivo .key de tu e.firma.'); el.value = ''; return; } FIEL_TMP.key = f; };
function limpiarFiel() { ['fiel_cer', 'fiel_key', 'fiel_pass'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); FIEL_TMP = null; }

/* ---- Vista ---- */
function bovFielHTML() {
  const E = PAC.estado, em = EM();
  if (!pacCfg() || esDemo()) return '<p class="muted small">La descarga del SAT necesita el timbrado configurado (Facturapi). Mientras tanto, carga tus XML desde tu equipo.</p>';
  if (!E) { pacEstado().then(() => { if (S.view === 'boveda') render(); }); return '<p class="muted small">Consultando el servidor…</p>'; }
  if (!E.ok) return `<p class="muted small">${esc(E.error)}</p>`;
  if (!E.descargaMasiva) return '<p class="muted small">La descarga del SAT desde Folia funciona con Facturapi. Con tu PAC actual usa el portal del PAC o del SAT y carga aquí los XML.</p>';
  const fl = (E.fiel || []).find(f => f.rfc === em.rfc.toUpperCase()), B = bovDe(), hoy = nowLocal().slice(0, 10);
  if (!fl) return `<p class="small">Para descargar del SAT carga la <b>e.firma</b> de ${esc(em.rfc)} y activa en Facturapi el servicio <b>Descarga masiva CFDI</b>.</p><button class="btn ghost" data-a="fielAbrir">Cargar e.firma</button>`;
  return `<p class="small">${chip('e.firma cargada', 'ok')} vence ${fmtDate(fl.vence)} · <button class="link" data-a="fielAbrir">Actualizar</button></p>
    ${F('Qué descargar', `<select id="bs_tipo"><option value="ambos">Emitidos y recibidos</option><option value="emitidos">Solo emitidos</option><option value="recibidos">Solo recibidos</option></select>`)}
    <div class="grid2">${F('Desde', `<input type="date" id="bs_desde" value="${esc(B.satDesde || hoy.slice(0, 8) + '01')}">`)}${F('Hasta', `<input type="date" id="bs_hasta" value="${esc(B.satHasta || hoy)}">`)}</div>
    <button class="btn" data-a="bovSat">Descargar del SAT</button>
    <p class="muted small">Usa siempre la cuenta productiva de Facturapi (los CFDI del SAT son reales). Facturapi entrega hasta 3,000 por consulta: Folia divide el periodo por mes y omite los que ya tienes.</p>`;
}
VIEWS.boveda = () => {
  const em = EM();
  if (!em) return '<header class="ph"><div><h1>Bóveda de XML</h1></div></header><div class="alert info"><span>Agrega un emisor en Perfil fiscal para usar la bóveda.</span></div>';
  const B = bovDe(), docs = bovFiltrados(), f = B.f;
  const tot = k => r2(docs.filter(d => d.estado !== 'Cancelado' && d.tipo === 'I').reduce((a, d) => a + d[k], 0));
  const em2 = docs.filter(d => d.dir === 'Emitido').length, rc = docs.filter(d => d.dir === 'Recibido').length, ot = B.docs.filter(d => d.dir === 'Otro RFC').length;
  const sel = (id, campo, lista) => `<select id="${id}" data-bf="${campo}">${lista.map(([v, t]) => `<option value="${esc(v)}"${f[campo] === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const pag = B.pag || 0, vis = docs.slice(pag * 200, pag * 200 + 200), cols = B.cols || COLS_DEF;
  const plant = (S.user.bovPlantillas || []);
  return `<header class="ph"><div><p class="eyebrow">${esc(em.rfc)} · emitidos y recibidos</p><h1>Bóveda de XML</h1></div>${B.docs.length ? '<button class="btn ghost" data-a="bovVaciar">Vaciar bóveda</button>' : ''}</header>
  <section class="card"><h2><span class="n">1</span>Reúne tus XML</h2>
    <div class="grid3">
      <div><h3 class="sub">De Folia</h3><p class="muted small">Lo que emitiste aquí con timbre real.</p><button class="btn ghost" data-a="bovFolia">Agregar mis comprobantes</button></div>
      <div><h3 class="sub">De tu equipo</h3><p class="muted small">Archivos .xml, paquetes .zip del SAT o una carpeta completa.</p>
        <label class="btn ghost" for="bov_files">Elegir archivos</label><input type="file" id="bov_files" accept=".xml,.zip" multiple data-a2="bovArchivos" hidden>
        <label class="btn ghost" for="bov_dir">Elegir carpeta</label><input type="file" id="bov_dir" webkitdirectory multiple data-a2="bovArchivos" hidden></div>
      <div><h3 class="sub">Del SAT (Facturapi)</h3>${bovFielHTML()}</div>
    </div>
    <p class="small" id="bov_prog">${B.docs.length ? `En la bóveda: <b>${B.docs.length}</b> comprobantes${B.dup ? ` · ${B.dup} duplicados omitidos` : ''}${ot ? ` · ${chip(ot + ' de otro RFC', 'warn')}` : ''}` : 'La bóveda está vacía.'}${B.trabajando ? ' <button class="link" data-a="bovDetener">Detener</button>' : ''}</p>
    ${B.log.length ? `<details class="small"><summary>${B.log.length} archivos con problema</summary><ul class="plain">${B.log.slice(0, 100).map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
    <p class="muted small">Los XML se quedan en esta pestaña: no se suben a ningún servidor. Guárdalos en tu carpeta (paso 3) antes de cerrar.</p></section>
  ${B.docs.length ? `<section class="card"><h2><span class="n">2</span>Filtra</h2>
    <div class="grid4">${F('Desde', `<input type="date" data-bf="desde" value="${esc(f.desde)}">`)}${F('Hasta', `<input type="date" data-bf="hasta" value="${esc(f.hasta)}">`)}
    ${F('Emitido / Recibido', sel('bf_dir', 'dir', [['', 'Todos'], ['Emitido', 'Emitidos'], ['Recibido', 'Recibidos'], ['Otro RFC', 'De otro RFC']]))}
    ${F('Tipo', sel('bf_tipo', 'tipo', [['', 'Todos']].concat(Object.entries(BOV_TIPO))))}
    ${F('Estado', sel('bf_est', 'estado', [['', 'Todos'], ['Vigente', 'Vigentes (y sin verificar)'], ['Cancelado', 'Cancelados'], ['Sin verificar', 'Sin verificar']]))}
    ${F('Método de pago', sel('bf_met', 'metodo', [['', 'Todos'], ['PUE', 'PUE'], ['PPD', 'PPD']]))}
    ${F('Moneda', sel('bf_mon', 'moneda', [['', 'Todas']].concat([...new Set(B.docs.map(d => d.moneda))].map(m => [m, m]))))}
    ${F('Buscar (RFC, nombre, UUID, folio, concepto)', `<input id="bf_q" data-bq="1" value="${esc(f.q)}" autocomplete="off">`)}</div>
    <p class="small"><b>${docs.length}</b> comprobantes · ${em2} emitidos · ${rc} recibidos · ingresos vigentes: subtotal ${money(tot('subtotal'))}, IVA ${money(tot('iva16') + tot('iva8'))}, total ${money(tot('totalMxn'))}</p>
    <div class="tw"><table><thead><tr><th>Fecha</th><th></th><th>Tipo</th><th>Serie y folio</th><th>Cliente / proveedor</th><th class="n">Total</th><th>Estado</th><th>Origen</th><th></th></tr></thead><tbody>
    ${vis.map(d => `<tr><td class="small">${esc(d.fecha.slice(0, 10))}</td><td>${chip(d.dir, d.dir === 'Emitido' ? 'ok' : d.dir === 'Recibido' ? '' : 'warn')}</td><td>${esc(BOV_TIPO[d.tipo] || d.tipo)}</td><td class="mono small">${esc(d.serie + d.folio) || '—'}</td><td><span class="mono small">${esc(d.contraRfc)}</span><br><span class="small">${esc(d.contraNombre)}</span></td><td class="n">${money(d.total, d.moneda)}</td><td>${d.estado === 'Cancelado' ? chip('Cancelado', 'bad') : d.estado === 'Vigente' ? chip('Vigente', 'ok') : chip('Sin verificar')}</td><td class="small">${esc(d.origen)}</td><td><button class="link small" data-a="bovPdf" data-u="${d.uuid}">PDF</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">Nada con estos filtros.</td></tr>'}
    </tbody></table></div>
    ${docs.length > 200 ? `<div class="row wrap small">${pag ? '<button class="btn sm ghost" data-a="bovPag" data-d="-1">Anteriores</button>' : ''}<span class="muted">Del ${pag * 200 + 1} al ${Math.min(docs.length, pag * 200 + 200)} de ${docs.length}</span>${(pag + 1) * 200 < docs.length ? '<button class="btn sm ghost" data-a="bovPag" data-d="1">Siguientes</button>' : ''}</div>` : ''}
  </section>
  <section class="card"><h2><span class="n">3</span>Guarda los ${docs.length} XML filtrados</h2>
    <div class="grid3">${F('Carpetas', `<select id="bg_est"><option value="rfc">RFC / Año / Mes / Emitidos-Recibidos</option><option value="mes">Año / Mes</option><option value="plano">Todo en una carpeta</option></select>`)}
    ${F('Nombre de cada archivo', `<select id="bg_nom"><option value="folio">Serie-folio_UUID</option><option value="rfc">RFC_Serie-folio_UUID</option><option value="uuid">Solo UUID</option></select>`)}
    <label class="check" style="align-self:end"><input type="checkbox" id="bg_pdf"> Incluir el PDF de cada uno (tarda más)</label></div>
    <div class="row wrap">${window.showDirectoryPicker ? '<button class="btn" data-a="bovCarpeta">Elegir carpeta y guardar</button>' : '<span class="muted small">Tu navegador no permite elegir carpeta (sí Chrome y Edge): descarga el ZIP y descomprímelo donde quieras.</span>'}<button class="btn ghost" data-a="bovZip">Descargar ZIP</button></div>
    <p class="muted small">En la carpeta elegida no se sobrescribe ningún archivo que ya exista.</p></section>
  <section class="card"><h2><span class="n">4</span>Reportes en Excel</h2>
    <div class="grid3">${F('Reporte', `<select id="br_tipo" data-a2="bovRep">${Object.entries(REPORTES).map(([k, t]) => `<option value="${k}"${B.rep === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`)}
    ${F('Formato', '<select id="br_fmt"><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></select>')}
    ${F('Plantillas guardadas', `<select id="br_pl" data-a2="bovPlantilla"><option value="">Elige una…</option>${plant.map((p, i) => `<option value="${i}">${esc(p.nombre)}</option>`).join('')}</select>`)}</div>
    ${['listado', 'todo'].includes(B.rep) ? `<details${B.cols ? ' open' : ''}><summary class="small">Columnas del listado (${cols.length} de ${COLS_LISTADO.length})</summary><div class="grid4 small">${COLS_LISTADO.map(c => `<label class="check"><input type="checkbox" data-bcol="${c[0]}"${cols.includes(c[0]) ? ' checked' : ''}> ${esc(c[1])}</label>`).join('')}</div></details>` : ''}
    <p class="muted small">El reporte usa los filtros del paso 2 e incluye una hoja con los criterios.${['iva', 'todo'].includes(B.rep) ? ' El IVA sigue el criterio de flujo: PUE en el mes de emisión y PPD en el mes de su complemento de pago (carga también los complementos).' : ''}</p>
    <div class="row wrap"><button class="btn" data-a="bovReporte">Descargar reporte</button><button class="btn ghost" data-a="bovGuardarPl">Guardar como plantilla</button>${plant.length ? '<button class="btn ghost sm" data-a="bovBorrarPl">Borrar plantilla elegida</button>' : ''}</div></section>` : ''}`;
};

/* ---- Acciones ---- */
const bovProg = t => { const p = $('#bov_prog'); if (p) p.textContent = t; };
async function bovTrabajo(fn) {
  const B = bovDe(); if (B.trabajando) return toast('Espera a que termine la operación en curso.', 'warn');
  B.trabajando = true; B.cancelar = false;
  try { await fn(); } catch (e) { toast(e.message, 'bad'); } finally { B.trabajando = false; if (S.view === 'boveda') render(); }
}
const bovResumen = r => `${r.ok} agregados${r.dup ? ` · ${r.dup} ya estaban` : ''}${r.err ? ` · ${r.err} con problema` : ''}.`;
A2.bovArchivos = el => { const fs = [...(el.files || [])]; el.value = ''; if (!fs.length) return; bovTrabajo(async () => { bovProg('Leyendo archivos…'); toast(bovResumen(await bovDesdeArchivos(fs)), 'ok'); }); };
A2.bovRep = el => { bovDe().rep = el.value; render(); };
A2.bovPlantilla = el => { const p = (S.user.bovPlantillas || [])[+el.value]; if (!p) return; const B = bovDe(); B.rep = p.rep; B.cols = p.cols ? p.cols.slice() : null; Object.assign(B.f, p.f); B.pag = 0; render(); toast(`Plantilla “${p.nombre}” aplicada.`); };
Object.assign(A, {
  bovFolia: () => { const r = bovDesdeFolia(); render(); toast(bovResumen(r), 'ok'); },
  bovVaciar: () => { if (!confirm('¿Quitar todos los XML de la bóveda? Los archivos que guardaste en tu equipo no se tocan.')) return; const em = EM(); delete S.bovPor[em.id]; render(); },
  bovDetener: () => { bovDe().cancelar = true; },
  bovPag: el => { const B = bovDe(); B.pag = Math.max(0, (B.pag || 0) + +el.dataset.d); render(); },
  bovSat: () => {
    const desde = $('#bs_desde').value, hasta = $('#bs_hasta').value, t = $('#bs_tipo').value, B = bovDe();
    if (!desde || !hasta || desde > hasta) return toast('Revisa el periodo.', 'warn');
    B.satDesde = desde; B.satHasta = hasta;
    bovTrabajo(async () => { const r = await bovDesdeSat({tipos: t === 'ambos' ? ['emitidos', 'recibidos'] : [t], desde, hasta}, bovProg); r.avisos.forEach(a => B.log.unshift(a)); toast('Descarga del SAT: ' + bovResumen(r), r.avisos.length ? 'warn' : 'ok'); });
  },
  bovPdf: async el => { const d = bovDe().docs.find(x => x.uuid === el.dataset.u); if (!d) return; try { const b = await pdfBytes({xml: d.xml, emisorId: EM().id, estado: d.estado, uuid: d.uuid, serie: d.serie, folio: d.folio}); await ofrecerArchivo(`${d.contraRfc}_${d.serie}${d.folio}_${d.uuid.slice(0, 8)}.pdf`, new Blob([b], {type: 'application/pdf'})); } catch (e) { toast('No se pudo generar el PDF: ' + e.message, 'bad'); } },
  bovCarpeta: () => {
    const docs = bovFiltrados(), op = {est: $('#bg_est').value, nom: $('#bg_nom').value, pdf: $('#bg_pdf').checked};
    if (!docs.length) return toast('No hay comprobantes con estos filtros.', 'warn');
    bovTrabajo(async () => {
      let r; try { r = await bovGuardarCarpeta(docs, op, bovProg); } catch (e) { if (e && e.name === 'AbortError') return; throw e; }
      toast(`Guardados ${r.nuevos} XML${op.pdf ? ` y ${r.pdf} PDF` : ''}${r.existentes ? ` · ${r.existentes} ya existían y no se tocaron` : ''}.`, 'ok');
    });
  },
  bovZip: () => {
    const docs = bovFiltrados(), op = {est: $('#bg_est').value, nom: $('#bg_nom').value, pdf: $('#bg_pdf').checked}, em = EM();
    if (!docs.length) return toast('No hay comprobantes con estos filtros.', 'warn');
    bovTrabajo(async () => { const z = await bovZip(docs, op, bovProg); await ofrecerArchivo(`boveda_${em.rfc}_${nowLocal().slice(0, 10)}.zip`, z); });
  },
  bovReporte: async () => {
    const B = bovDe(), docs = bovFiltrados(), fmt = $('#br_fmt').value, em = EM();
    if (!docs.length) return toast('No hay comprobantes con estos filtros.', 'warn');
    const hojas = libroReporte(B, docs), nombre = `reporte_${B.rep}_${em.rfc}_${nowLocal().slice(0, 10)}`;
    if (fmt === 'csv') {
      const datos = hojas.filter(h => h.name !== 'Filtros');
      if (datos.length === 1) return ofrecerArchivo(nombre + '.csv', toCSV(datos[0].rows));
      return ofrecerArchivo(nombre + '_csv.zip', makeZip(datos.map(h => ({name: h.name + '.csv', data: toCSV(h.rows)}))));
    }
    await ofrecerArchivo(nombre + '.xlsx', makeXlsx(hojas));
  },
  bovGuardarPl: async () => {
    const nombre = (prompt('Nombre de la plantilla (por ejemplo, "IVA mensual para el contador")') || '').trim(); if (!nombre) return;
    const B = bovDe(), p = {nombre: nombre.slice(0, 60), rep: B.rep, cols: B.cols ? B.cols.slice() : null, f: {dir: B.f.dir, tipo: B.f.tipo, estado: B.f.estado, metodo: B.f.metodo, moneda: B.f.moneda}};
    S.user.bovPlantillas = (S.user.bovPlantillas || []).filter(x => x.nombre !== p.nombre).concat([p]); await saveUser(); render(); toast('Plantilla guardada.', 'ok');
  },
  bovBorrarPl: async () => { const i = $('#br_pl').value; if (i === '') return toast('Elige la plantilla que quieres borrar.', 'warn'); S.user.bovPlantillas.splice(+i, 1); await saveUser(); render(); },
  fielAbrir: () => abrirFiel(),
  fielCerrar: () => { limpiarFiel(); closeModal(); },
  fielSubir: async el => {
    const T = FIEL_TMP, em = EM(), pass = ($('#fiel_pass') || {}).value || '';
    if (!T || !T.cer || !T.info) return fielErr('Elige el .cer de tu e.firma.');
    if (T.info.tipo !== 'FIEL') return fielErr('Ese certificado es un CSD, no una e.firma.');
    if (T.info.rfc !== em.rfc.toUpperCase()) return fielErr(`La e.firma es del RFC ${T.info.rfc}, no de ${em.rfc}.`);
    if (!T.key) return fielErr('Elige el .key de tu e.firma.');
    if (!pass) return fielErr('Escribe la contraseña de la llave privada.');
    if (!$('#fiel_ok').checked) return fielErr('Marca la autorización.');
    el.disabled = true; el.textContent = 'Validando con Facturapi…';
    try {
      const [cer, key] = await Promise.all([leerB64Archivo(T.cer), leerB64Archivo(T.key)]);
      await pacLlamar('fiel_guardar', {rfc: em.rfc.toUpperCase(), cer, key, password: pass});
      await pacEstado(true); limpiarFiel(); closeModal(); render(); toast('e.firma guardada en Facturapi. Ya puedes descargar del SAT.', 'ok');
    } catch (e) { fielErr(e.message); el.disabled = false; el.textContent = 'Validar y guardar en Facturapi'; const p = $('#fiel_pass'); if (p) p.value = ''; }
  },
});
/* Filtros y columnas: cambian al momento */
document.addEventListener('change', ev => {
  const t = ev.target; if (S.view !== 'boveda' || !t.dataset) return;
  if (t.dataset.bf) { const B = bovDe(); B.f[t.dataset.bf] = t.value; B.pag = 0; render(); }
  if (t.dataset.bcol) { const B = bovDe(), set = new Set(B.cols || COLS_DEF); t.checked ? set.add(t.dataset.bcol) : set.delete(t.dataset.bcol); B.cols = COLS_LISTADO.map(c => c[0]).filter(k => set.has(k)); }
});
/* Búsqueda mientras se escribe (con pausa para no redibujar en cada tecla) */
let bovQT = null;
document.addEventListener('input', ev => {
  const t = ev.target; if (S.view !== 'boveda' || !t.dataset || !t.dataset.bq) return;
  clearTimeout(bovQT); bovQT = setTimeout(() => { const B = bovDe(); B.f.q = t.value; B.pag = 0; const pos = t.selectionStart; render(); const n = $('#bf_q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* opcional */ } } }, 350);
});
NAV.splice(NAV.findIndex(n => n[0] === 'masiva'), 0, ['boveda', 'Bóveda de XML']);
const _logoutBov = logout;
logout = function () { S.bovPor = {}; limpiarFiel(); return _logoutBov.apply(this, arguments); };
