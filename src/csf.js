/* ============ CONSTANCIA DE SITUACIÓN FISCAL (CSF) ============
   El usuario carga el PDF de su constancia (la que descarga del portal del SAT). Se lee en el navegador con pdf.js
   (sin IA y sin enviarla a ningún servidor) y se guardan en el emisor solo los datos: RFC, idCIF, nombre o razón
   social, código postal, estatus en el padrón, regímenes y fecha de emisión. El PDF no se guarda.
   Con esos datos, antes de timbrar se revisa que la factura coincida con lo que el SAT tiene registrado:
     · RFC de la constancia = RFC del emisor; estatus ACTIVO.
     · Nombre o razón social exacto (CFDI 4.0 lo valida contra el RFC; sin régimen de capital).
     · Régimen fiscal del emisor entre los regímenes vigentes de la constancia.
     · Código postal del domicilio fiscal y antigüedad de la constancia (avisos). */

const today = () => nowLocal().slice(0, 10);
const MESES_ES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const sinAcentos = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const nombreFiscal = s => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();
const fechaDMY = s => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

/* Régimen escrito en la constancia → clave c_RegimenFiscal (por coincidencia de palabras con el catálogo) */
function regimenDeTexto(t) {
  const pal = x => new Set(sinAcentos(x).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['regimen', 'las', 'los', 'del', 'con', 'que', 'por'].includes(w)));
  const a = pal(t); let mejor = null, pm = 0;
  for (const [k, d] of CAT.regimen) { const b = pal(d); if (!b.size) continue; const comun = [...b].filter(w => a.has(w)).length, p = comun / Math.max(b.size, 1); if (p > pm) { pm = p; mejor = k; } }
  return pm >= 0.6 ? mejor : '';
}

/* Lee el texto de la constancia. Recibe el texto completo en una sola línea. */
function leerCSF(T) {
  T = ' ' + String(T || '').replace(/\s+/g, ' ') + ' ';
  const g = (re, i = 1) => { const m = T.match(re); return m ? m[i].trim() : ''; };
  const esCSF = /C[EÉ]DULA DE IDENTIFICACI[OÓ]N FISCAL|CONSTANCIA DE SITUACI[OÓ]N FISCAL/i.test(T);
  const rfc = g(/\bRFC:?\s*([A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3})\b/);
  const r = {esCSF, rfc, idCIF: g(/idCIF:?\s*(\d{6,13})/i), curp: g(/\bCURP:?\s*([A-Z]{4}\d{6}[A-Z0-9]{8})\b/)};
  const razon = g(/Denominaci[oó]n\s*\/?\s*Raz[oó]n Social:\s*(.+?)\s*(?=R[eé]gimen Capital:|Nombre Comercial:|Fecha inicio de operaciones:)/i);
  if (razon) { r.tipo = 'M'; r.nombre = nombreFiscal(razon); r.regimenCapital = g(/R[eé]gimen Capital:\s*(.*?)\s*(?=Nombre Comercial:|Fecha inicio de operaciones:)/i); }
  else {
    const n = g(/Nombre\s*\(s\):\s*(.+?)\s*(?=Primer Apellido:)/i), a1 = g(/Primer Apellido:\s*(.*?)\s*(?=Segundo Apellido:)/i), a2 = g(/Segundo Apellido:\s*(.*?)\s*(?=Fecha inicio de operaciones:|Estatus en el padr)/i);
    r.tipo = 'F'; r.nombre = nombreFiscal([n, a1, a2].filter(Boolean).join(' '));
  }
  r.estatus = g(/Estatus en el padr[oó]n:\s*([A-ZÁÉÍÓÚ ]+?)\s*(?=Fecha de [uú]ltimo|Nombre Comercial|Datos del domicilio|$)/i).toUpperCase();
  r.cp = g(/C[oó]digo Postal:\s*(\d{5})/i);
  r.municipio = g(/Nombre del Municipio o Demarcaci[oó]n Territorial:\s*(.+?)\s*(?=Nombre de la Entidad Federativa:|Entre Calle:|$)/i);
  r.entidad = g(/Nombre de la Entidad Federativa:\s*(.+?)\s*(?=Entre Calle:|Y Calle:|Correo Electr|Tel\. ?Fijo|Actividades Econ|$)/i);
  const fe = T.match(/\bA\s+(\d{1,2})\s+DE\s+([A-ZÁÉÍÓÚ]+)\s+DE\s+(\d{4})\b/i);
  if (fe) { const mes = MESES_ES.indexOf(sinAcentos(fe[2]).toUpperCase()) + 1; if (mes) r.emitida = `${fe[3]}-${pad(mes)}-${pad(+fe[1])}`; }
  // Regímenes: tabla «Régimen · Fecha Inicio · Fecha Fin» entre «Regímenes:» y «Obligaciones:»
  const seg = (T.match(/Reg[ií]menes:?\s*(.*?)\s*(?=Obligaciones:|Sus datos personales|Cadena Original|$)/i) || [])[1] || '';
  r.regimenes = [];
  const re = /((?:R[eé]gimen|Personas|Sueldos|Arrendamiento|Incorporaci|Actividades|Ingresos|Dem[aá]s|Sin obligaciones|Residentes|Coordinados|Sociedades|Opcional)[^\d]*?)\s+(\d{2}\/\d{2}\/\d{4})(?:\s+(\d{2}\/\d{2}\/\d{4}))?/gi;
  let m; while ((m = re.exec(seg.replace(/R[eé]gimen\s+Fecha Inicio\s+Fecha Fin/i, ' ')))) {
    const texto = m[1].replace(/\s+/g, ' ').trim(); r.regimenes.push({texto, clave: regimenDeTexto(texto), inicio: fechaDMY(m[2]), fin: fechaDMY(m[3])});
  }
  return r;
}
const regimenesVigentes = c => (c.regimenes || []).filter(x => !x.fin || x.fin >= today());
const diasDesde = f => f ? Math.floor((new Date(today()) - new Date(f)) / 864e5) : null;
const csfVerificarURL = c => c.idCIF && c.rfc ? `https://siat.sat.gob.mx/app/qr/faces/pages/mobile/validadorqr.jsf?D1=10&D2=1&D3=${encodeURIComponent(c.idCIF + '_' + c.rfc)}` : '';

