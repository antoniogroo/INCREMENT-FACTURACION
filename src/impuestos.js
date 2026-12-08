/* ============ IMPUESTOS EN DOS PASOS: primero los conceptos, después la sugerencia ============
   1. El usuario captura clave SAT, descripción, cantidad y precio (la cuadrícula ya no muestra IVA ni retenciones).
   2. Debajo, el sistema sugiere ObjetoImp, IVA y retenciones de cada concepto según:
        · la clave c_ClaveProdServ (tasa 0 %, exento, flete, personal…),
        · el régimen y tipo de persona del emisor (actividad económica) y su estímulo fronterizo,
        · el contexto de la factura: tipo de cliente, su situación habitual, exportación, factura global, Carta Porte.
      El usuario la acepta o captura sus impuestos a mano (sin valores precargados).
   Las reglas citan la LIVA, la LISR y el Anexo 20 vigentes; la sugerencia no sustituye la revisión de un contador. */

const PCT = v => v === 'Exento' ? 'Exento' : v === '' || v == null ? '—' : (r2(num(v) * 100 * 10000) / 10000) + '%';
const segmento = k => num(String(k || '').slice(0, 2));
const esServicio = k => { const s = segmento(k); return s >= 70 && s <= 94; };

/* Reglas de IVA por clave (de la más específica a la más general) */
const IVA_CLAVE = [
  {p: '80131501', iva: 'Exento', r: 'Arrendamiento de casa habitación: exento de IVA.', ley: 'LIVA art. 20 fr. II'},
  {p: '502017', iva: '0.000000', r: 'Café y té (alimento): tasa 0 %.', ley: 'LIVA art. 2-A fr. I b)'},
  {p: '5020', iva: '0.160000', r: 'Bebidas distintas de la leche (incluye jugos y néctares): tasa general.', ley: 'LIVA art. 2-A fr. I b) numeral 1'},
  {p: '5021', iva: '0.160000', r: 'Tabaco: tasa general; además causa IEPS (agrégalo en captura manual).', ley: 'LIVA art. 1; LIEPS art. 2 fr. I c)', ieps: true},
  {p: '50', iva: '0.000000', r: 'Alimentos: tasa 0 %. Si es comida preparada para consumir en el lugar o para llevar, aplica 16 %.', ley: 'LIVA art. 2-A fr. I b) y último párrafo', verifica: true},
  {p: '51', iva: '0.000000', r: 'Medicinas de patente: tasa 0 %.', ley: 'LIVA art. 2-A fr. I b)', verifica: true},
  {p: '10', iva: '0.000000', r: 'Animales y vegetales no industrializados: tasa 0 % (excepto mascotas y hule).', ley: 'LIVA art. 2-A fr. I a)', verifica: true},
  {p: '5510', iva: '0.000000', r: 'Libros, periódicos y revistas: tasa 0 % (exento si los vende el propio editor).', ley: 'LIVA art. 2-A fr. I i); art. 9 fr. III', verifica: true},
  {p: '8612', iva: 'Exento', r: 'Enseñanza con reconocimiento de validez oficial (RVOE): exenta.', ley: 'LIVA art. 15 fr. IV', verifica: true},
  {p: '8611', iva: 'Exento', r: 'Enseñanza con reconocimiento de validez oficial (RVOE): exenta.', ley: 'LIVA art. 15 fr. IV', verifica: true}
];
const MEDICOS = ['8510', '8512', '8513'];
const IEPS_PREF = [['5016', 'Dulces y chocolates'], ['5019', 'Botanas y alimentos preparados'], ['5020', 'Bebidas']];

