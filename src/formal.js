/* ============ CATÁLOGOS DEL SAT DE SOLO LECTURA Y FORMATO CONTABLE ============
   · Los catálogos oficiales (c_ClaveProdServ, c_ClaveUnidad, c_CodigoPostal y c_Colonia) son universales:
     se consultan y se descargan, pero no se cargan ni se modifican. Lo que el usuario sí administra son SUS productos.
   · La tabla de comprobantes muestra los datos de control fiscal que revisa un contador. */

/* ---- Desactiva cualquier catálogo subido antes por el usuario ---- */
const _loginFormal = login;
login = async function (id, u, keep) {
  const r = await _loginFormal(id, u, keep);
  S.catImport = []; S.geoImport = null;
  if (S.user && S.user.unidMeta) { try { unidadAplicar(null); } catch (e) { /* catálogo integrado */ } }
  return r;
};
const sinCarga = () => toast('Los catálogos del SAT son oficiales y no se pueden cargar ni modificar. Puedes descargarlos desde Productos.', 'warn');
['importCat', 'clearCat', 'geoClear', 'unidadReset'].forEach(k => { A[k] = sinCarga; });
['importCat', 'importGeo', 'unidadFile'].forEach(k => { A2[k] = sinCarga; });

const csvCelda = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = filas => '﻿' + filas.map(f => f.map(csvCelda).join(',')).join('\r\n');
Object.assign(A, {
  dlProdServ: async el => {
    el.disabled = true; el.textContent = 'Preparando…';
    try { await psLoad(); if (!PS.list) throw new Error(PS.err || 'catálogo no disponible');
      await ofrecerArchivo('c_ClaveProdServ.csv', csv([['c_ClaveProdServ', 'Descripción', 'Incluir IVA trasladado', 'Incluir IEPS trasladado', 'Palabras similares']].concat(PS.list.map(x => [x[0], x[1], x[2], x[3], x[4]])))); }
    catch (e) { toast('No se pudo preparar el catálogo: ' + (e.message || e), 'bad'); }
    finally { el.disabled = false; el.textContent = 'Descargar c_ClaveProdServ (CSV)'; }
  },
  dlUnidad: () => ofrecerArchivo('c_ClaveUnidad.csv', csv([['c_ClaveUnidad', 'Nombre']].concat(CATSAT.unidad.map(x => [x[0], x[1]])))),
  dlProdServCP: async () => { await pscpLoad(); if (!PSCP.list) return toast('No se pudo leer el catálogo de Carta Porte.', 'bad'); ofrecerArchivo('c_ClaveProdServCP.csv', csv([['c_ClaveProdServ', 'Descripción', 'Material peligroso', 'Palabras similares']].concat(PSCP.list.map(x => [x[0], x[1], x[2], x[3]])))); }
});

