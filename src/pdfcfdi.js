/* ============ LECTURA DEL PDF DE UNA FACTURA SIN IA (pdf.js) ============
   pdf.js (Mozilla, Apache-2.0) va incluido en vendor/pdfjs y se carga solo al usar esta función.
   1. Se extrae el texto de cada página con su posición y se arma en renglones (agrupando por la coordenada y).
   2. Un renglón es un concepto si trae una clave de 8 dígitos que existe en c_ClaveProdServ.
   3. Cantidad, valor unitario e importe se eligen entre los números del renglón buscando la combinación
      cantidad × unitario ≈ importe; si no cuadra, el concepto queda marcado para revisar.
   4. La unidad es la clave de c_ClaveUnidad que aparezca en el renglón; los renglones siguientes sin números
      se suman a la descripción (descripciones largas).
   5. Del documento se toman UUID, moneda, tipo de cambio y, si viene, el peso total impreso.
   Funciona con PDF generados por sistemas (con texto). Un PDF escaneado no tiene texto: ahí se necesita la IA o el XML. */

const PDFJS_BASE = 'vendor/pdfjs/';
let pdfjsCarga = null;
function cargarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return pdfjsCarga || (pdfjsCarga = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = PDFJS_BASE + 'pdf.min.js';
    s.onload = () => { if (!window.pdfjsLib) return ko(new Error('pdf.js no cargó')); window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_BASE + 'pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => { pdfjsCarga = null; ko(new Error('No se pudo cargar el lector de PDF (vendor/pdfjs).')); };
    document.head.appendChild(s);
  }));
}

async function renglonesPdf(buf) {
  const lib = await cargarPdfJs(), pdf = await lib.getDocument({data: buf, isEvalSupported: false}).promise, out = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
    const tc = await (await pdf.getPage(p)).getTextContent(), filas = [];
    tc.items.filter(it => it.str && it.str.trim()).forEach(it => {
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 8;
      let f = filas.find(r => Math.abs(r.y - y) <= Math.max(2.5, h * 0.35)); if (!f) filas.push(f = {y, items: []});
      f.items.push({x, s: it.str.trim()});
    });
    filas.sort((a, b) => b.y - a.y).forEach(f => { f.items.sort((a, b) => a.x - b.x); out.push({pag: p, y: f.y, x0: f.items[0].x, items: f.items, texto: f.items.map(i => i.s).join(' ').replace(/\s+/g, ' ').trim()}); });
  }
  return out;
}

const NUM_RE = /^\$?-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^\$?-?\d+(?:\.\d+)?$/;
const aNum = s => num(String(s).replace(/[$,]/g, ''));
const CORTE_RE = /\b(sub\s*total|total|i\.?v\.?a|impuestos?|traslad|retenc|sello|cadena original|folio fiscal|uuid|importe con letra|forma de pago|m[eé]todo de pago|condiciones|observaciones|este documento)\b/i;
const unidadesSet = () => new Set(CATSAT.unidad.map(u => u[0]));
/* Clave de unidad: 2-3 caracteres en mayúsculas con al menos una letra (H87, KGM, XBX…); se descartan claves solo numéricas */
const esUnidad = (t, U) => { const k = String(t).replace(/[^A-Za-z0-9]/g, ''); return /^[A-Z0-9]{2,3}$/.test(k) && /[A-Z]/.test(k) && k === k.toUpperCase() && U.has(k); };

/* Elige cantidad, unitario e importe que cuadren entre los números del renglón */
function cuadrar(nums) {
  let mejor = null;
  for (let k = nums.length - 1; k >= 0; k--) for (let j = 0; j < k; j++) for (let i = 0; i < nums.length; i++) {
    if (i === j || i === k) continue; const q = nums[i].v, vu = nums[j].v, imp = nums[k].v;
    if (q > 0 && vu > 0 && imp > 0 && Math.abs(q * vu - imp) <= Math.max(0.02, imp * 0.002)) { if (!mejor || imp > mejor.imp.v || (imp === mejor.imp.v && i < mejor.q.i)) mejor = {q: nums[i], vu: nums[j], imp: nums[k]}; }
  }
  return mejor;
}