function sugerirConcepto(d, c, em, cli) {
  const R = [], add = (t, ley) => R.push({t, ley});
  const et = rfcTipo(em.rfc), rt = rfcTipo(d.receptor.rfc), k = String(c.clave || '');
  const s = {objeto: '02', iva: '0.160000', retIsr: '', retIva: '', razones: R, verifica: false, ieps: ''};
  // Sin clave SAT no hay de dónde inferir: se usa la situación habitual del cliente, si la tiene
  const hab = cli && cli.preset && cli.preset !== 'normal' && PRESETS[cli.preset] && !d.global.on ? PRESETS[cli.preset] : null;
  if (hab && !k) { Object.assign(s, {objeto: hab.obj, iva: hab.iva, retIsr: hab.isr, retIva: hab.riva}); add(`Concepto sin clave SAT: se usa la situación habitual de ${cli.nombre} (${hab.t}).`, hab.ley); s.verifica = true; return s; }
  if (d.global.on) add('Factura global a público en general: IVA trasladado sin retenciones.', 'Anexo 20, InformacionGlobal; LIVA art. 1');
  // 1) Tasa o exención de IVA
  const exp = d.exportacion && d.exportacion !== '01';
  if (exp || rt === 'EXT') { s.iva = '0.000000'; add(exp ? 'Exportación: tasa 0 % de IVA.' : 'Cliente en el extranjero: si el servicio o bien se aprovecha fuera de México, tasa 0 %.', 'LIVA art. 29'); if (!exp) s.verifica = true; }
  else {
    const regla = IVA_CLAVE.find(x => k.startsWith(x.p));
    if (regla) { s.iva = regla.iva; add(regla.r, regla.ley); if (regla.verifica) s.verifica = true; if (regla.ieps) s.ieps = 'Causa IEPS'; }
    else if (MEDICOS.some(p => k.startsWith(p)) && et === 'F') { s.iva = 'Exento'; add('Servicios médicos profesionales prestados por persona física: exentos.', 'LIVA art. 15 fr. XIV'); }
    else add(k ? 'Venta de bienes o servicios gravados: tasa general.' : 'Sin clave SAT: se toma la tasa general; captura la clave para afinar la sugerencia.', 'LIVA art. 1');
    if (s.iva === '0.160000' && em.frontera) { s.iva = '0.080000'; add('Estás inscrito en el padrón de la región fronteriza: IVA 8 %.', 'Decreto de estímulos fiscales región fronteriza (DOF 31/12/2025)'); }
  }
  const iep = IEPS_PREF.find(x => k.startsWith(x[0]));
  if (iep && !s.ieps) s.ieps = `${iep[1]}: revisa si causa IEPS`;
  // 2) Retenciones: solo cuando el cliente es persona moral (y no en factura global)
  if (rt === 'M' && !d.global.on) {
    const flete = k.startsWith('781018') || k === '78101802' || (d.cp && d.tipo === 'I' && k.startsWith('7810'));
    const personal = k.startsWith('801116');
    const arrend = k.startsWith('8013') || em.regimen === '606';
    const ivaGrav = s.iva !== 'Exento' && num(s.iva) > 0;
    if (flete) { if (ivaGrav) s.retIva = '0.040000'; add('Autotransporte terrestre de bienes a persona moral: retención de IVA de 4 %.', 'LIVA art. 1-A fr. II c); RLIVA art. 3 fr. II'); }
    else if (personal) { if (ivaGrav) s.retIva = '0.060000'; add('Personal puesto a disposición del cliente: retención de IVA de 6 %.', 'LIVA art. 1-A fr. IV'); }
    if (et === 'F') {
      if (em.regimen === '626') {
        s.retIsr = '0.012500'; add('Eres RESICO persona física y facturas a persona moral: te retienen 1.25 % de ISR.', 'LISR art. 113-J');
        if ((esServicio(k) || arrend) && ivaGrav && !flete && !personal) { s.retIva = '0.106667'; add('Servicio o arrendamiento de persona física a persona moral: retención de 2/3 del IVA.', 'LIVA art. 1-A fr. II a); RLIVA art. 3 fr. I'); }
      } else if (arrend && !flete) {
        s.retIsr = '0.100000'; add('Arrendamiento de persona física a persona moral: retención de ISR de 10 %.', 'LISR art. 116');
        if (ivaGrav) { s.retIva = '0.106667'; add('Y retención de 2/3 del IVA.', 'LIVA art. 1-A fr. II a); RLIVA art. 3 fr. I'); }
      } else if (em.regimen === '612' && esServicio(k) && !flete && !personal) {
        s.retIsr = '0.100000'; add('Servicio profesional (honorarios) de persona física a persona moral: retención de ISR de 10 %.', 'LISR art. 106 último párrafo');
        if (ivaGrav) { s.retIva = '0.106667'; add('Y retención de 2/3 del IVA.', 'LIVA art. 1-A fr. II a); RLIVA art. 3 fr. I'); }
      } else if (em.regimen === '612' && !esServicio(k)) add('Venta de bienes de persona física con actividad empresarial: sin retenciones.', 'LISR art. 106; LIVA art. 1-A');
    }
  }
  if (s.iva === 'Exento' && (s.retIva)) s.retIva = '';
  if (hab && (hab.iva !== s.iva || hab.isr !== s.retIsr || hab.riva !== s.retIva)) add(`Nota: con este cliente sueles usar “${hab.t}”. Si esta operación es de ese tipo, captura los impuestos manualmente.`, 'Situación habitual guardada en Clientes');
  return s;
}
/* La sugerencia depende de la clave y del contexto, no del precio: basta con que el concepto esté descrito */
const conceptoListo = c => !!descCFDI(c);
function sugerenciaDoc(d) {
  const em = EM(), cli = S.clientes.find(x => x.rfc === String(d.receptor.rfc || '').toUpperCase());
  return d.conceptos.map(c => sugerirConcepto(d, c, em, cli));
}
const firmaSug = sug => JSON.stringify(sug.map(s => [s.objeto, s.iva, s.retIsr, s.retIva]));

