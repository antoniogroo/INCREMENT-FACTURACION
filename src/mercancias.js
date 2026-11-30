/* ============ CARTA PORTE: MERCANCÍAS DESDE LA FACTURA ============
   El usuario carga la factura de la mercancía que va a transportar:
     · XML (CFDI): se lee en el navegador, exacto: clave, descripción, cantidad, unidad y valor de cada concepto.
     · PDF: lo lee la IA de tu servidor (POST /ia/mercancias); sin servidor, usa el XML.
   El peso en kg (obligatorio en Carta Porte) casi nunca viene en la factura:
     · se calcula solo cuando la unidad es de peso (KGM, GRM, TNE…);
     · en lo demás, la IA da una estimación con su supuesto, marcada para que el usuario la confirme. */

const PESO_UNIDAD = {KGM: 1, GRM: 0.001, TNE: 1000, MGM: 0.000001, LBR: 0.453592, ONZ: 0.0283495};
function pesoDirecto(unidad, cant) { const f = PESO_UNIDAD[String(unidad || '').toUpperCase()]; return f ? r2(num(cant) * f * 1000) / 1000 : null; }

function leerCFDI(texto) {
  const x = new DOMParser().parseFromString(texto, 'application/xml');
  if (x.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un XML válido.');
  const comp = x.getElementsByTagNameNS('*', 'Comprobante')[0]; if (!comp) throw new Error('El XML no es un CFDI (no tiene nodo Comprobante).');
  const tc = num(comp.getAttribute('TipoCambio')) || 1, moneda = comp.getAttribute('Moneda') || 'MXN';
  const tfd = x.getElementsByTagNameNS('*', 'TimbreFiscalDigital')[0], em = x.getElementsByTagNameNS('*', 'Emisor')[0];
  const nodo = [...comp.children].find(n => n.localName === 'Conceptos');
  const conceptos = nodo ? [...nodo.children].filter(n => n.localName === 'Concepto') : [];
  if (!conceptos.length) throw new Error('El CFDI no tiene conceptos.');
  return {
    ref: `${comp.getAttribute('Serie') || ''}${comp.getAttribute('Folio') || ''}`, uuid: tfd ? tfd.getAttribute('UUID') : '', emisor: em ? em.getAttribute('Nombre') || em.getAttribute('Rfc') : '', moneda,
    items: conceptos.map(c => ({clave: c.getAttribute('ClaveProdServ') || '', descripcion: c.getAttribute('Descripcion') || '', cantidad: num(c.getAttribute('Cantidad')), claveUnidad: c.getAttribute('ClaveUnidad') || '', unidad: c.getAttribute('Unidad') || '', valorMXN: r2(num(c.getAttribute('Importe')) * (moneda === 'MXN' ? 1 : tc))}))
  };
}
const leerB64 = f => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => ko(r.error); r.readAsDataURL(f); });
const iaMercEndpoint = () => { const ia = window.FOLIA_CONFIG && window.FOLIA_CONFIG.ia; return ia && ia.endpoint ? ia.endpoint.replace(/\/chat$/, '/mercancias') : ''; };
async function iaMercancias(body) {
  const api = window.FOLIA_CONFIG && window.FOLIA_CONFIG.api;
  const headers = Object.assign({'Content-Type': 'application/json'}, api && api.headers ? await api.headers() : {});
  const r = await fetch(iaMercEndpoint(), {method: 'POST', headers, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.detail || 'El asistente no respondió.'); return j;
}
const PESO_PROMPT = 'Eres un experto en logística de autotransporte en México. Para cada mercancía estima el PESO BRUTO TOTAL en kilogramos de la cantidad indicada (incluye empaque típico). Usa la descripción, la clave SAT y la unidad. Si la unidad ya es de peso, conviértela. Indica en "supuesto" el criterio en pocas palabras (p. ej. "saco de cemento de 50 kg"). Si no hay forma razonable de estimarlo, pon 0 y explica por qué.';

/* Estima pesos faltantes con la IA disponible */
async function estimarPesos(merc) {
  const pend = merc.map((m, i) => ({i, m})).filter(x => !(num(x.m.peso) > 0));
  if (!pend.length) return 0;
  const items = pend.map(({m}) => ({clave: m.bien, descripcion: m.desc, cantidad: num(m.cant), claveUnidad: m.unidad}));
  let res;
  if (iaMercEndpoint()) res = (await iaMercancias({items})).mercancias;
  else if ((await ayudaMotor()) === 'claude') {
    const v = await AYUDA.sample.json(`${PESO_PROMPT}\nResponde SOLO con JSON: {"mercancias":[{"pesoKg":número,"supuesto":"texto"}]} en el mismo orden.\n\nMercancías: ${JSON.stringify(items)}`);
    res = v.mercancias;
  } else throw new Error('Para estimar pesos con IA configura el servidor (Opción B) o abre la página dentro de claude.ai. Mientras tanto, captura el peso de la remisión o la báscula.');
  let n = 0;
  pend.forEach(({m}, k) => { const r = (res || [])[k]; if (r && num(r.pesoKg) > 0) { m.peso = String(r2(num(r.pesoKg))); m.pesoNota = 'Estimado con IA: ' + (r.supuesto || 'sin detalle'); n++; } });
  return n;
}

A2.mercFactura = async el => {
  const d = S.draft; if (!d || !d.cp) return; const files = [...(el.files || [])]; el.value = ''; if (!files.length) return;
  const info = $('#mercinfo'), avance = t => { if (info) info.textContent = t; };
  await pscpLoad();
  try {
    const nuevas = []; const fuentes = [];
    for (const f of files) {
      let datos;
      if (/\.xml$/i.test(f.name) || f.type.includes('xml')) { avance('Leyendo ' + f.name + '…'); datos = leerCFDI(await f.text()); datos.items.forEach(it => { it.pesoKg = pesoDirecto(it.claveUnidad, it.cantidad); }); }
      else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        if (!iaMercEndpoint()) throw new Error('Para leer un PDF se necesita la IA del servidor (Opción B). Carga el XML de la factura: se lee directo en el navegador.');
        if (f.size > 20 * 1024 * 1024) throw new Error('El PDF pesa más de 20 MB.');
        avance('La IA está leyendo ' + f.name + '… (puede tardar un minuto)');
        const j = await iaMercancias({pdf: await leerB64(f), nombre: f.name});
        datos = {ref: f.name, items: j.mercancias.map(m => Object.assign(m, {ia: true}))}; if (j.nota) toast(j.nota, 'warn');
      } else throw new Error(`${f.name}: usa un archivo XML o PDF.`);
      fuentes.push(datos.uuid ? `${datos.ref || 'CFDI'} (${datos.uuid.slice(0, 8)}…)` : datos.ref);
      datos.items.forEach(it => {
        const fl = ccpFlag(it.clave);
        nuevas.push({bien: it.clave, desc: String(it.descripcion || '').slice(0, 1000), cant: String(it.cantidad || 1), unidad: it.claveUnidad || 'H87', peso: num(it.pesoKg) > 0 ? String(r2(num(it.pesoKg))) : '',
          pesoNota: num(it.pesoKg) > 0 ? (it.ia ? 'Estimado con IA: ' + (it.supuesto || 'sin detalle') : pesoDirecto(it.claveUnidad, it.cantidad) ? 'Calculado desde la unidad de la factura' : '') : '',
          valor: it.valorMXN ? String(r2(it.valorMXN)) : '', peligroso: fl === '1' ? 'Sí' : 'No', cvePel: '', embalaje: '', origen: datos.ref || ''});
      });
    }
    const vacias = d.cp.merc.length && d.cp.merc.every(m => !m.bien && !m.desc);
    d.cp.merc = (vacias ? [] : d.cp.merc).concat(nuevas);
    const sinPeso = nuevas.filter(m => !(num(m.peso) > 0)).length;
    avance(`${nuevas.length} mercancías cargadas de ${fuentes.join(', ')}.${sinPeso ? ` ${sinPeso} sin peso: pulsa “Estimar pesos con IA” o captúralo.` : ''}`);
    render(); toast(`${nuevas.length} mercancías agregadas desde la factura.`, 'ok');
    if (nuevas.some(m => m.peligroso === 'Sí')) toast('Hay mercancías clasificadas como material peligroso: captura su clave UN y embalaje.', 'warn');
  } catch (e) { avance(''); toast(e.message || 'No se pudo leer la factura.', 'bad'); }
};
A.mercPesosIA = async el => {
  const d = S.draft; if (!d || !d.cp) return; el.disabled = true; el.textContent = 'Estimando…';
  try { const n = await estimarPesos(d.cp.merc); render(); toast(n ? `Peso estimado para ${n} mercancía(s). Confírmalo con la remisión o la báscula.` : 'Todas las mercancías ya tienen peso.', n ? 'ok' : ''); }
  catch (e) { toast(e.message || 'No se pudo estimar.', e.code === 'not_granted' ? 'warn' : 'bad'); }
  finally { el.disabled = false; el.textContent = 'Estimar pesos con IA'; }
};

