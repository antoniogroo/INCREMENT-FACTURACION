/* ============ CARTA PORTE: MERCANCÍAS DESDE LA FACTURA ============
   El usuario carga la factura de la mercancía que va a transportar:
     · XML (CFDI): se lee en el navegador, exacto.
     · PDF: se lee en el navegador con pdf.js (src/pdfcfdi.js), sin IA. Se muestra una vista previa para confirmar.
       Si el PDF es escaneado (sin texto) o no se encuentran conceptos, se ofrece la IA del servidor como respaldo.
   El peso (PesoEnKg) se calcula sin IA con src/pesos.js; solo lo que quede sin peso se puede estimar con IA. */

function leerCFDI(texto) {
  const x = new DOMParser().parseFromString(texto, 'application/xml');
  if (x.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un XML válido.');
  const comp = x.getElementsByTagNameNS('*', 'Comprobante')[0]; if (!comp) throw new Error('El XML no es un CFDI (no tiene nodo Comprobante).');
  const tc = num(comp.getAttribute('TipoCambio')) || 1, moneda = comp.getAttribute('Moneda') || 'MXN';
  const tfd = x.getElementsByTagNameNS('*', 'TimbreFiscalDigital')[0];
  const nodo = [...comp.children].find(n => n.localName === 'Conceptos');
  const conceptos = nodo ? [...nodo.children].filter(n => n.localName === 'Concepto') : [];
  if (!conceptos.length) throw new Error('El CFDI no tiene conceptos.');
  return {ref: `${comp.getAttribute('Serie') || ''}${comp.getAttribute('Folio') || ''}` || 'CFDI', uuid: tfd ? tfd.getAttribute('UUID') : '',
    items: conceptos.map(c => ({clave: c.getAttribute('ClaveProdServ') || '', descripcion: c.getAttribute('Descripcion') || '', cantidad: num(c.getAttribute('Cantidad')), claveUnidad: c.getAttribute('ClaveUnidad') || '', valorMXN: r2(num(c.getAttribute('Importe')) * (moneda === 'MXN' ? 1 : tc))}))};
}
const leerB64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => ko(r.error); r.readAsDataURL(f); });
const iaMercEndpoint = () => { const ia = window.FOLIA_CONFIG && window.FOLIA_CONFIG.ia; return ia && ia.endpoint ? ia.endpoint.replace(/\/chat$/, '/mercancias') : ''; };
async function iaMercancias(body) {
  const api = window.FOLIA_CONFIG && window.FOLIA_CONFIG.api;
  const headers = Object.assign({'Content-Type': 'application/json'}, api && api.headers ? await api.headers() : {});
  const r = await fetch(iaMercEndpoint(), {method: 'POST', headers, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.detail || 'El asistente no respondió.'); return j;
}
const PESO_PROMPT = 'Eres un experto en logística de autotransporte en México. Para cada mercancía estima el PESO BRUTO TOTAL en kilogramos de la cantidad indicada (incluye empaque típico). Usa la descripción, la clave SAT y la unidad. Indica en "supuesto" el criterio en pocas palabras (p. ej. "saco de cemento de 50 kg"). Si no hay forma razonable de estimarlo, pon 0 y explica por qué.';

/* Completa el peso de cada concepto con los métodos sin IA */
function pesosLocales(items) { items.forEach(it => { if (num(it.pesoKg) > 0) return; const e = estimarPesoLocal(it); if (e) { it.pesoKg = r2(e.kg * 1000) / 1000; it.pesoFuente = e.fuente; } }); }

function agregarMercancias(items, ref) {
  const d = S.draft; if (!d || !d.cp) return;
  const nuevas = items.map(it => { const fl = ccpFlag(it.clave); return {bien: it.clave, desc: String(it.descripcion || '').slice(0, 1000), cant: String(it.cantidad || 1), unidad: it.claveUnidad || 'H87',
    peso: num(it.pesoKg) > 0 ? String(r2(num(it.pesoKg))) : '', pesoNota: num(it.pesoKg) > 0 ? (it.pesoFuente || '') : '', valor: it.valorMXN ? String(r2(it.valorMXN)) : '', peligroso: fl === '1' ? 'Sí' : 'No', cvePel: '', embalaje: '', origen: ref || ''}; });
  const vacias = d.cp.merc.length && d.cp.merc.every(m => !m.bien && !m.desc);
  d.cp.merc = (vacias ? [] : d.cp.merc).concat(nuevas);
  const sinPeso = nuevas.filter(m => !(num(m.peso) > 0)).length;
  render(); const info = $('#mercinfo');
  if (info) info.textContent = `${nuevas.length} mercancías cargadas de ${ref}.${sinPeso ? ` ${sinPeso} sin peso: pulsa “Estimar pesos” o captúralo.` : ''}`;
  toast(`${nuevas.length} mercancías agregadas desde la factura.`, 'ok');
  if (nuevas.some(m => m.peligroso === 'Sí')) toast('Hay mercancías clasificadas como material peligroso: captura su clave UN y embalaje.', 'warn');
}

/* Vista previa de lo leído del PDF: el usuario confirma o corrige antes de agregar */
let PDF_PREV = null;
function vistaPrevia(res, nombre) {
  PDF_PREV = {res, nombre};
  const c = res.conceptos;
  openModal(`<header class="mh"><div><h3>${c.length} concepto(s) encontrados</h3><p class="hsub">Lectura del PDF sin IA · ${esc(nombre)}</p></div><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
  <p class="muted small">${res.uuid ? `UUID ${esc(res.uuid)} · ` : ''}Moneda ${esc(res.moneda)}${res.moneda !== 'MXN' ? ` · tipo de cambio ${res.tc}` : ''}${res.pesoTotal ? ` · el PDF indica un peso de <b>${res.pesoTotal.toLocaleString('es-MX')} kg</b>` : ''}. Revisa los datos: puedes corregirlos aquí o después en cada mercancía.</p>
  <div class="tw"><table class="prevtbl"><thead><tr><th></th><th>Clave</th><th>Descripción</th><th class="n">Cantidad</th><th>Unidad</th><th class="n">Valor MXN</th><th class="n">Peso kg</th><th>Origen del peso</th></tr></thead><tbody>
  ${c.map((k, i) => `<tr${k.revisar ? ' class="rev"' : ''}><td><input type="checkbox" data-pv="${i}|on" checked aria-label="Incluir"></td><td class="mono">${esc(k.clave)}</td>
    <td><input data-pv="${i}|descripcion" value="${esc(k.descripcion)}"></td><td><input class="mono r" data-pv="${i}|cantidad" value="${esc(String(k.cantidad))}"></td>
    <td><input class="mono up" data-pv="${i}|claveUnidad" value="${esc(k.claveUnidad)}" maxlength="3" style="width:4rem"></td><td class="n">${money(k.valorMXN)}</td>
    <td><input class="mono r" data-pv="${i}|pesoKg" value="${num(k.pesoKg) > 0 ? esc(String(k.pesoKg)) : ''}" placeholder="—" style="width:6rem"></td><td class="small muted">${esc(k.pesoFuente || (k.revisar ? 'Revisa cantidad y unidad' : ''))}</td></tr>`).join('')}
  </tbody></table></div>
  ${c.some(k => k.revisar) ? '<p class="small" style="color:var(--warn)">Las filas marcadas no cuadraron cantidad × precio = importe o no tienen unidad: revísalas.</p>' : ''}
  <footer class="mf">${iaMercEndpoint() ? '<button class="btn ghost" data-a="pdfConIA">Leer mejor con IA</button>' : ''}<button class="btn ghost" data-a="close">Cancelar</button><button class="btn" data-a="pdfAgregar">Agregar a mercancías</button></footer>`, true);
}
document.addEventListener('input', e => { const v = e.target.dataset.pv; if (!v || !PDF_PREV) return; const [i, k] = v.split('|'), c = PDF_PREV.res.conceptos[+i]; if (k === 'on') return; c[k] = ['cantidad', 'pesoKg'].includes(k) ? num(e.target.value) : e.target.value.trim(); if (k === 'pesoKg') c.pesoFuente = 'Capturado por ti'; });
document.addEventListener('change', e => { const v = e.target.dataset.pv; if (v && PDF_PREV && v.endsWith('|on')) PDF_PREV.res.conceptos[+v.split('|')[0]].on = e.target.checked; });

async function pdfConIA(file) {
  const info = $('#mercinfo'); if (info) info.textContent = 'La IA está leyendo ' + file.name + '… (puede tardar un minuto)';
  if (file.size > 20 * 1024 * 1024) throw new Error('El PDF pesa más de 20 MB.');
  const j = await iaMercancias({pdf: await leerB64(file), nombre: file.name}); if (j.nota) toast(j.nota, 'warn');
  const items = j.mercancias.map(m => Object.assign(m, {pesoFuente: num(m.pesoKg) > 0 ? 'Estimado con IA: ' + (m.supuesto || 'sin detalle') : ''}));
  pesosLocales(items); agregarMercancias(items, file.name + ' (leído con IA)');
}

A2.mercFactura = async el => {
  const d = S.draft; if (!d || !d.cp) return; const files = [...(el.files || [])]; el.value = ''; if (!files.length) return;
  const info = $('#mercinfo'), avance = t => { if (info) info.textContent = t; };
  await pscpLoad();
  for (const f of files) {
    try {
      if (/\.xml$/i.test(f.name) || f.type.includes('xml')) {
        avance('Leyendo ' + f.name + '…'); const x = leerCFDI(await f.text()); pesosLocales(x.items);
        agregarMercancias(x.items, x.uuid ? `${x.ref} (${x.uuid.slice(0, 8)}…)` : x.ref);
      } else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        avance('Leyendo ' + f.name + ' con pdf.js…');
        let res; S._pdfFile = f; PDF_PREV = null;
        try { res = await leerPdfFactura(f); }
        catch (e) { if (!iaMercEndpoint() || /cargar el lector/.test(e.message || '')) throw new Error('No se pudo abrir el PDF (' + (e.message || e) + '). ¿Está protegido o dañado? Prueba con el XML.'); avance('No se pudo abrir el PDF con pdf.js; se usará la IA…'); await pdfConIA(f); continue; }
        if (!res.conceptos.length) {
          const motivo = res.conTexto ? 'No se encontraron renglones con clave SAT de producto en el PDF.' : 'El PDF no tiene texto (parece escaneado).';
          if (iaMercEndpoint()) { avance(motivo + ' Se usará la IA…'); await pdfConIA(f); }
          else { avance(''); toast(motivo + ' Carga el XML de la factura o captura las mercancías.', 'warn'); }
          continue;
        }
        pesosLocales(res.conceptos);
        if (res.pesoTotal) repartirPeso(res.conceptos, res.pesoTotal, `peso total del PDF (${res.pesoTotal.toLocaleString('es-MX')} kg)`);
        avance(''); vistaPrevia(res, f.name);
      } else toast(`${f.name}: usa un archivo XML o PDF.`, 'warn');
    } catch (e) { avance(''); toast(`${f.name}: ${e.message || 'no se pudo leer'}`, 'bad'); }
  }
};
Object.assign(A, {
  pdfAgregar: () => { if (!PDF_PREV) return; const sel = PDF_PREV.res.conceptos.filter(c => c.on !== false); closeModal(); const n = PDF_PREV.nombre; PDF_PREV = null; if (sel.length) agregarMercancias(sel, n); },
  pdfConIA: async () => { const f = S._pdfFile; closeModal(); PDF_PREV = null; if (!f) return; try { await pdfConIA(f); } catch (e) { toast(e.message, 'bad'); } },
  mercPesos: async el => {
    const d = S.draft; if (!d || !d.cp) return; el.disabled = true; el.textContent = 'Estimando…';
    try {
      let local = 0;
      d.cp.merc.forEach(m => { if (num(m.peso) > 0) return; const e = estimarPesoLocal({clave: m.bien, descripcion: m.desc, cantidad: m.cant, claveUnidad: m.unidad}); if (e) { m.peso = String(r2(e.kg)); m.pesoNota = e.fuente; local++; } });
      const quedan = d.cp.merc.filter(m => !(num(m.peso) > 0)).length;
      let ia = 0, aviso = '';
      if (quedan) { try { ia = await estimarPesosIA(d.cp.merc); } catch (e) { aviso = e.message; } }
      render();
      const msg = [local && `${local} sin IA`, ia && `${ia} con IA`].filter(Boolean).join(' y ');
      toast(msg ? `Peso estimado: ${msg}. Confírmalo con la remisión o la báscula.` + (aviso ? ' ' + aviso : '') : (aviso || 'Todas las mercancías ya tienen peso.'), msg ? 'ok' : 'warn');
    } finally { el.disabled = false; el.textContent = 'Estimar pesos'; }
  }
});
A.mercPesosIA = A.mercPesos;