VIEWS.productos = () => {
  psLoad();
  if (!PSCP.list && !PSCP.loading && !PSCP.err) { const pr = pscpLoad(); if (pr) pr.then(() => { if (S.view === 'productos' && PSCP.list) render(); }); }
  return `<header class="ph"><div><h1>Productos</h1><p class="hsub">Tus productos y servicios frecuentes</p></div><button class="btn" data-a="edit" data-c="producto">Agregar producto</button></header>
  ${tablaRec('producto', [['clave', 'Clave SAT', 'mono'], ['descripcion', 'Descripción'], ['unidad', 'Unidad', 'mono'], [r => money(num(r.precio)), 'Precio', 'n']], 'Registra los productos o servicios que facturas seguido y agrégalos a una factura con un clic.')}
  <section class="block"><div class="bh"><h2>Catálogos oficiales del SAT</h2><span class="muted small">Solo consulta · no se pueden modificar</span></div>
  <div class="tw"><table><thead><tr><th>Catálogo</th><th>Contenido</th><th class="n">Claves</th><th></th></tr></thead><tbody>
    <tr><td class="mono">c_ClaveProdServ</td><td>Productos y servicios (CFDI 4.0)</td><td class="n">${PS.list ? PS.list.length.toLocaleString('es-MX') : '…'}</td><td class="acts"><button class="btn sm ghost" data-a="openCat">Buscar</button><button class="btn sm ghost" data-a="dlProdServ">Descargar c_ClaveProdServ (CSV)</button></td></tr>
    <tr><td class="mono">c_ClaveUnidad</td><td>Unidades de medida</td><td class="n">${CATSAT.unidad.length.toLocaleString('es-MX')}</td><td class="acts"><button class="btn sm ghost" data-a="unidadVer">Buscar</button><button class="btn sm ghost" data-a="dlUnidad">Descargar (CSV)</button></td></tr>
    <tr><td class="mono">c_ClaveProdServCP</td><td>Bienes transportados (Carta Porte 3.1)</td><td class="n">${PSCP.list ? PSCP.list.length.toLocaleString('es-MX') : '—'}</td><td class="acts"><button class="btn sm ghost" data-a="dlProdServCP">Descargar (CSV)</button></td></tr>
  </tbody></table></div>
  <p class="muted small" style="margin-top:.5rem">Son los catálogos publicados por el SAT y se actualizan junto con el sistema. Para usar una clave en tus facturas, agrégala como producto propio o búscala al capturar el concepto.</p></section>`;
};
/* Flota: quita la carga de catálogos geográficos y deja solo la consulta */
const _flotaFormal = VIEWS.flota;
VIEWS.flota = () => _flotaFormal()
  .replace(/<div class="row wrap"><label class="btn ghost" for="geofile">[\s\S]*?<\/div>\s*(?=<div class="row wrap"><div class="fld"><label for="geoq">)/, '')
  .replace(/ Si el SAT publica una versión más nueva, puedes importar sus hojas en CSV\./, ' Es el catálogo oficial del SAT y no se puede modificar.');

/* ---- Fechas en formato contable dd/mm/aaaa ---- */
const fechaCorta = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || ''); };

