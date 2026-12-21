/* ============ REPORTES DE CUENTAS POR COBRAR (CXC) Y EXCEL DE COMPROBANTES CON TODOS LOS ENCABEZADOS ============
   Investigación en docs/investigacion-cxc.md. Resumen de lo que se aplica aquí:
     · Antigüedad por FECHA DE VENCIMIENTO (fecha de emisión + días de crédito del cliente; 30 si no tiene), en rangos
       Al corriente, 1-30, 31-60, 61-90, 91-120 y más de 120 días vencidos.
     · Lectura en tres niveles, como la piden los directores financieros: resumen con indicadores (saldo, % vencido,
       DSO, concentración), antigüedad por cliente y detalle por factura. Cada moneda por separado y equivalente en MXN.
     · Para el contador: una fila por CFDI con todos los encabezados del XML (emisor, receptor, régimen, uso, método,
       forma, condiciones, moneda, tipo de cambio, impuestos, timbre) y una hoja de conceptos con la factura a la que
       pertenecen. Los conceptos se leen del XML timbrado, así que salen aunque la factura no se haya capturado en Folia
       (importada de XML) o el registro no los traiga.
   Los montos van como números con formato #,##0.00 y las hojas de detalle traen autofiltro y encabezado fijo. */

const CXC_RANGOS = ['Al corriente', '1-30', '31-60', '61-90', '91-120', 'Más de 120'];
const cxcRango = dv => dv <= 0 ? 0 : dv <= 30 ? 1 : dv <= 60 ? 2 : dv <= 90 ? 3 : dv <= 120 ? 4 : 5;
const sumaR2 = (arr, f) => r2(arr.reduce((a, x) => a + num(f(x)), 0));

/* ---- Modelo del XML (con caché por registro) ---- */
const _cxcModelos = new WeakMap();
function modeloDe(c) {
  if (!c || !c.xml) return null;
  const h = _cxcModelos.get(c); if (h && h.xml === c.xml) return h.m;
  let m = null; try { m = modelCFDI(c.xml); } catch (e) { m = null; }
  _cxcModelos.set(c, {xml: c.xml, m}); return m;
}
/* Conceptos uniformes: primero del XML timbrado; si no hay XML legible, de la captura (draft) */
function conceptosDe(c) {
  const m = modeloDe(c);
  if (m && m.conceptos && m.conceptos.length) return m.conceptos.map(k => ({clave: k.clave || '', noIdent: k.noIdent || '', desc: k.desc || '', cantidad: num(k.cantidad), claveUnidad: k.claveUnidad || '', unidad: k.unidad || '', vu: num(k.vu), importe: num(k.importe), descuento: num(k.descuento), objeto: k.objeto || '', tras: k.tras || [], ret: k.ret || [], origen: 'XML'}));
  return ((c.draft && c.draft.conceptos) || []).map(k => {
    const imp = r2(num(k.cantidad) * num(k.vu)), base = r2(imp - num(k.descuento));
    const tras = k.objeto === '02' && k.iva !== '' && k.iva != null ? [{imp: '002', factor: k.iva === 'Exento' ? 'Exento' : 'Tasa', tasa: k.iva, base, importe: k.iva === 'Exento' ? 0 : r2(base * num(k.iva))}] : [];
    const ret = [['002', k.retIva], ['001', k.retIsr]].filter(([, t]) => num(t) > 0).map(([i, t]) => ({imp: i, factor: 'Tasa', tasa: t, base, importe: r2(base * num(t))}));
    return {clave: k.clave || '', noIdent: k.noIdent || '', desc: k.descripcion || k.descSat || '', cantidad: num(k.cantidad), claveUnidad: k.unidad || '', unidad: k.unidadNombre || '', vu: num(k.vu), importe: imp, descuento: num(k.descuento), objeto: k.objeto || '', tras, ret, origen: 'Captura'};
  });
}
const conceptosTexto = c => conceptosDe(c).map(k => `${k.clave} ${k.desc}`.trim()).join(' · ');
const impDe = (lista, imp) => r2((lista || []).filter(t => t.imp === imp).reduce((a, t) => a + num(t.importe), 0));