/* Tipos de columna según el texto del encabezado */
function tipoColumna(t) {
  const x = normCob(t);
  if (/descuento|^desc\.?$/.test(x)) return 'descuento';
  if (/clave\s*(de\s*)?unidad|c\.?\s*unidad|unidad\s*sat|cve\.?\s*unidad/.test(x)) return 'cveunidad';
  if (/clave|prod\s*\/?\s*serv|prodserv|c\.?\s*sat/.test(x)) return 'clave';
  if (/cantidad|^cant\.?$/.test(x)) return 'cant';
  if (/unitario|precio|p\.?\s*u\.?$|valor\s*u/.test(x)) return 'vu';
  if (/descrip|concepto|articulo|producto/.test(x)) return 'desc';
  if (/unidad|^u\.?m\.?$|medida/.test(x)) return 'unidad';
  if (/importe|monto|^total$|subtotal/.test(x)) return 'importe';
  return '';
}
/* El encabezado puede venir partido en dos o tres renglones ("Valor" / "unitario"): se juntan los renglones vecinos
   sin números y los textos que caen en la misma columna (misma x aproximada) */
function encabezado(filas) {
  for (let i = 0; i < filas.length; i++) {
    const sinNum = f => f && f.pag === filas[i].pag && !/\d{2,}/.test(f.texto) && Math.abs(f.y - filas[i].y) < 18;
    const grupo = [filas[i - 1], filas[i], filas[i + 1], filas[i + 2]].filter((f, k) => f && (f === filas[i] || (sinNum(f) && (k !== 3 || sinNum(filas[i + 1])))));
    const celdas = [];
    grupo.sort((a, b) => b.y - a.y).forEach(f => f.items.forEach(it => { const c = celdas.find(c => Math.abs(c.x - it.x) < 20); if (c) { c.s += ' ' + it.s; c.x = Math.min(c.x, it.x); } else celdas.push({x: it.x, s: it.s}); }));
    const cols = celdas.map(c => ({x: c.x, tipo: tipoColumna(c.s)})).filter(c => c.tipo);
    const tipos = new Set(cols.map(c => c.tipo));
    if (tipos.has('desc') && (tipos.has('cant') || tipos.has('importe')) && tipos.size >= 3) return {i: filas.indexOf(grupo[grupo.length - 1]), cols: cols.sort((a, b) => a.x - b.x)};
  }
  return null;
}
function porColumnas(filas, H) {
  const U = unidadesSet(), col = x => { let t = H.cols[0].tipo; for (const c of H.cols) if (x + 3 >= c.x) t = c.tipo; return t; };
  let fin = filas.length; for (let i = H.i + 1; i < filas.length; i++) if (CORTE_RE.test(filas[i].texto) && !/^\d{8}$/.test(filas[i].items[0].s)) { fin = i; break; }
  const zona = filas.slice(H.i + 1, fin);
  const anclas = zona.filter(f => f.items.some(it => /^\d{8}$/.test(it.s) && ((PS.map && PS.map.has(it.s)) || (PSCP.map && PSCP.map.has(it.s)))));
  if (!anclas.length) return [];
  const grupos = anclas.map(a => ({a, filas: [a]}));
  zona.forEach(f => { if (anclas.includes(f)) return; let mejor = null, dist = Infinity; grupos.forEach(g => { if (g.a.pag !== f.pag) return; const d = Math.abs(g.a.y - f.y); if (d < dist) { dist = d; mejor = g; } }); if (mejor && dist < 40) mejor.filas.push(f); });
  return grupos.map(g => {
    const celdas = {}; g.filas.sort((a, b) => b.y - a.y).forEach(f => f.items.forEach(it => { const t = col(it.x); if (f !== g.a && t !== 'desc') return; (celdas[t] = celdas[t] || []).push(it.s); }));
    const txt = t => (celdas[t] || []).join(' ').replace(/\s+/g, ' ').trim();
    const clave = (txt('clave').match(/\b\d{8}\b/) || g.a.items.map(i => i.s).filter(s => /^\d{8}$/.test(s)))[0];
    const uniTok = (txt('cveunidad') + ' ' + txt('unidad')).split(' ').find(t => esUnidad(t, U)) || g.a.items.map(i => i.s).find(t => esUnidad(t, U)) || '';
    const n = t => { const m = txt(t).match(/-?[\d,]+(?:\.\d+)?/); return m ? aNum(m[0]) : 0; };
    let cantidad = n('cant'), vu = n('vu'), importe = n('importe');
    const nums = g.a.items.map((it, i) => ({i, v: aNum(it.s), t: it.s})).filter(x => NUM_RE.test(x.t) && !/^\d{8}$/.test(x.t));
    if (!(cantidad > 0 && vu > 0 && importe > 0)) { const c = cuadrar(nums); if (c) { cantidad = cantidad || c.q.v; vu = vu || c.vu.v; importe = importe || c.imp.v; } }
    const ok = cantidad > 0 && vu > 0 && importe > 0 && Math.abs(cantidad * vu - importe) <= Math.max(0.02, importe * 0.002) + n('descuento');
    return {clave, descripcion: txt('desc'), cantidad: cantidad || 1, claveUnidad: uniTok.replace(/[^A-Z0-9]/g, ''), valorUnitario: vu, importe, revisar: !ok || !uniTok || !txt('desc')};
  }).filter(c => c.clave);
}
function parsearConceptos(filas) {
  const U = unidadesSet(), texto = filas.map(f => f.texto).join('\n'), H = encabezado(filas);
  const conceptos = H ? porColumnas(filas, H) : [];
  if (!conceptos.length) conceptos.push(...porRenglones(filas, U));
  return resumenPdf(conceptos, texto);
}
function porRenglones(filas, U) {
  const conceptos = [];
  let actual = null, extra = 0;
  filas.forEach(f => {
    const toks = f.texto.split(' ');
    const claveIdx = toks.findIndex(t => /^\d{8}$/.test(t) && ((PS.map && PS.map.has(t)) || (PSCP.map && PSCP.map.has(t))));
    if (claveIdx < 0) {
      // Continuación de la descripción: sin números de importe y antes de los totales
      if (actual && extra < 3 && !CORTE_RE.test(f.texto) && !toks.some(t => NUM_RE.test(t) && aNum(t) > 0 && /[.,]/.test(t)) && f.texto.length < 160) { actual.descripcion += ' ' + f.texto; extra++; }
      else if (actual && CORTE_RE.test(f.texto)) { actual = null; }
      return;
    }
    const clave = toks[claveIdx], nums = [];
    toks.forEach((t, i) => { if (i !== claveIdx && NUM_RE.test(t)) nums.push({i, v: aNum(t), t}); });
    const c = cuadrar(nums);
    const unidadIdx = toks.findIndex((t, i) => i !== claveIdx && esUnidad(t, U));
    const claveUnidad = unidadIdx >= 0 ? toks[unidadIdx].toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    const nomUnidad = claveUnidad ? normCob(UNIDAD_MAP.get(claveUnidad) || '') : '';
    const usados = new Set([claveIdx, unidadIdx].concat(c ? [c.q.i, c.vu.i, c.imp.i] : []));
    // El nombre de la unidad solo se quita si va justo después de su clave ("H87 Pieza")
    if (unidadIdx >= 0 && nomUnidad && toks[unidadIdx + 1] && nomUnidad.split(' ').includes(normCob(toks[unidadIdx + 1]))) usados.add(unidadIdx + 1);
    // Descripción: palabras que no son clave, unidad ni los importes; se quitan importes sueltos al final (descuento, impuestos)
    let desc = toks.filter((t, i) => !usados.has(i)).join(' ');
    desc = desc.replace(/(\s+\$?-?[\d,]+\.\d{2})+\s*$/, '').replace(/^(\$?-?[\d,]+(\.\d+)?\s+)+/, '');
    desc = desc.replace(/\b(0[1-8])\b\s*$/, '').replace(/\s+/g, ' ').trim();
    actual = {clave, descripcion: desc, cantidad: c ? c.q.v : (nums[0] ? nums[0].v : 1), claveUnidad, valorUnitario: c ? c.vu.v : 0, importe: c ? c.imp.v : (nums.length ? nums[nums.length - 1].v : 0), revisar: !c || !claveUnidad};
    extra = 0; conceptos.push(actual);
  });
  return conceptos;
}
function resumenPdf(conceptos, texto) {
  const uuid = (texto.match(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i) || [])[0] || '';
  const moneda = (texto.match(/moneda[^A-Z\n]{0,20}\b(MXN|USD|EUR|CAD|GBP|JPY)\b/i) || texto.match(/\b(USD|EUR)\b/) || [])[1] || 'MXN';
  const tc = aNum((texto.match(/tipo\s*de\s*cambio[^\d\n]{0,10}([\d,]+\.?\d*)/i) || [])[1] || 0) || 1;
  const pm = texto.match(/peso\s*(?:bruto|neto|total)?[^\d\n]{0,20}([\d,]+(?:\.\d+)?)\s*(kg|kgs|kilos|kilogramos|ton|toneladas|tons)\b/i);
  const pesoTotal = pm ? aNum(pm[1]) * (/^t/i.test(pm[2]) ? 1000 : 1) : 0;
  conceptos.forEach(c => { c.descripcion = c.descripcion.slice(0, 1000); c.valorMXN = r2(c.importe * (moneda === 'MXN' ? 1 : tc)); });
  return {conceptos, uuid, moneda, tc, pesoTotal, conTexto: texto.replace(/\s/g, '').length > 30};
}

async function leerPdfFactura(file) {
  await Promise.all([psLoad(), pscpLoad()]);
  const filas = await renglonesPdf(await file.arrayBuffer());
  return parsearConceptos(filas);
}