/* ---- Comprobantes: columnas de control fiscal ---- */
const ivaDe = c => r2(((c.imp && c.imp.tras) || []).filter(t => t.imp === '002').reduce((a, t) => a + num(t.importe), 0));
const retDe = c => r2(((c.imp && c.imp.ret) || []).reduce((a, t) => a + num(t.importe), 0));
VIEWS.comprobantes = () => {
  const f = S.f, rows = comprobantesFiltrados();
  const tot = rows.filter(c => ['I', 'E'].includes(c.tipo) && c.estado !== 'Cancelado').reduce((a, c) => { const s = c.tipo === 'E' ? -1 : 1, tc = c.tc || 1; a.sub += s * num(c.subtotal) * tc; a.iva += s * ivaDe(c) * tc; a.tot += s * num(c.total) * tc; return a; }, {sub: 0, iva: 0, tot: 0});
  const monto = c => c.tipo === 'P' ? money(c.montoPago, c.moneda) : c.tipo === 'R' ? money(c.totalRet) : money(c.total, c.moneda);
  return `<header class="ph"><div><h1>Comprobantes</h1><p class="hsub">Base de datos de CFDI</p></div><div class="row wrap"><button class="btn" data-a="satSync" ${rows.length ? '' : 'disabled'}>Sincronizar estatus SAT (${rows.length})</button><button class="btn ghost" data-a="exportCSV">Exportar a CSV</button></div></header>
  <div id="satprog">${S.satProg ? progHTML(S.satProg) : ''}</div>
  <div class="filters"><div class="fld grow"><label for="fq">Buscar</label><input id="fq" data-f="q" value="${esc(f.q)}" placeholder="Folio, UUID, RFC, cliente o monto"></div>
  <div class="fld"><label for="ft">Tipo</label><select id="ft" data-f="tipo">${opts([['I', 'Ingreso'], ['E', 'Egreso'], ['T', 'Traslado'], ['P', 'Pago'], ['R', 'Retenciones'], ['CP', 'Con Carta Porte']], f.tipo, false, 'Todos')}</select></div>
  <div class="fld"><label for="fe">Estatus</label><select id="fe" data-f="estado">${opts([['Vigente', 'Vigentes'], ['proc', 'En proceso de cancelación'], ['Cancelado', 'Cancelados'], ['efos', 'Alerta EFOS 69-B'], ['nf', 'No encontrados en el SAT'], ['sinver', 'Sin verificar en el SAT'], ['PPD', 'Por cobrar (PPD)']], f.estado, false, 'Todos')}</select></div></div>
  ${rows.length ? `<div class="tw scroll"><table class="comptbl"><thead><tr><th>Serie-Folio</th><th>Fecha</th><th class="uuidc">UUID</th><th>RFC receptor</th><th>Razón social</th><th title="Método de pago (PUE: una sola exhibición, PPD: en parcialidades o diferido) / forma de pago">Método / forma</th><th class="n">Subtotal</th><th class="n">IVA</th><th class="n" title="Retenciones">Ret.</th><th class="n">Total</th><th>Cobranza</th><th>Estatus SAT</th></tr></thead><tbody>
  ${rows.map(c => { const fis = ['I', 'E'].includes(c.tipo); return `<tr class="click" data-a="ver" data-id="${c.id}" tabindex="0">
    <td class="mono nw" title="UUID ${esc(c.uuid)}">${esc(c.serie)}-${esc(c.folio)}<span class="muted"> · ${esc(c.tipo)}${c.cp ? '+CP' : ''}</span>${c.demo ? ' <span class="tag" title="Dato de ejemplo">EJ</span>' : ''}${c.externo ? ' <span class="tag" title="Importado de XML">XML</span>' : ''}</td>
    <td class="mono nw">${fechaCorta(c.fecha)}</td>
    <td class="mono nw small uuidc" title="${esc(c.uuid)}">…${esc(String(c.uuid || '').slice(-8))}</td>
    <td class="mono nw">${esc(c.receptor.rfc)}</td>
    <td class="rs" title="${esc(c.receptor.nombre)}">${esc(c.receptor.nombre)}</td>
    <td class="mono nw"${fis ? ` title="${esc(lbl(CAT.metodoPago, c.metodo))} · forma ${esc(lbl(CAT.formaPago, c.forma))}"` : ''}>${fis ? `${esc(c.metodo || '')}/${esc(c.forma || '')}` : '—'}</td>
    <td class="n">${fis ? money(c.subtotal, c.moneda) : '—'}</td><td class="n">${fis ? money(ivaDe(c), c.moneda) : '—'}</td><td class="n">${fis && retDe(c) ? '−' + money(retDe(c), c.moneda) : '—'}</td>
    <td class="n"><b>${monto(c)}</b></td><td class="nw"${c.saldo > 0.009 ? ` title="Saldo ${money(c.saldo, c.moneda)}"` : ''}>${estadoChip(c).replace(/\s*\$[\d,]+\.\d{2}/, '')}</td><td>${satBadge(c)}</td>
  </tr>`; }).join('')}
  </tbody><tfoot><tr><td colspan="6">Ingresos menos egresos vigentes (MXN)</td><td class="n">${money(tot.sub)}</td><td class="n">${money(tot.iva)}</td><td></td><td class="n"><b>${money(tot.tot)}</b></td><td colspan="2"></td></tr></tfoot></table></div>` : '<p class="empty">No hay comprobantes con estos filtros.</p>'}
  ${rows.length ? '<p class="muted small" style="margin-top:.5rem">Abre un comprobante para ver el PDF, verificarlo en el SAT, sustituirlo o cancelarlo. El UUID completo aparece al pasar el cursor.</p>' : ''}`;
};