/* ---- Tarjeta de impuestos (paso posterior a los conceptos) ---- */
function impuestosHTML(d) {
  const em = EM(), listos = d.conceptos.filter(conceptoListo).length, man = d.taxMode === 'manual';
  const head = `<section class="card taxcard" id="taxcard"><div class="bh"><h2><span class="n">4</span>Impuestos</h2>${man ? '<button class="btn ghost sm" data-a="taxMode" data-v="auto">Ver la sugerencia del sistema</button>' : ''}</div>`;
  if (man) { const h = taxCardHTML(d); return head + h.replace(/^[\s\S]*?<\/div>\s*(?=<div class="alert warn">)/, '').replace(/<button class="btn sm ghost" data-a="taxMode" data-v="auto">Volver a la sugerencia<\/button>/, ''); }
  if (!listos) return head + `<p class="note">En cuanto captures en <b>Conceptos</b> la clave SAT y la descripción del primer concepto, aquí aparece la sugerencia de impuestos.</p></section>`;
  const sug = sugerenciaDoc(d), firma = firmaSug(sug), ok = d.taxSig === firma, cambio = d.taxSig && !ok;
  const rt = rfcTipo(d.receptor.rfc), quien = rt === 'M' ? 'persona moral' : rt === 'F' ? 'persona física' : rt === 'PG' ? 'público en general' : rt === 'EXT' ? 'extranjero' : 'sin RFC capturado';
  const rows = d.conceptos.map((c, i) => { const s = sug[i]; return `<tr><td class="mono">${i + 1}</td><td><b>${esc(descCFDI(c) || 'Sin descripción')}</b><br><span class="mono small muted">${esc(c.clave || 'sin clave SAT')}</span></td>
    <td class="mono">${s.objeto}</td><td class="mono">${PCT(s.iva)}</td><td class="mono">${PCT(s.retIsr)}</td><td class="mono">${PCT(s.retIva)}</td>
    <td class="small">${s.razones.map(r => `${esc(r.t)} <span class="muted">(${esc(r.ley)})</span>`).join('<br>')}${s.ieps ? `<br><b>${esc(s.ieps)}.</b>` : ''}${s.verifica ? '<br><span class="muted">Confírmalo con tu contador según el producto exacto.</span>' : ''}</td></tr>`; }).join('');
  return head + `<p class="muted small">Sugerencia según la clave SAT de cada concepto, tu régimen <b>${esc(em.regimen)} · ${esc(lbl(CAT.regimen, em.regimen))}</b>${em.frontera ? ' (región fronteriza)' : ''} y tu cliente (<b>${quien}</b>).</p>
  ${cambio ? '<div class="alert warn"><span>Cambiaste los conceptos o el cliente después de aceptar: la sugerencia es distinta. Revísala y acéptala otra vez.</span></div>' : ''}
  <div class="tw"><table class="sugtbl"><thead><tr><th>#</th><th>Concepto</th><th>ObjetoImp</th><th>IVA</th><th>Ret. ISR</th><th>Ret. IVA</th><th>Por qué</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${d.conceptos.length > listos ? `<p class="muted small">${d.conceptos.length - listos} concepto(s) aún sin descripción.</p>` : ''}
  <div class="row wrap">${ok ? `<span class="estado ok">Sugerencia aceptada</span>` : `<button class="btn" data-a="taxAceptar">Aceptar sugerencia</button>`}<button class="btn ghost" data-a="taxManual">No acepto: capturar impuestos manualmente</button></div>
  ${ok ? `<p class="eyebrow" style="margin-top:.6rem">Desglose</p><div id="taxsum">${resumenImpHTML(calcDoc(d), d)}</div>` : ''}</section>`;
}

