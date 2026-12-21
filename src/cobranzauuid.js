/* ============ COBRANZA LEÍDA POR LOS UUID ASOCIADOS ============
   Antes, el saldo de una factura PPD solo bajaba cuando el complemento de pago o la nota de crédito se emitían desde
   Folia (o venían en el mismo lote de XML que la factura). Un complemento importado después, una nota de crédito
   importada o un pago timbrado en otro sistema no se reflejaban en Cobros.
   Ahora la cobranza se arma desde los documentos que apuntan al UUID de cada factura:
     · Complementos de pago vigentes: cada DoctoRelacionado del XML (IdDocumento = UUID de la factura), con su
       parcialidad, importe pagado y saldo insoluto. Sin XML legible, la lista de facturas pagadas del registro.
     · Notas de crédito (egresos) vigentes con CfdiRelacionados tipo 01 (nota de crédito), 03 (devolución) o 07
       (aplicación de anticipo) hacia la factura. Si la nota relaciona varias facturas, se usa el monto que Folia ya
       le asignó a cada una; si no lo tiene, se reparte en el orden del XML hasta cubrir el saldo de cada factura.
     · Saldo = total − pagos − notas. Lo cancelado no cuenta. Una factura sin ningún documento asociado conserva el
       saldo que tiene (por ejemplo, el que se capturó a mano al importarla).
   Se recalcula al pintar la pantalla cuando cambia algún comprobante y solo se guardan los registros que cambian. */

const COB_REL_NOTA = ['01', '03', '07'];
const upU = s => String(s || '').trim().toUpperCase();

/* Documentos que paga un complemento: [{factura (UUID), monto, parc, saldo, saldoAnt, fecha}] */
function doctosDePago(p) {
  const m = modeloDe(p);
  if (m && m.pagos && Array.isArray(m.pagos.pagos)) return m.pagos.pagos.flatMap(pg => (pg.doctos || []).map(d => ({factura: upU(d.IdDocumento), monto: num(d.ImpPagado), parc: num(d.NumParcialidad), saldo: d.ImpSaldoInsoluto !== undefined ? num(d.ImpSaldoInsoluto) : null, saldoAnt: num(d.ImpSaldoAnt), fecha: pg.FechaPago || p.fechaPago || p.fecha})));
  return (p.pagosDe || []).map(x => ({factura: upU(x.uuid || (S.cfdis.find(c => c.id === x.id) || {}).uuid), monto: num(x.monto), parc: num(x.parc), saldo: null, saldoAnt: 0, fecha: p.fechaPago || p.fecha}));
}
/* Facturas a las que se aplica una nota de crédito, en el orden del XML */
function facturasDeNota(e) {
  const m = modeloDe(e);
  if (m && Array.isArray(m.relacionados) && m.relacionados.length) return [...new Set(m.relacionados.filter(r => COB_REL_NOTA.includes(r.tipo)).flatMap(r => r.uuids.map(upU)))];
  const r = e.relacion || {};
  return COB_REL_NOTA.includes(r.tipo) ? [...new Set(String(r.uuids || '').split(/[\s,|]+/).map(upU).filter(Boolean))] : [];
}
const aMoneda = (monto, de, a) => de.moneda === a.moneda ? monto : r2(monto * (de.moneda === 'MXN' ? 1 : num(de.tc) || 1) / (a.moneda === 'MXN' ? 1 : num(a.tc) || 1));