/* ---- Encabezados completos de un CFDI (XML primero; respaldo en el registro) ---- */
function encabezadosDe(c) {
  const m = modeloDe(c) || {emisor: {}, receptor: {}, tfd: {}, impuestos: {tras: [], ret: []}, relacionados: []}, em = S.emisores.find(e => e.id === c.emisorId) || EM() || {};
  const tras = (m.impuestos && m.impuestos.tras) || ((c.imp && c.imp.tras) || []), ret = (m.impuestos && m.impuestos.ret) || ((c.imp && c.imp.ret) || []);
  const moneda = m.moneda || c.moneda || 'MXN', tc = num(m.tipoCambio) || num(c.tc) || 1, total = c.tipo === 'P' ? num(c.montoPago) : c.tipo === 'R' ? num(c.totalRet) : num(m.total ?? c.total);
  const iva = t => t.filter(x => x.imp === '002');
  return {
    version: m.version || '4.0', tipo: c.tipo, tipoNombre: tipoNombre(c), serie: c.serie || m.serie || '', folio: c.folio || m.folio || '', uuid: String(c.uuid || (m.tfd || {}).UUID || '').toUpperCase(),
    fecha: String(m.fecha || c.fecha || '').slice(0, 19), fechaTimbrado: String((m.tfd || {}).FechaTimbrado || '').slice(0, 19), rfcPac: (m.tfd || {}).RfcProvCertif || '', noCert: m.noCert || '', noCertSat: (m.tfd || {}).NoCertificadoSAT || '',
    lugar: m.lugar || '', exportacion: m.exportacion || '',
    emisorRfc: (m.emisor.rfc || em.rfc || '').toUpperCase(), emisorNombre: m.emisor.nombre || em.nombre || '', emisorRegimen: m.emisor.regimen || em.regimen || '',
    receptorRfc: (m.receptor.rfc || c.receptor.rfc || '').toUpperCase(), receptorNombre: m.receptor.nombre || c.receptor.nombre || '', receptorRegimen: m.receptor.regimen || c.receptor.regimen || '',
    receptorCp: m.receptor.cp || c.receptor.cp || '', uso: m.receptor.uso || c.receptor.uso || '', residencia: m.receptor.residencia || '', numRegId: m.receptor.numRegId || '',
    metodo: m.metodoPago || c.metodo || '', forma: m.formaPago || c.forma || '', condiciones: m.condiciones || ((c.draft || {}).condiciones) || '', moneda, tc,
    subtotal: num(m.subtotal ?? c.subtotal), descuento: num(m.descuento), ivaTras: r2(iva(tras).reduce((a, t) => a + num(t.importe), 0)), ieps: impDe(tras, '003'),
    ivaRet: impDe(ret, '002'), isrRet: impDe(ret, '001'), total, totalMxn: r2(total * (['MXN', 'XXX'].includes(moneda) ? 1 : tc)),
    relacionados: (m.relacionados || []).map(r => r.tipo + ': ' + r.uuids.join(' ')).join(' | '), cartaPorte: m.cp || c.cp ? 'Sí' : '', global: m.global ? `${m.global.Periodicidad || ''}/${m.global.Meses || ''}/${m.global['Año'] || ''}` : '',
    estado: c.estado || '', estatusSat: c.sat ? (c.sat.Estado || '') : '', origen: c.externo ? 'Importado de XML' : c.demo ? 'Ejemplo' : 'Emitido en Folia'
  };
}

/* ---- Cartera por cobrar a una fecha de corte ---- */
function carteraCxc(facturas, corte) {
  const porUuid = new Map(S.cfdis.filter(x => x.uuid).map(x => [String(x.uuid).toUpperCase(), x]));
  const fechaDe = n => String((porUuid.get(String(n.uuid || '').toUpperCase()) || {}).fecha || '').slice(0, 10);
  return facturas.map(c => {
    const v = typeof vencimiento === 'function' ? vencimiento(c) : {fecha: c.fecha.slice(0, 10), dias: 0};
    // Saldo a la fecha de corte: el saldo de hoy más lo que se cobró después del corte
    const pagosHasta = (c.pagos || []).filter(p => !p.fecha || String(p.fecha).slice(0, 10) <= corte);
    const despues = sumaR2((c.pagos || []).filter(p => p.fecha && String(p.fecha).slice(0, 10) > corte), p => p.monto);
    // Notas de crédito (egresos relacionados 01, 03 o 07): las posteriores al corte se suman de vuelta, igual que los pagos
    const notasHasta = (c.notas || []).filter(n => !fechaDe(n) || fechaDe(n) <= corte).map(n => Object.assign({}, n, {fecha: fechaDe(n), nc: porUuid.get(String(n.uuid || '').toUpperCase()) || null}));
    const notasDespues = sumaR2((c.notas || []).filter(n => fechaDe(n) && fechaDe(n) > corte), n => n.monto);
    const notas = sumaR2(notasHasta, n => n.monto);
    const saldo = c.estado === 'Cancelado' ? 0 : r2(c.saldo + despues + notasDespues), dv = diasEntre(v.fecha, corte), tc = num(c.tc) || 1;
    return {c, h: encabezadosDe(c), vence: v.fecha, diasCredito: v.dias, diasVencidos: saldo > 0.009 ? Math.max(0, dv) : 0, diasEmision: diasEntre(c.fecha.slice(0, 10), corte), rango: saldo > 0.009 ? cxcRango(dv) : -1,
      pagado: sumaR2(pagosHasta, p => p.monto), notas, notasHasta, saldo, saldoMxn: r2(saldo * (c.moneda === 'MXN' ? 1 : tc)), ultimoPago: pagosHasta.length ? String(pagosHasta[pagosHasta.length - 1].fecha || '').slice(0, 10) : '', parcialidades: (c.pagos || []).length};
  });
}