/* Sección Mercancías: botón de carga, notas de peso y aviso de estimación */
const _cpHTMLMerc = cartaPorteHTML;
cartaPorteHTML = function (d) {
  let h = _cpHTMLMerc(d);
  d.cp.merc.forEach((m, i) => { if (m.pesoNota) h = h.replace(new RegExp(`(<input id="b_cp_merc_${i}_peso"[^>]*>)`), `$1<small class="${/^Estimado/.test(m.pesoNota) ? 'est' : 'muted'}">${esc(m.pesoNota)}</small>`); });
  const faltan = d.cp.merc.some(m => !(num(m.peso) > 0));
  const barra = `<div class="mercload"><label class="btn sm" for="mercfile">Cargar factura de la mercancía (XML o PDF)</label><input type="file" id="mercfile" accept=".xml,.pdf,application/pdf,text/xml" multiple hidden data-a2="mercFactura">
    ${faltan && d.cp.merc.length ? '<button class="btn sm ghost" data-a="mercPesosIA">Estimar pesos con IA</button>' : ''}
    <span class="muted small">Se llenan clave, descripción, cantidad, unidad y valor de cada concepto${iaMercEndpoint() ? '; el PDF lo lee la IA' : '; para PDF se necesita la IA del servidor'}.</span>
    <p class="small muted" id="mercinfo" role="status" aria-live="polite"></p></div>`;
  return h.replace(/(<section class="card cpcard"><h2><span class="n">CP<\/span>Mercancías<\/h2><p class="muted small">[\s\S]*?<\/p>)/, (m0) => m0 + barra);
};
/* Al editar el peso a mano se quita la marca de estimado */
document.addEventListener('input', e => { const m = (e.target.dataset.b || '').match(/^cp\.merc\.(\d+)\.peso$/); if (m && S.draft && S.draft.cp) { const x = S.draft.cp.merc[+m[1]]; if (x) delete x.pesoNota; } });
/* Aviso antes de emitir si hay pesos estimados */
const _validarMerc = validar;
validar = function (d, em) {
  const v = _validarMerc(d, em);
  if (d && d.cp && d.cp.merc.some(m => /^Estimado/.test(m.pesoNota || ''))) v.W.push({m: 'Hay pesos de mercancía estimados con IA: confírmalos con la remisión o la báscula antes de emitir (PesoEnKg).', ley: 'Complemento Carta Porte 3.1, Mercancia@PesoEnKg', attr: 'PesoEnKg'});
  return v;
};