/* Reordena el editor: Conceptos (3) → Impuestos (4) → Relacionados */
const CONC_RE = /<section class="card"><h2><span class="n">\d+<\/span>Conceptos<\/h2>[\s\S]*?<\/section>/;
const TAXC_RE = /<section class="card taxcard" id="taxcard">[\s\S]*?<\/section>/;
['factura', 'cartaporte'].forEach(v => {
  const f = VIEWS[v];
  VIEWS[v] = () => {
    let h = f(); const d = S.draft; if (!d || d.tipo === 'T') return h;
    const conc = h.match(CONC_RE); if (!conc) return h;
    h = h.replace(TAXC_RE, '').replace(CONC_RE, () => conc[0] + impuestosHTML(d));
    let n = 0; return h.replace(/<h2><span class="n">\d+<\/span>/g, () => `<h2><span class="n">${++n}</span>`);
  };
});

/* La cuadrícula de conceptos ya no pide impuestos: muestra su estado en una sola columna */
const _gridImp = conceptGrid;
conceptGrid = function (d) {
  let h = _gridImp(d); if (d.tipo === 'T') return h;
  h = h.replace('<th>Objeto</th><th>IVA</th><th>Ret. ISR</th><th>Ret. IVA</th>', '<th>Impuestos</th>');
  const firma = d.taxMode !== 'manual' && d.taxSig ? firmaSug(sugerenciaDoc(d)) : null, ok = d.taxMode === 'manual' || (d.taxSig && firma === d.taxSig);
  return h.replace(/<td><select id="b_conceptos_(\d+)_objeto"[\s\S]*?<\/select><\/td>(?:<td><select id="b_conceptos_\1_iva"[\s\S]*?<\/select><\/td><td><select id="b_conceptos_\1_retIsr"[\s\S]*?<\/select><\/td><td><select id="b_conceptos_\1_retIva"[\s\S]*?<\/select><\/td>|<td class="muted small" colspan="3">Sin impuestos<\/td>|<td colspan="3" class="small">[\s\S]*?<\/td>)/g, (m, i) => {
    const c = d.conceptos[+i]; if (!ok) return `<td class="small muted">${conceptoListo(c) ? 'Por confirmar' : '—'}</td>`;
    const k = calcConcepto(Object.assign({}, c, {_tm: d.taxMode === 'manual'}), d.tipo);
    const t = k.tras.map(x => `${IMP_TXT[x.imp]} ${x.factor === 'Exento' ? 'exento' : x.factor === 'Cuota' ? '$' + num(x.tasa) : PCT(x.tasa)}`).concat(k.ret.map(x => `Ret. ${IMP_TXT[x.imp]} ${PCT(x.tasa)}`));
    return `<td class="small"><button class="link" data-a="taxGo">${t.length ? t.map(x => { const k = x.lastIndexOf(' '); return `<span class="tx"><span>${esc(x.slice(0, k))}</span> <span>${esc(x.slice(k + 1))}</span></span>`; }).join('<span class="sep"> · </span>') : 'Sin impuestos'}</button></td>`;
  });
};

/* ---- Acciones ---- */
A.taxAceptar = () => {
  const d = S.draft; if (!d) return; const sug = sugerenciaDoc(d);
  d.conceptos.forEach((c, i) => { const s = sug[i]; Object.assign(c, {objeto: s.objeto, iva: s.iva, retIsr: s.retIsr, retIva: s.retIva}); delete c.taxMan; });
  d.taxMode = 'auto'; d.taxSig = firmaSug(sug); delete d.taxPend; render(); toast('Impuestos aplicados según la sugerencia.', 'ok');
};
A.taxManual = () => {
  const d = S.draft; if (!d) return; const sug = sugerenciaDoc(d);
  // Se guarda la sugerencia en los campos base para que el monitoreo de excepciones compare contra ella
  d.conceptos.forEach((c, i) => { const s = sug[i]; Object.assign(c, {objeto: s.objeto, iva: s.iva, retIsr: s.retIsr, retIva: s.retIva}); c.taxMan = {tras: [], ret: []}; });
  d.taxMode = 'manual'; delete d.taxSig; delete d.taxPend; render(); A.taxGo(); toast('Captura los traslados y retenciones de cada concepto con “+ Traslado” y “+ Retención”.');
};
A.taxMode = el => { const d = S.draft; if (!d) return; if (el.dataset.v === 'manual') return A.taxManual(); d.conceptos.forEach(c => { delete c.taxMan; }); d.taxMode = 'auto'; delete d.taxSig; d.taxPend = true; render(); A.taxGo(); };