/* ---- Libro de Excel de CXC ---- */
function libroCxc(facturas, opc = {}) {
  const em = EM(), corte = opc.corte || hoyISO(), filas = carteraCxc(facturas.filter(c => c.fecha.slice(0, 10) <= corte), corte), abiertas = filas.filter(f => f.saldo > 0.009);
  const totMxn = sumaR2(abiertas, f => f.saldoMxn), vencMxn = sumaR2(abiertas.filter(f => f.rango > 0), f => f.saldoMxn);
  // DSO (días de venta en la calle) = saldo por cobrar / ventas a crédito de los últimos 90 días × 90
  const hace90 = nowLocal(new Date(new Date(corte + 'T12:00') - 90 * 864e5)).slice(0, 10);
  const ventas90 = sumaR2(S.cfdis.filter(c => c.emisorId === em.id && c.tipo === 'I' && c.estado !== 'Cancelado' && c.fecha.slice(0, 10) > hace90 && c.fecha.slice(0, 10) <= corte), c => num(c.total) * (c.moneda === 'MXN' ? 1 : (num(c.tc) || 1)));
  const dso = ventas90 > 0 ? Math.round(totMxn / ventas90 * 90) : '';
  const atrasoProm = totMxn > 0 ? Math.round(abiertas.reduce((a, f) => a + f.diasVencidos * f.saldoMxn, 0) / totMxn) : 0;
  const porRango = CXC_RANGOS.map((_, i) => sumaR2(abiertas.filter(f => f.rango === i), f => f.saldoMxn));

  // Antigüedad por cliente y moneda
  const G = new Map();
  abiertas.forEach(f => {
    const k = f.h.receptorRfc + '|' + f.c.moneda;
    const g = G.get(k) || G.set(k, {rfc: f.h.receptorRfc, nombre: f.h.receptorNombre, moneda: f.c.moneda, dias: f.diasCredito, n: 0, r: CXC_RANGOS.map(() => 0), saldo: 0, mxn: 0, antigua: f.c.fecha.slice(0, 10), maxVenc: 0, ult: ''}).get(k);
    g.n++; g.r[f.rango] = r2(g.r[f.rango] + f.saldo); g.saldo = r2(g.saldo + f.saldo); g.mxn = r2(g.mxn + f.saldoMxn);
    if (f.c.fecha.slice(0, 10) < g.antigua) g.antigua = f.c.fecha.slice(0, 10); g.maxVenc = Math.max(g.maxVenc, f.diasVencidos); if (f.ultimoPago > g.ult) g.ult = f.ultimoPago;
  });
  const clientes = [...G.values()].sort((a, b) => b.mxn - a.mxn);
  const top5 = sumaR2(clientes.slice(0, 5), g => g.mxn);
  const monedas = [...new Set(abiertas.map(f => f.c.moneda))].sort();

  const resumen = [
    ['Reporte de cuentas por cobrar'], [`${em.nombre} · RFC ${em.rfc}`], [`Fecha de corte: ${fmtDate(corte)}`], [],
    ['Indicador', 'Valor', 'Cómo se calcula'],
    ['Saldo por cobrar (MXN equivalente)', totMxn, 'Suma de saldos insolutos de facturas PPD vigentes; otras monedas al tipo de cambio de la factura'],
    ['Saldo vencido (MXN)', vencMxn, 'Saldo con fecha de vencimiento anterior a la fecha de corte'],
    ['% vencido', totMxn ? vencMxn / totMxn : 0, 'Saldo vencido / saldo por cobrar'],
    ['DSO (días de venta pendientes de cobro)', dso, 'Saldo por cobrar / ventas a crédito y contado de los últimos 90 días × 90'],
    ['Atraso promedio ponderado (días)', atrasoProm, 'Promedio de días vencidos ponderado por saldo'],
    ['Facturas con saldo', abiertas.length, ''], ['Clientes con saldo', new Set(abiertas.map(f => f.h.receptorRfc)).size, ''],
    ['Concentración en los 5 principales clientes', totMxn ? top5 / totMxn : 0, 'Saldo de los 5 clientes con más saldo / saldo total'],
    [],
    ['Antigüedad (días vencidos)', 'Saldo MXN', '% del total'], ...CXC_RANGOS.map((t, i) => [t, porRango[i], totMxn ? porRango[i] / totMxn : 0]), ['Total', totMxn, totMxn ? 1 : 0],
    [],
    ['Por moneda', 'Saldo en su moneda', 'Saldo MXN equivalente', 'Facturas'], ...monedas.map(mo => { const x = abiertas.filter(f => f.c.moneda === mo); return [mo, sumaR2(x, f => f.saldo), sumaR2(x, f => f.saldoMxn), x.length]; }),
    [],
    ['La fecha de vencimiento es la de emisión más los días de crédito del cliente (30 si no los tiene capturados). Los pagos son los complementos registrados en Folia. Las notas de crédito (egresos con relación 01, 03 o 07 hacia la factura) restan del saldo y se detallan en su hoja.']
  ];
  const r1 = 4, rA = 14, rM = rA + CXC_RANGOS.length + 3;
  const pct = new Set([[7, 1], [12, 1]].concat(CXC_RANGOS.map((_, i) => [rA + 1 + i, 2]), [[rA + 1 + CXC_RANGOS.length, 2]]).map(([r, c]) => r + ':' + c));
  const enteros = new Set([8, 9, 10, 11].map(r => r + ':1'));
  const hojaResumen = {name: 'Resumen', header: false, rows: resumen, widths: [44, 22, 22, 12], headRows: [r1, rA, rM], boldRows: [0, rA + CXC_RANGOS.length + 1], moneyCols: [1, 2],
    cellStyle: (ri, ci) => pct.has(ri + ':' + ci) ? 6 : enteros.has(ri + ':' + ci) ? 0 : null};

  const hojaClientes = {name: 'Antigüedad por cliente', filter: true, rows: [['RFC', 'Cliente', 'Moneda', 'Días de crédito', 'Facturas', ...CXC_RANGOS.map(t => t === 'Al corriente' ? t : t + ' días'), 'Saldo total', 'Saldo MXN', '% de la cartera', 'Factura más antigua', 'Máx. días vencidos', 'Último pago']]
    .concat(clientes.map(g => [g.rfc, g.nombre, g.moneda, num(g.dias), g.n, ...g.r, g.saldo, g.mxn, totMxn ? r2(g.mxn / totMxn * 100) / 100 : 0, g.antigua, g.maxVenc, g.ult]))
    .concat(clientes.length ? [['Total', '', '', '', abiertas.length, ...CXC_RANGOS.map((_, i) => porRango[i]), '', totMxn, totMxn ? 1 : 0]] : []),
    moneyCols: [5, 6, 7, 8, 9, 10, 11, 12], pctCols: [13], boldRows: clientes.length ? [clientes.length + 1] : [], widths: [15, 38, 8, 9, 9, 14, 13, 13, 13, 13, 13, 15, 15, 10, 14, 11, 12]};

  const H = ['Rango', 'Días vencidos', 'Fecha de vencimiento', 'Días de crédito', 'Serie', 'Folio', 'UUID', 'Fecha de emisión', 'Fecha de timbrado', 'Tipo', 'Versión',
    'RFC emisor', 'Nombre emisor', 'Régimen emisor', 'Lugar de expedición', 'RFC receptor', 'Nombre receptor', 'Régimen receptor', 'CP receptor', 'Uso CFDI', 'Descripción uso CFDI',
    'Método de pago', 'Forma de pago', 'Descripción forma de pago', 'Condiciones de pago', 'Exportación', 'Moneda', 'Tipo de cambio',
    'Subtotal', 'Descuento', 'IVA trasladado', 'IEPS', 'IVA retenido', 'ISR retenido', 'Total', 'Total MXN', 'Pagado', 'Notas de crédito', 'Saldo', 'Saldo MXN',
    'Parcialidades', 'Último pago', 'Estatus', 'Estatus SAT', 'CFDI relacionados', 'No. de conceptos', 'Conceptos', 'RFC PAC', 'No. certificado emisor', 'Origen'];
  const ordenadas = filas.slice().sort((a, b) => b.diasVencidos - a.diasVencidos || a.c.fecha.localeCompare(b.c.fecha));
  const hojaFacturas = {name: 'Facturas por cobrar', filter: true, textCols: [5, 6], moneyCols: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39],
    rows: [H].concat(ordenadas.map(f => { const h = f.h, ks = conceptosDe(f.c); return [f.rango < 0 ? 'Pagada' : CXC_RANGOS[f.rango], f.diasVencidos, f.vence, num(f.diasCredito), h.serie, h.folio, h.uuid, h.fecha.replace('T', ' '), h.fechaTimbrado.replace('T', ' '), h.tipoNombre, h.version,
      h.emisorRfc, h.emisorNombre, h.emisorRegimen, h.lugar, h.receptorRfc, h.receptorNombre, h.receptorRegimen, h.receptorCp, h.uso, lbl(CAT.uso, h.uso),
      h.metodo, h.forma, lbl(CAT.formaPago, h.forma), h.condiciones, h.exportacion, h.moneda, h.tc,
      h.subtotal, h.descuento, h.ivaTras, h.ieps, h.ivaRet, h.isrRet, h.total, h.totalMxn, f.pagado, f.notas, f.saldo, f.saldoMxn,
      f.parcialidades, f.ultimoPago, h.estado, h.estatusSat, h.relacionados, ks.length, ks.map(k => `${k.cantidad} × ${k.clave} ${k.desc}`).join(' · '), h.rfcPac, h.noCert, h.origen]; })),
    widths: [12, 9, 12, 9, 8, 9, 38, 19, 19, 10, 7, 15, 30, 8, 9, 15, 34, 9, 9, 8, 28, 8, 8, 22, 20, 8, 8, 9, 13, 12, 13, 11, 12, 12, 14, 14, 13, 12, 14, 14, 9, 12, 10, 10, 30, 9, 60, 14, 22, 16]};

  const HC = ['UUID', 'Serie', 'Folio', 'Fecha de emisión', 'Fecha de vencimiento', 'Rango', 'RFC receptor', 'Cliente', 'Moneda', 'No.', 'Clave prod/serv', 'Producto/servicio (catálogo SAT)', 'No. identificación', 'Descripción',
    'Cantidad', 'Clave unidad', 'Unidad', 'Valor unitario', 'Importe', 'Descuento', 'Objeto de impuesto', 'Tasa IVA', 'IVA', 'IEPS', 'IVA retenido', 'ISR retenido', 'Total del concepto', 'Saldo pendiente proporcional', 'Fuente'];
  const conc = [HC];
  ordenadas.forEach(f => {
    const ks = conceptosDe(f.c), tot = num(f.h.total) || 1;
    ks.forEach((k, i) => {
      const iva = (k.tras || []).find(t => t.imp === '002'), tk = r2(k.importe - k.descuento + impDe(k.tras, '002') + impDe(k.tras, '003') - impDe(k.ret, '002') - impDe(k.ret, '001'));
      conc.push([f.h.uuid, f.h.serie, f.h.folio, f.h.fecha.slice(0, 10), f.vence, f.rango < 0 ? 'Pagada' : CXC_RANGOS[f.rango], f.h.receptorRfc, f.h.receptorNombre, f.h.moneda, i + 1, k.clave, typeof satNombre === 'function' ? satNombre(k.clave) : '', k.noIdent, k.desc,
        k.cantidad, k.claveUnidad, k.unidad, k.vu, k.importe, k.descuento, k.objeto, iva ? (iva.factor === 'Exento' ? 'Exento' : num(iva.tasa)) : '', impDe(k.tras, '002'), impDe(k.tras, '003'), impDe(k.ret, '002'), impDe(k.ret, '001'), tk, r2(f.saldo * tk / tot), k.origen]);
    });
  });
  const hojaConceptos = {name: 'Conceptos', filter: true, textCols: [1, 2, 10, 12], moneyCols: [17, 18, 19, 22, 23, 24, 25, 26, 27], rows: conc,
    widths: [38, 8, 9, 12, 12, 12, 15, 32, 8, 5, 12, 34, 14, 44, 9, 9, 10, 13, 13, 11, 9, 9, 12, 10, 11, 11, 14, 14, 9]};

  const HP = ['Fecha del pago', 'UUID del complemento', 'Serie', 'Folio', 'Forma de pago', 'Moneda', 'Factura pagada', 'UUID de la factura', 'RFC', 'Cliente', 'Parcialidad', 'Saldo anterior', 'Importe pagado', 'Saldo insoluto', 'Estatus del complemento'];
  const pagos = [HP];
  filas.forEach(f => (f.c.pagos || []).filter(p => !p.fecha || String(p.fecha).slice(0, 10) <= corte).forEach(p => {
    const rep = S.cfdis.find(x => x.uuid === p.uuid) || {};
    pagos.push([String(p.fecha || rep.fechaPago || rep.fecha || '').slice(0, 10), p.uuid, rep.serie || '', rep.folio || '', rep.forma ? `${rep.forma} ${lbl(CAT.formaPago, rep.forma)}` : '', f.c.moneda, f.h.serie + f.h.folio, f.h.uuid, f.h.receptorRfc, f.h.receptorNombre, p.parc, r2(num(p.saldo) + num(p.monto)), num(p.monto), num(p.saldo), rep.estado || '']);
  }));
  pagos.sort((a, b) => a === HP ? -1 : b === HP ? 1 : String(b[0]).localeCompare(String(a[0])));
  const hojaPagos = {name: 'Pagos recibidos', filter: true, textCols: [2, 3], moneyCols: [11, 12, 13], rows: pagos, widths: [12, 38, 7, 8, 24, 8, 12, 38, 15, 32, 10, 14, 14, 14, 12]};

  const HN = ['Fecha de la nota', 'UUID de la nota', 'Serie', 'Folio', 'Tipo de relación', 'Factura', 'UUID de la factura', 'RFC', 'Cliente', 'Moneda de la factura', 'Importe aplicado', 'Total de la nota', 'Moneda de la nota', 'Estatus de la nota', 'Saldo de la factura'];
  const notasR = [HN];
  filas.forEach(f => f.notasHasta.forEach(n => {
    const nc = n.nc || {}, rel = nc.relacion || {};
    notasR.push([n.fecha, String(n.uuid || '').toUpperCase(), nc.serie || '', nc.folio || '', rel.tipo ? `${rel.tipo} ${lbl(CAT.tipoRelacion, rel.tipo)}` : '', f.h.serie + f.h.folio, f.h.uuid, f.h.receptorRfc, f.h.receptorNombre, f.c.moneda, num(n.monto), num(nc.total), nc.moneda || '', nc.estado || '', f.saldo]);
  }));
  notasR.sort((a, b) => a === HN ? -1 : b === HN ? 1 : String(b[0]).localeCompare(String(a[0])));
  const hojaNotas = {name: 'Notas de crédito', filter: true, textCols: [2, 3], moneyCols: [10, 11, 14], rows: notasR, widths: [12, 38, 7, 8, 34, 12, 38, 15, 32, 8, 14, 14, 8, 12, 14]};

  const hojaCriterios = {name: 'Criterios', header: false, rows: [['Criterio', 'Valor'], ['Emisor', `${em.rfc} · ${em.nombre}`], ['Fecha de corte', corte], ['Facturas incluidas', opc.descripcion || 'Facturas PPD'], ['Generado', nowLocal().replace('T', ' ')],
    ['Rangos', 'Días vencidos contados desde la fecha de vencimiento: ' + CXC_RANGOS.join(', ')], ['Notas de crédito', 'Egresos vigentes con CfdiRelacionados 01, 03 o 07 hacia la factura. Si una nota relaciona varias facturas se reparte en orden hasta cubrir el saldo de cada una. Las fechadas después del corte no restan.'], ['Conceptos', 'Se leen del XML timbrado de cada factura; si el XML no se puede leer, de la captura en Folia (columna Fuente).']], headRows: [0], widths: [22, 90]};
  return [hojaResumen, hojaClientes, hojaFacturas, hojaConceptos, hojaPagos, hojaNotas, hojaCriterios];
}