/* Diferencias entre el emisor y su constancia: [{campo, ok, perfil, csf, grave}] */
function csfComparar(em, c) {
  const vig = regimenesVigentes(c);
  return [
    {campo: 'RFC', ok: c.rfc === em.rfc, perfil: em.rfc, csf: c.rfc, grave: true},
    {campo: 'Estatus en el padrón', ok: c.estatus === 'ACTIVO', perfil: 'Debe ser ACTIVO', csf: c.estatus || 'No se leyó', grave: true},
    {campo: 'Nombre o razón social', ok: nombreFiscal(em.nombre) === c.nombre, perfil: em.nombre, csf: c.nombre, grave: true, acentos: sinAcentos(nombreFiscal(em.nombre)) === sinAcentos(c.nombre)},
    {campo: 'Régimen fiscal', ok: vig.some(x => x.clave === em.regimen), perfil: `${em.regimen} · ${lbl(CAT.regimen, em.regimen)}`, csf: vig.map(x => x.clave ? `${x.clave} · ${lbl(CAT.regimen, x.clave)}` : x.texto).join('; ') || 'Sin regímenes vigentes', grave: true},
    {campo: 'Código postal del domicilio fiscal', ok: !c.cp || c.cp === em.cp, perfil: em.cp, csf: c.cp || 'No se leyó'},
  ];
}