/* ---- Validación: sin impuestos confirmados no se emite ---- */
const _validarImp = validar;
validar = function (d, em) {
  const v = _validarImp(d, em); if (!d || d.tipo === 'T' || d.tipo === 'P' || S._enDry) return v;
  if (d.taxMode === 'manual') {
    d.conceptos.forEach((c, i) => { if (['02', '05', '07'].includes(c.objeto) && c.taxMan && !c.taxMan.tras.length && !c.taxMan.ret.some(t => t.on !== false)) v.E.push({m: `Concepto ${i + 1}: es objeto de impuesto (${c.objeto}) pero no capturaste ningún impuesto. Agrega un traslado o cambia ObjetoImp.`, ley: 'Anexo 20, ObjetoImp', attr: 'Impuestos', code: 'CFDI40171'}); });
  } else if (d.taxPend || d.taxSig) {
    if (!d.conceptos.some(conceptoListo)) return v;
    if (!d.taxSig) v.E.push({m: 'Falta confirmar los impuestos: acepta la sugerencia o captúralos manualmente en la sección Impuestos.', ley: 'Anexo 20, nodo Impuestos', attr: 'Impuestos'});
    else if (firmaSug(sugerenciaDoc(d)) !== d.taxSig) v.E.push({m: 'Los conceptos o el cliente cambiaron después de aceptar los impuestos: revisa la sugerencia y acéptala otra vez.', ley: 'Anexo 20, nodo Impuestos', attr: 'Impuestos'});
  }
  return v;
};

/* Borradores nuevos desde la interfaz: los impuestos se confirman en el paso 4 */
const _goImp = go;
go = function (v, keep) { _goImp(v, keep); if ((v === 'factura' || v === 'cartaporte') && !keep && S.draft && S.draft.tipo !== 'T') { S.draft.taxPend = true; render(); } };
const _aplicarBorradorImp = aplicarBorrador;
aplicarBorrador = function (b) { _aplicarBorradorImp(b); if (S.draft) { S.draft.taxPend = true; delete S.draft.taxSig; render(); } };

/* ============ FACTURA GLOBAL: Meses según Periodicidad ============
   c_Periodicidad 05 (bimestral) solo para régimen 621 y con c_Meses 13-18; las demás periodicidades usan 01-12. */
const mesesDe = per => CAT.meses.filter(m => per === '05' ? num(m[0]) >= 13 : num(m[0]) <= 12);
const periodicidadesDe = em => CAT.periodicidad.filter(p => p[0] !== '05' || (em && em.regimen === '621'));
function ajustarMeses(g) {
  const m = num(g.meses), hoy = new Date().getMonth() + 1;
  if (g.periodicidad === '05') { if (!(m >= 13 && m <= 18)) g.meses = String(13 + Math.floor(((m >= 1 && m <= 12 ? m : hoy) - 1) / 2)); }
  else if (!(m >= 1 && m <= 12)) g.meses = pad(m >= 13 && m <= 18 ? (m - 13) * 2 + 1 : hoy);
}
['factura', 'cartaporte'].forEach(v => {
  const f = VIEWS[v];
  VIEWS[v] = () => {
    const d = S.draft, em = EM();
    if (d && d.global && d.global.on) { if (!periodicidadesDe(em).some(p => p[0] === d.global.periodicidad)) d.global.periodicidad = '04'; ajustarMeses(d.global); }
    let h = f(); if (!d || !d.global || !d.global.on) return h;
    const per = sel('global.periodicidad', periodicidadesDe(em), d.global.periodicidad, true, undefined, 'data-r="1"');
    const mes = sel('global.meses', mesesDe(d.global.periodicidad), d.global.meses, true);
    h = h.replace(/<select id="b_global_periodicidad"[\s\S]*?<\/select>/, () => per).replace(/<select id="b_global_meses"[\s\S]*?<\/select>/, () => mes);
    return h.replace('<label>Mes o bimestre</label>', `<label>${d.global.periodicidad === '05' ? 'Bimestre' : 'Mes'}</label>`);
  };
});
document.addEventListener('change', e => {
  const el = e.target, d = S.draft;
  if (d && d.global && el.dataset.b === 'global.periodicidad') { d.global.periodicidad = el.value; ajustarMeses(d.global); setTimeout(render, 0); }
});