/* ---- Libro de comprobantes con todos los encabezados (vista Comprobantes) ---- */
function libroComprobantes(rows) {
  const HE = ['Tipo', 'Serie', 'Folio', 'UUID', 'Fecha de emisión', 'Fecha de timbrado', 'Versión', 'RFC emisor', 'Nombre emisor', 'Régimen emisor', 'Lugar de expedición',
    'RFC receptor', 'Nombre receptor', 'Régimen receptor', 'CP receptor', 'Uso CFDI', 'Descripción uso CFDI', 'Residencia fiscal', 'NumRegIdTrib',
    'Método de pago', 'Forma de pago', 'Descripción forma de pago', 'Condiciones de pago', 'Exportación', 'Moneda', 'Tipo de cambio',
    'Subtotal', 'Descuento', 'IVA trasladado', 'IEPS', 'IVA retenido', 'ISR retenido', 'Total', 'Total MXN', 'Saldo por cobrar',
    'Estatus', 'Estatus SAT', 'CFDI relacionados', 'Factura global', 'Carta Porte', 'No. de conceptos', 'Conceptos', 'RFC PAC', 'No. certificado emisor', 'No. certificado SAT', 'Origen'];
  const filas = rows.map(c => { const h = encabezadosDe(c), ks = ['P', 'R'].includes(c.tipo) ? [] : conceptosDe(c); return [h.tipoNombre, h.serie, h.folio, h.uuid, h.fecha.replace('T', ' '), h.fechaTimbrado.replace('T', ' '), h.version,
    h.emisorRfc, h.emisorNombre, h.emisorRegimen, h.lugar, h.receptorRfc, h.receptorNombre, h.receptorRegimen, h.receptorCp, h.uso, lbl(CAT.uso, h.uso), h.residencia, h.numRegId,
    h.metodo, h.forma, lbl(CAT.formaPago, h.forma), h.condiciones, h.exportacion, h.moneda, h.tc,
    h.subtotal, h.descuento, h.ivaTras, h.ieps, h.ivaRet, h.isrRet, h.total, h.totalMxn, c.tipo === 'I' && c.metodo === 'PPD' && c.estado !== 'Cancelado' ? r2(c.saldo) : 0,
    h.estado, h.estatusSat, h.relacionados, h.global, h.cartaPorte, ks.length, ks.map(k => `${k.cantidad} × ${k.clave} ${k.desc}`).join(' · '), h.rfcPac, h.noCert, h.noCertSat, h.origen]; });
  const HC = ['UUID', 'Tipo', 'Serie', 'Folio', 'Fecha', 'RFC receptor', 'Receptor', 'Moneda', 'Método de pago', 'Estatus', 'No.', 'Clave prod/serv', 'Producto/servicio (catálogo SAT)', 'No. identificación', 'Descripción',
    'Cantidad', 'Clave unidad', 'Unidad', 'Valor unitario', 'Importe', 'Descuento', 'Objeto de impuesto', 'Tasa IVA', 'IVA', 'IEPS', 'IVA retenido', 'ISR retenido', 'Total del concepto', 'Fuente'];
  const conc = [HC];
  rows.filter(c => !['P', 'R'].includes(c.tipo)).forEach(c => { const h = encabezadosDe(c); conceptosDe(c).forEach((k, i) => {
    const iva = (k.tras || []).find(t => t.imp === '002');
    conc.push([h.uuid, h.tipoNombre, h.serie, h.folio, h.fecha.slice(0, 10), h.receptorRfc, h.receptorNombre, h.moneda, h.metodo, h.estado, i + 1, k.clave, typeof satNombre === 'function' ? satNombre(k.clave) : '', k.noIdent, k.desc,
      k.cantidad, k.claveUnidad, k.unidad, k.vu, k.importe, k.descuento, k.objeto, iva ? (iva.factor === 'Exento' ? 'Exento' : num(iva.tasa)) : '', impDe(k.tras, '002'), impDe(k.tras, '003'), impDe(k.ret, '002'), impDe(k.ret, '001'),
      r2(k.importe - k.descuento + impDe(k.tras, '002') + impDe(k.tras, '003') - impDe(k.ret, '002') - impDe(k.ret, '001')), k.origen]);
  }); });
  const HP = ['UUID del complemento', 'Serie', 'Folio', 'Fecha de emisión', 'Fecha del pago', 'Forma de pago', 'Moneda', 'Monto del pago', 'RFC', 'Cliente', 'Factura pagada', 'Parcialidad', 'Importe pagado', 'Estatus'];
  const pag = [HP];
  rows.filter(c => c.tipo === 'P').forEach(c => (c.pagosDe || []).forEach(p => pag.push([c.uuid, c.serie, c.folio, c.fecha.slice(0, 10), String(c.fechaPago || '').slice(0, 10), c.forma ? `${c.forma} ${lbl(CAT.formaPago, c.forma)}` : '', c.moneda, num(c.montoPago), c.receptor.rfc, c.receptor.nombre, p.folio, p.parc, num(p.monto), c.estado])));
  return [
    {name: 'Comprobantes', filter: true, textCols: [1, 2], moneyCols: [26, 27, 28, 29, 30, 31, 32, 33, 34], rows: [HE].concat(filas),
      widths: [12, 8, 9, 38, 19, 19, 7, 15, 30, 8, 9, 15, 34, 9, 9, 8, 28, 9, 12, 8, 8, 22, 20, 8, 8, 9, 13, 12, 13, 11, 12, 12, 14, 14, 13, 10, 10, 30, 12, 8, 9, 60, 14, 22, 22, 16]},
    {name: 'Conceptos', filter: true, textCols: [2, 3, 11, 13], moneyCols: [18, 19, 20, 23, 24, 25, 26, 27], rows: conc, widths: [38, 10, 8, 9, 11, 15, 32, 8, 8, 10, 5, 12, 34, 14, 44, 9, 9, 10, 13, 13, 11, 9, 9, 12, 10, 11, 11, 14, 9]},
    {name: 'Complementos de pago', filter: true, textCols: [1, 2], moneyCols: [7, 12], rows: pag, widths: [38, 8, 9, 12, 12, 24, 8, 14, 15, 32, 12, 10, 14, 10]}
  ];
}