/* ---- Sección en Configuración → Perfil fiscal ---- */
function csfHTML() {
  const em = EM(); if (!em) return '';
  const c = em.csf, carga = `<label class="btn${c ? ' ghost' : ''} sm csfbtn">${c ? 'Reemplazar constancia' : 'Cargar constancia (PDF)'}<input type="file" accept="application/pdf,.pdf" data-a2="csfArchivo" hidden></label>`;
  const head = `<section class="card cfgcard csf"><div class="row wrap"><h2 class="grow">Constancia de Situación Fiscal · <span class="mono">${esc(em.rfc)}</span></h2>${carga}</div>`;
  if (!c) return head + `<p class="small">Carga el PDF de la constancia de este emisor (la descargas en sat.gob.mx con tu RFC y contraseña o e.firma). Folia la lee en tu navegador y, antes de timbrar, revisa que tu nombre, régimen y código postal coincidan con lo que tiene el SAT, para evitar rechazos.</p><p class="muted small">El PDF no se guarda ni se envía a ningún servidor: solo los datos que se leen de él.</p></section>`;
  const cmp = csfComparar(em, c), malos = cmp.filter(x => !x.ok), dias = diasDesde(c.emitida), vig = regimenesVigentes(c), url = csfVerificarURL(c);
  return head + `<p class="small">${chip(c.estatus === 'ACTIVO' ? 'Activo en el padrón' : 'Estatus: ' + (c.estatus || 'sin leer'), c.estatus === 'ACTIVO' ? 'ok' : 'bad')} Emitida el ${c.emitida ? fmtDate(c.emitida) : 'fecha no leída'}${dias != null && dias > 90 ? ` ${chip(`Tiene ${dias} días: descarga una reciente`, 'warn')}` : ''}${c.idCIF ? ` · idCIF <span class="mono">${esc(c.idCIF)}</span>` : ''}${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener">Verificar en el SAT</a>` : ''}</p>
  <div class="tw"><table class="csftbl"><thead><tr><th>Dato</th><th>Tu perfil</th><th>Constancia</th><th></th></tr></thead><tbody>${cmp.map(x => `<tr><td>${esc(x.campo)}</td><td>${esc(x.perfil || '—')}</td><td>${esc(x.csf || '—')}</td><td>${x.ok ? chip('Coincide', 'ok') : chip(x.grave ? 'No coincide' : 'Revisar', x.grave ? 'bad' : 'warn')}</td></tr>`).join('')}</tbody></table></div>
  ${vig.length > 1 ? `<p class="muted small">Regímenes vigentes: ${vig.map(x => esc(x.clave ? `${x.clave} · ${lbl(CAT.regimen, x.clave)}` : x.texto)).join('; ')}. Elige en tu perfil el que corresponde a las facturas que emites.</p>` : ''}
  ${malos.length ? `<div class="row wrap"><span class="small grow">${malos.length} dato(s) de tu perfil no coinciden con la constancia: las facturas se revisarán contra ella antes de timbrar.</span><button class="btn sm" data-a="csfAplicar">Actualizar mi perfil con la constancia</button></div>` : '<p class="small">Tu perfil coincide con la constancia.</p>'}
  <p class="muted small">Cargada el ${fmtDate(c.cargada)}. <button class="link small" data-a="csfQuitar">Quitar constancia</button></p></section>`;
}
CFG_EXTRA.emisores.push(csfHTML);

A2.csfArchivo = async el => {
  const f = el.files && el.files[0], em = EM(); if (!f || !em) return;
  if (f.size > 8e6) return toast('El archivo es muy grande para ser una constancia (máximo 8 MB).', 'bad');
  toast('Leyendo la constancia…');
  try {
    const filas = await renglonesPdf(await f.arrayBuffer()), c = leerCSF(filas.map(x => x.texto).join(' '));
    if (!c.esCSF || !c.rfc) throw new Error('No parece una Constancia de Situación Fiscal del SAT (o es una imagen escaneada sin texto). Descárgala de nuevo desde sat.gob.mx.');
    if (c.rfc !== em.rfc && !confirm(`La constancia es del RFC ${c.rfc}, pero el emisor activo es ${em.rfc}. ¿Guardarla de todos modos? Las facturas de este emisor marcarán el error.`)) return;
    em.csf = Object.assign(c, {cargada: today(), archivo: f.name.slice(0, 120)}); delete em.csf.esCSF;
    await saveRec('emisor', em);
    const malos = csfComparar(em, em.csf).filter(x => !x.ok).length;
    toast(malos ? `Constancia leída: ${malos} dato(s) de tu perfil no coinciden. Revísalos.` : 'Constancia leída: tu perfil coincide.', malos ? 'warn' : 'ok');
    render();
  } catch (e) { toast(e.message || 'No se pudo leer la constancia.', 'bad'); }
  finally { el.value = ''; }
};
A.csfAplicar = async () => {
  const em = EM(), c = em && em.csf; if (!c) return;
  const vig = regimenesVigentes(c).filter(x => x.clave), cambios = [];
  if (c.nombre && nombreFiscal(em.nombre) !== c.nombre) cambios.push(['nombre', c.nombre, 'Nombre']);
  if (c.cp && c.cp !== em.cp) cambios.push(['cp', c.cp, 'Código postal']);
  if (vig.length && !vig.some(x => x.clave === em.regimen)) cambios.push(['regimen', vig[0].clave, 'Régimen']);
  if (c.rfc !== em.rfc) return toast('La constancia es de otro RFC: carga la del emisor correcto.', 'bad');
  if (!cambios.length) return toast('No hay datos que actualizar.', 'ok');
  if (!confirm('Se actualizará tu perfil:\n' + cambios.map(([, v, l]) => `· ${l}: ${v}`).join('\n') + (vig.length > 1 ? '\n\nTienes varios regímenes vigentes; si facturas con otro, cámbialo en Editar.' : ''))) return;
  cambios.forEach(([k, v]) => { em[k] = v; }); await saveRec('emisor', em); toast('Perfil actualizado con la constancia.', 'ok'); render();
};
A.csfQuitar = async () => { const em = EM(); if (!em || !confirm('¿Quitar la constancia de este emisor? Las facturas ya no se revisarán contra ella.')) return; delete em.csf; await saveRec('emisor', em); render(); };

/* ---- Revisión de cada factura contra la constancia ---- */
const _validarCsf = validar;
validar = function (d, em) {
  const v = _validarCsf(d, em); if (!d || !em || !em.csf) return v;
  const L = 'Constancia de Situación Fiscal del emisor', ir = 'Revísalo en Configuración → Perfil fiscal.';
  csfComparar(em, em.csf).filter(x => !x.ok).forEach(x => {
    if (x.campo === 'Nombre o razón social') (x.acentos ? v.W : v.E).push({m: `Tu nombre o razón social (${em.nombre}) no es igual al de tu constancia (${x.csf})${x.acentos ? ': solo cambian los acentos' : ''}. El SAT rechaza el CFDI si no coincide. ${ir}`, ley: L + '; Anexo 20, Emisor/Nombre', attr: 'Nombre', code: x.acentos ? undefined : 'CFDI40139'});
    else if (x.campo === 'Régimen fiscal') v.E.push({m: `Tu régimen ${x.perfil} no está vigente en tu constancia (vigentes: ${x.csf}). ${ir}`, ley: L + '; Anexo 20, Emisor/RegimenFiscal', attr: 'RegimenFiscal', code: 'CFDI40140'});
    else if (x.campo === 'RFC') v.E.push({m: `La constancia cargada es del RFC ${x.csf}, no del emisor ${em.rfc}. ${ir}`, ley: L, attr: 'Rfc'});
    else if (x.campo === 'Estatus en el padrón') v.E.push({m: `Tu constancia indica estatus ${x.csf} en el padrón de contribuyentes: con un RFC que no está activo no se puede timbrar. ${ir}`, ley: L + '; CFF art. 29 fr. I', attr: 'Rfc'});
    else v.W.push({m: `El código postal de tu perfil (${em.cp}) no es el de tu domicilio fiscal en la constancia (${x.csf}). Si emites desde otra sucursal está bien; si no, actualízalo. ${ir}`, ley: L, attr: 'LugarExpedicion'});
  });
  const dias = diasDesde(em.csf.emitida);
  if (dias != null && dias > 90) v.W.push({m: `Tu constancia tiene ${dias} días. Si cambiaste de régimen o domicilio, descarga una reciente y cárgala en Configuración.`, ley: L});
  return v;
};