/* IA solo para lo que no se pudo calcular */
async function estimarPesosIA(merc) {
  const pend = merc.map((m, i) => ({i, m})).filter(x => !(num(x.m.peso) > 0)); if (!pend.length) return 0;
  const items = pend.map(({m}) => ({clave: m.bien, descripcion: m.desc, cantidad: num(m.cant), claveUnidad: m.unidad}));
  let res;
  if (iaMercEndpoint()) res = (await iaMercancias({items})).mercancias;
  else if ((await ayudaMotor()) === 'claude') res = (await AYUDA.sample.json(`${PESO_PROMPT}\nResponde SOLO con JSON: {"mercancias":[{"pesoKg":número,"supuesto":"texto"}]} en el mismo orden.\n\nMercancías: ${JSON.stringify(items)}`)).mercancias;
  else throw new Error(`${pend.length} mercancía(s) sin peso: no hay datos suficientes en la unidad ni en la descripción. Captúralo de la remisión o báscula, o guarda el peso por unidad en tus Productos.`);
  let n = 0;
  pend.forEach(({m}, k) => { const r = (res || [])[k]; if (r && num(r.pesoKg) > 0) { m.peso = String(r2(num(r.pesoKg))); m.pesoNota = 'Estimado con IA: ' + (r.supuesto || 'sin detalle'); n++; } });
  return n;
}