async function descargarLibro(nombre, hojas, fmt) {
  if (fmt === 'csv') {
    const datos = hojas.filter(h => !['Criterios', 'Resumen'].includes(h.name));
    return ofrecerArchivo(nombre + '_csv.zip', makeZip(datos.map(h => ({name: h.name + '.csv', data: toCSV(h.rows)}))));
  }
  return ofrecerArchivo(nombre + '.xlsx', makeXlsx(hojas));
}

/* ---- Cobros: panel de descarga del reporte ---- */
S.cxcOpc = S.cxcOpc || {corte: '', alcance: 'vista', fmt: 'xlsx'};
const _pagosCxc = VIEWS.pagos;
VIEWS.pagos = () => {
  const h = _pagosCxc(), em = EM(); if (!em) return h;
  const O = S.cxcOpc, corte = O.corte || hoyISO();
  const panel = `<section class="block cxcrep"><div class="bh"><h2>Reporte de cuentas por cobrar</h2></div>
    <p class="muted small">Excel con resumen (saldo, % vencido, DSO, concentración), antigüedad por cliente en rangos de 30 días según la fecha de vencimiento, detalle por factura con todos los encabezados del CFDI, conceptos de cada factura, pagos recibidos y notas de crédito aplicadas.</p>
    <div class="grid3">
      ${F('Fecha de corte', `<input id="cxc_corte" type="date" data-cxc="corte" value="${esc(corte)}" max="${esc(hoyISO())}">`)}
      ${F('Facturas', `<select id="cxc_alc" data-cxc="alcance">${opts([['vista', 'Las que muestra la tabla (con tus filtros)'], ['pend', 'Todas las que tienen saldo'], ['todas', 'Todas las PPD, incluso pagadas']], O.alcance, false)}</select>`)}
      ${F('Formato', `<select id="cxc_fmt" data-cxc="fmt">${opts([['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV (una hoja por archivo, en ZIP)']], O.fmt, false)}</select>`)}
    </div>
    <div class="row wrap"><button class="btn" data-a="cxcReporte">Descargar reporte de CXC</button><button class="btn ghost" data-a="cxcEdoCta">Estado de cuenta del cliente elegido</button></div>
    <p class="muted small">El vencimiento usa los días de crédito del cliente (30 si no tiene). El estado de cuenta toma el cliente del filtro RFC de la tabla o del paso «¿Quién te pagó?».</p></section>`;
  return h.replace('<section class="block busqcob">', () => panel + '<section class="block busqcob">');
};
function facturasCxc(alcance) {
  const em = EM(), todas = S.cfdis.filter(c => c.emisorId === em.id && c.tipo === 'I' && c.metodo === 'PPD');
  if (alcance === 'todas') return todas;
  if (alcance === 'pend') return todas.filter(c => c.estado !== 'Cancelado' && c.saldo > 0.009);
  const t = document.getElementById('cobppd'); if (!t) return todas.filter(c => c.estado !== 'Cancelado' && c.saldo > 0.009);
  const ids = new Set([...t.querySelectorAll('tbody tr[data-id]')].filter(tr => !tr.hidden).map(tr => tr.dataset.id));
  return todas.filter(c => ids.has(c.id));
}
document.addEventListener('change', e => { const k = e.target && e.target.dataset && e.target.dataset.cxc; if (k) S.cxcOpc[k] = e.target.value; });
Object.assign(A, {
  cxcReporte: async () => {
    const O = S.cxcOpc, em = EM(), corte = ($('#cxc_corte') || {}).value || hoyISO(), fs = facturasCxc(O.alcance);
    if (!fs.length) return toast('No hay facturas para el reporte con estos filtros.', 'warn');
    const desc = {vista: 'Las que mostraba la tabla de facturas a crédito (con filtros)', pend: 'Facturas PPD con saldo', todas: 'Todas las facturas PPD'}[O.alcance];
    await descargarLibro(`CXC_${em.rfc}_${corte}`, libroCxc(fs, {corte, descripcion: desc}), O.fmt);
  },
  cxcEdoCta: async () => {
    const em = EM(), rfc = ((S.cobF.f || {}).rfc || '').trim().toUpperCase() || (S.pago && S.pago.rfc) || '';
    if (!rfc) return toast('Escribe el RFC del cliente en el filtro RFC de la tabla o elígelo en «¿Quién te pagó?».', 'warn');
    const fs = S.cfdis.filter(c => c.emisorId === em.id && c.tipo === 'I' && c.metodo === 'PPD' && String(c.receptor.rfc).toUpperCase().includes(rfc));
    if (!fs.length) return toast(`No hay facturas a crédito del RFC ${rfc}.`, 'warn');
    const corte = ($('#cxc_corte') || {}).value || hoyISO();
    await descargarLibro(`EstadoCuenta_${rfc}_${corte}`, libroCxc(fs, {corte, descripcion: `Estado de cuenta del cliente ${rfc} (todas sus facturas PPD)`}), S.cxcOpc.fmt);
  },
  exportXlsxComp: async () => {
    const em = EM(), rows = typeof comprobantesFiltrados === 'function' ? comprobantesFiltrados() : S.cfdis.filter(c => c.emisorId === em.id);
    if (!rows.length) return toast('No hay comprobantes con estos filtros.', 'warn');
    await ofrecerArchivo(`comprobantes_${em.rfc}_${hoyISO()}.xlsx`, makeXlsx(libroComprobantes(rows.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)))));
  }
});

/* ---- Comprobantes: botón de Excel con todos los encabezados y conceptos ---- */
const _compCxc = VIEWS.comprobantes;
VIEWS.comprobantes = () => _compCxc().replace('<button class="btn ghost" data-a="exportCSV">Exportar a CSV</button>', () => '<button class="btn ghost" data-a="exportXlsxComp" title="Una fila por CFDI con todos sus encabezados, hoja de conceptos y hoja de complementos de pago (con los filtros aplicados)">Exportar a Excel</button><button class="btn ghost" data-a="exportCSV">Exportar a CSV</button>');

/* ---- Cobros: la columna Conceptos también se llena con el XML cuando la captura no los trae ---- */
COLS_PPD.forEach(k => { if (k[0] === 'conceptos') { k[2] = conceptosTexto; k[3] = c => { const t = conceptosTexto(c); return `<span class="small rs" title="${esc(t)}">${esc(t || '—')}</span>`; }; } });