/* Calcula pagos, notas y saldo de cada factura PPD del emisor. Devuelve los registros que cambiaron. */
function cobranzaPorUuid(emId) {
  const propios = S.cfdis.filter(c => c.emisorId === emId), porUuid = new Map(propios.filter(c => c.uuid).map(c => [upU(c.uuid), c]));
  const facturas = propios.filter(c => c.tipo === 'I' && c.metodo === 'PPD' && c.uuid && c.estado !== 'Cancelado');
  const esFactura = new Set(facturas.map(c => upU(c.uuid))), pagos = new Map(), notasExp = new Map(), notasPend = [], cambios = new Set();
  const push = (mp, k, v) => (mp.get(k) || mp.set(k, []).get(k)).push(v);

  for (const x of propios) {
    if (x.estado === 'Cancelado' || !x.uuid) continue;
    if (x.tipo === 'P') {
      const ds = doctosDePago(x);
      ds.forEach(d => { if (esFactura.has(d.factura)) push(pagos, d.factura, {uuid: upU(x.uuid), monto: d.monto, parc: d.parc, saldo: d.saldo, fecha: d.fecha}); });
      // La lista de facturas pagadas del complemento (para cancelarlo o verlo) también se arma por UUID
      if (modeloDe(x)) {
        const pd = ds.map(d => { const f = porUuid.get(d.factura); return f && f.tipo === 'I' ? {id: f.id, folio: (f.serie || '') + (f.folio || ''), uuid: d.factura, monto: d.monto, parc: d.parc} : null; }).filter(Boolean);
        if (JSON.stringify(pd) !== JSON.stringify(x.pagosDe || [])) { x.pagosDe = pd; cambios.add(x); }
      }
    } else if (x.tipo === 'E') {
      const fs = facturasDeNota(x).filter(u => esFactura.has(u)); if (!fs.length) continue;
      const libres = [], asignados = fs.map(u => [u, (porUuid.get(u).notas || []).find(n => upU(n.uuid) === upU(x.uuid))]);
      // Si los montos ya asignados suman más que la nota (versiones anteriores restaban el total completo a cada
      // factura relacionada), se descartan y la nota se vuelve a repartir.
      const excede = asignados.reduce((a, [u, n]) => a + (n ? aMoneda(num(n.monto), porUuid.get(u), x) : 0), 0) > num(x.total) + 0.01;
      asignados.forEach(([u, n]) => { if (n && !excede) push(notasExp, u, {uuid: upU(x.uuid), monto: num(n.monto)}); else libres.push(u); });
      if (libres.length) notasPend.push({e: x, fs: libres, usado: fs.filter(u => !libres.includes(u)).reduce((a, u) => a + (notasExp.get(u) || []).filter(n => n.uuid === upU(x.uuid)).reduce((b, n) => b + aMoneda(n.monto, porUuid.get(u), x), 0), 0)});
    }
  }

  // Pagos y notas que apuntan a documentos que no están en la base (p. ej. importados sin su XML): se conservan
  const ajeno = u => !porUuid.has(upU(u));
  const calc = new Map();
  for (const f of facturas) {
    const k = upU(f.uuid);
    const ps = (pagos.get(k) || []).concat((f.pagos || []).filter(p => ajeno(p.uuid)).map(p => Object.assign({}, p)));
    ps.sort((a, b) => (a.parc || 0) - (b.parc || 0) || String(a.fecha || '').localeCompare(String(b.fecha || '')));
    let corre = num(f.total); ps.forEach(p => { corre = r2(corre - num(p.monto)); if (p.saldo === null || p.saldo === undefined) p.saldo = Math.max(0, corre); });
    const ns = (notasExp.get(k) || []).concat((f.notas || []).filter(n => ajeno(n.uuid)).map(n => ({uuid: n.uuid, monto: num(n.monto)})));
    calc.set(k, {f, ps, ns});
  }
  // Notas sin monto asignado: se reparten en el orden del XML hasta cubrir el saldo de cada factura
  for (const {e, fs, usado} of notasPend) {
    let resto = r2(num(e.total) - usado);
    for (const u of fs) {
      if (resto <= 0.009) break;
      const c = calc.get(u), f = c.f, disp = r2(num(f.total) - c.ps.reduce((a, p) => a + num(p.monto), 0) - c.ns.reduce((a, n) => a + num(n.monto), 0));
      const enF = aMoneda(resto, e, f), aplica = r2(Math.max(0, Math.min(disp, enF)));
      if (aplica > 0.009 || fs.length === 1) { const m = fs.length === 1 ? enF : aplica; c.ns.push({uuid: upU(e.uuid), monto: m}); resto = r2(resto - aMoneda(m, f, e)); }
    }
  }
  for (const {f, ps, ns} of calc.values()) {
    if (!ps.length && !ns.length && !(f.pagos || []).length && !(f.notas || []).length) continue;
    const saldo = r2(Math.max(0, num(f.total) - ps.reduce((a, p) => a + num(p.monto), 0) - ns.reduce((a, n) => a + num(n.monto), 0)));
    const viejo = JSON.stringify([(f.pagos || []).map(p => [upU(p.uuid), num(p.monto), num(p.parc)]), (f.notas || []).map(n => [upU(n.uuid), num(n.monto)]), r2(num(f.saldo))]);
    const nuevo = JSON.stringify([ps.map(p => [upU(p.uuid), num(p.monto), num(p.parc)]), ns.map(n => [upU(n.uuid), num(n.monto)]), saldo]);
    if (viejo !== nuevo) { f.pagos = ps; f.notas = ns; f.saldo = saldo; cambios.add(f); }
  }
  return [...cambios];
}

let _cobFirma = '';
function sincronizarCobranza(forzar) {
  const em = typeof EM === 'function' && S.acct ? EM() : null; if (!em || !Array.isArray(S.cfdis)) return [];
  const firma = em.id + '|' + S.cfdis.length + '|' + S.cfdis.reduce((a, c) => Math.max(a, c.mod || 0), 0);
  if (!forzar && firma === _cobFirma) return [];
  let cambios = [];
  try { cambios = cobranzaPorUuid(em.id); } catch (e) { console.warn('cobranza por UUID', e); }
  // Guardar cambia c.mod: la firma se toma después para no recalcular por nuestros propios guardados
  Promise.all(cambios.map(c => saveRec('cfdi', c))).catch(e => console.warn('cobranza por UUID: guardado', e))
    .finally(() => { _cobFirma = em.id + '|' + S.cfdis.length + '|' + S.cfdis.reduce((a, c) => Math.max(a, c.mod || 0), 0); });
  _cobFirma = firma;
  return cambios;
}
const _renderCobUuid = render;
render = function () { if (S.acct) sincronizarCobranza(); return _renderCobUuid.apply(this, arguments); };