/* Sección Mercancías: botón de carga, notas de peso y aviso de estimación */
const _cpHTMLMerc = cartaPorteHTML;
cartaPorteHTML = function (d) {
  let h = _cpHTMLMerc(d);
  d.cp.merc.forEach((m, i) => { if (m.pesoNota) h = h.replace(new RegExp(`(<input id="b_cp_merc_${i}_peso"[^>]*>)`), `$1<small class="${/^Estimado/.test(m.pesoNota) ? 'est' : 'muted'}">${esc(m.pesoNota)}</small>`); });
  const faltan = d.cp.merc.some(m => !(num(m.peso) > 0));
  const barra = `<div class="mercload"><label class="btn sm" for="mercfile">Cargar factura de la mercancía (XML o PDF)</label><input type="file" id="mercfile" accept=".xml,.pdf,application/pdf,text/xml" multiple hidden data-a2="mercFactura">
    ${faltan && d.cp.merc.length ? '<button class="btn sm ghost" data-a="mercPesos">Estimar pesos</button>' : ''}
    <span class="muted small">XML y PDF se leen en tu navegador. El peso se calcula con la unidad, la descripción, tus productos o tus Carta Portes anteriores; la IA solo para lo que falte.</span>
    <p class="small muted" id="mercinfo" role="status" aria-live="polite"></p></div>`;
  return h.replace(/(<section class="card cpcard"><h2><span class="n">CP<\/span>Mercancías<\/h2><p class="muted small">[\s\S]*?<\/p>)/, (m0) => m0 + barra);
};
/* Al editar el peso a mano se quita la marca de estimado */
document.addEventListener('input', e => { const m = (e.target.dataset.b || '').match(/^cp\.merc\.(\d+)\.peso$/); if (m && S.draft && S.draft.cp) { const x = S.draft.cp.merc[+m[1]]; if (x) delete x.pesoNota; } });
/* Aviso antes de emitir si hay pesos estimados */
const _validarMerc = validar;
validar = function (d, em) {
  const v = _validarMerc(d, em);
  if (d && d.cp && d.cp.merc.some(m => /^Estimado/.test(m.pesoNota || ''))) v.W.push({m: 'Hay pesos de mercancía estimados (no exactos): confírmalos con la remisión, la lista de empaque o la báscula antes de emitir (PesoEnKg).', ley: 'Complemento Carta Porte 3.1, Mercancia@PesoEnKg', attr: 'PesoEnKg'});
  return v;
};
