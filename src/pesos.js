/* ============ PESO ESTIMADO DE MERCANCÍAS SIN IA ============
   PesoEnKg es obligatorio en Carta Porte y casi nunca viene en la factura. Antes de recurrir a la IA se intenta,
   en este orden (cada resultado lleva su fuente para que el usuario sepa qué tan confiable es):
     1. La unidad ya es de peso: KGM, GRM, TNE, LBR, ONZ…                                   → exacto
     2. La unidad es de volumen (LTR, MLT, MTQ, GLL…) × densidad del producto por palabras clave → estimado
     3. El peso o volumen viene en la descripción: "Cemento 50 kg", "Caja 12 x 1 L", "Tambor 200 L" → estimado
     4. Tus productos: campo "Peso por unidad (kg)" del producto con la misma clave            → tu dato
     5. Lo aprendido: kg por unidad de Carta Portes que ya emitiste con la misma clave y unidad → tu historial
     6. Peso total impreso en el PDF de la factura, repartido según el valor de cada concepto  → estimado
   Densidades de referencia a 15 °C; para un dato exacto usa la remisión, la lista de empaque o la báscula. */

const UNID_PESO = {KGM: 1, GRM: 0.001, TNE: 1000, MGM: 0.000001, LBR: 0.45359237, ONZ: 0.0283495, KTN: 1000, STN: 907.185, DTN: 100, HGM: 0.1, CGM: 0.00001};
const UNID_VOL = {LTR: 1, MLT: 0.001, MTQ: 1000, DMQ: 1, CMQ: 0.001, HLT: 100, GLL: 3.78541, GLI: 4.54609, BLL: 158.987, CLT: 0.01, DLT: 0.1, Q32: 0.001};
/* kg por litro (densidad) por palabras clave de la descripción */
const DENSIDADES = [
  [/gasolina|magna|premium|nafta/, 0.74, 'gasolina 0.74 kg/L'], [/di[eé]sel|gas[oó]leo/, 0.84, 'diésel 0.84 kg/L'], [/turbosina|jet|queroseno|keroseno/, 0.80, 'turbosina 0.80 kg/L'],
  [/gas lp|propano|butano/, 0.54, 'gas LP líquido 0.54 kg/L'], [/combust[oó]leo|bunker/, 0.97, 'combustóleo 0.97 kg/L'], [/asfalto|chapopote/, 1.03, 'asfalto 1.03 kg/L'],
  [/aceite|lubricante/, 0.90, 'aceite 0.90 kg/L'], [/alcohol|etanol/, 0.79, 'etanol 0.79 kg/L'], [/leche/, 1.03, 'leche 1.03 kg/L'],
  [/miel|jarabe/, 1.40, 'miel o jarabe 1.40 kg/L'], [/pintura|esmalte|barniz/, 1.30, 'pintura 1.30 kg/L'], [/[aá]cido sulf[uú]rico/, 1.84, 'ácido sulfúrico 1.84 kg/L'],
  [/cloro|hipoclorito/, 1.20, 'hipoclorito 1.20 kg/L'], [/anticongelante|glicol/, 1.11, 'glicol 1.11 kg/L'], [/cerveza|refresco|jugo|bebida|agua|vino|licor|tequila/, 1.00, 'bebida 1.0 kg/L']
];
const densidadDe = desc => { const t = normCob(desc); for (const [re, d, txt] of DENSIDADES) if (re.test(t)) return {d, txt}; return {d: 1, txt: '1 kg/L (densidad del agua; ajusta si el producto es más ligero o pesado)'}; };

/* Peso o volumen por unidad escrito en la descripción, con multiplicadores tipo "12 x 1 kg" o "caja con 24 piezas de 600 ml" */
const MASA_TXT = {kg: 1, kgs: 1, kilo: 1, kilos: 1, kilogramo: 1, kilogramos: 1, g: 0.001, gr: 0.001, grs: 0.001, gramos: 0.001, ton: 1000, tons: 1000, tonelada: 1000, toneladas: 1000, t: 1000, lb: 0.45359237, lbs: 0.45359237, libras: 0.45359237, oz: 0.0283495};
const VOL_TXT = {l: 1, lt: 1, lts: 1, litro: 1, litros: 1, ml: 0.001, mililitros: 0.001, galon: 3.78541, galones: 3.78541, gal: 3.78541, m3: 1000};
function pesoEnDescripcion(desc) {
  const t = normCob(desc).replace(/,(?=\d{3}\b)/g, '').replace(/(\d),(\d)/g, '$1.$2');
  const unidadRe = '(kgs?|kilos?|kilogramos?|grs?|gramos|g|tons?|toneladas?|t|lbs?|libras|oz|lts?|litros?|l|ml|mililitros|galon(?:es)?|gal|m3)';
  const pack = t.match(new RegExp(`(\\d+)\\s*(?:x|piezas? de|pzas? de|unidades de|bolsas? de|botellas? de|latas? de)\\s*(\\d+(?:\\.\\d+)?)\\s*${unidadRe}\\b`));
  const simple = t.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unidadRe}\\b`));
  const m = pack ? {n: num(pack[1]), v: num(pack[2]), u: pack[3]} : simple ? {n: 1, v: num(simple[1]), u: simple[2]} : null;
  if (!m || !(m.v > 0)) return null;
  if (MASA_TXT[m.u] != null) return {kgUnidad: m.n * m.v * MASA_TXT[m.u], txt: `${pack ? m.n + ' × ' : ''}${m.v} ${m.u} por unidad (según la descripción)`};
  if (VOL_TXT[m.u] != null) { const den = densidadDe(desc); return {kgUnidad: m.n * m.v * VOL_TXT[m.u] * den.d, txt: `${pack ? m.n + ' × ' : ''}${m.v} ${m.u} por unidad × ${den.txt}`}; }
  return null;
}

/* Memoria de kg por unidad aprendida de Carta Portes emitidas (se guarda en el usuario: viaja entre equipos con backend) */
const pesoMemKey = (clave, unidad) => `${clave}|${String(unidad || '').toUpperCase()}`;
const pesoMem = () => (S.user && S.user.pesos) || {};
async function aprenderPesos(merc) {
  if (!S.user) return; const mem = Object.assign({}, pesoMem()); let n = 0;
  merc.forEach(m => { if (/^\d{8}$/.test(m.bien || '') && num(m.peso) > 0 && num(m.cant) > 0 && !/^Estimado/.test(m.pesoNota || '')) { mem[pesoMemKey(m.bien, m.unidad)] = {kg: num(m.peso) / num(m.cant), desc: String(m.desc || '').slice(0, 80), t: Date.now()}; n++; } });
  if (!n) return; const ks = Object.keys(mem); if (ks.length > 500) ks.sort((a, b) => mem[a].t - mem[b].t).slice(0, ks.length - 500).forEach(k => delete mem[k]);
  S.user.pesos = mem; try { await saveUser(); } catch (e) { /* se reintenta en la siguiente emisión */ }
}

/* Estimación de un concepto. Devuelve {kg, fuente, exacto} o null */
function estimarPesoLocal(it) {
  const cant = num(it.cantidad), u = String(it.claveUnidad || '').toUpperCase(), desc = it.descripcion || '';
  if (!(cant > 0)) return null;
  if (UNID_PESO[u]) return {kg: cant * UNID_PESO[u], fuente: 'Calculado desde la unidad de la factura', exacto: true};
  if (UNID_VOL[u]) { const den = densidadDe(desc); return {kg: cant * UNID_VOL[u] * den.d, fuente: `Estimado: ${cant} × ${UNID_VOL[u]} L × ${den.txt}`}; }
  const enDesc = pesoEnDescripcion(desc); if (enDesc) return {kg: cant * enDesc.kgUnidad, fuente: `Estimado: ${enDesc.txt}`};
  const prod = (S.productos || []).find(p => p.clave === it.clave && num(p.pesoKg) > 0 && (!p.unidad || p.unidad === u)) || (S.productos || []).find(p => p.clave === it.clave && num(p.pesoKg) > 0);
  if (prod) return {kg: cant * num(prod.pesoKg), fuente: `Según tu producto “${prod.descripcion}” (${num(prod.pesoKg)} kg por unidad)`};
  const mem = pesoMem()[pesoMemKey(it.clave, u)];
  if (mem) return {kg: cant * mem.kg, fuente: `Según tus Carta Portes anteriores (${r2(mem.kg * 1000) / 1000} kg por ${u})`};
  return null;
}
/* Reparte un peso total (p. ej. el impreso en el PDF) entre los conceptos sin peso, en proporción a su valor (o cantidad) */
function repartirPeso(items, totalKg, fuente) {
  const pend = items.filter(i => !(num(i.pesoKg) > 0)); if (!pend.length || !(totalKg > 0)) return 0;
  const yaKg = items.reduce((a, i) => a + (num(i.pesoKg) || 0), 0), resto = totalKg - yaKg; if (!(resto > 0)) return 0;
  const base = pend.every(i => num(i.valorMXN) > 0) ? 'valorMXN' : 'cantidad', suma = pend.reduce((a, i) => a + num(i[base]), 0); if (!(suma > 0)) return 0;
  pend.forEach(i => { i.pesoKg = r2(resto * num(i[base]) / suma); i.pesoFuente = `Estimado: ${fuente} repartido por ${base === 'valorMXN' ? 'valor' : 'cantidad'}`; });
  return pend.length;
}

/* El producto propio guarda su peso por unidad (para Carta Porte) */
const _fieldsProdPeso = FIELDS.producto;
FIELDS.producto = () => _fieldsProdPeso().concat([{k: 'pesoKg', l: 'Peso por unidad en kg (para Carta Porte, opcional)', t: 'number', step: 'any', hint: 'Se usa para llenar el peso de la mercancía.'}]);
/* Al emitir, aprende los pesos confirmados */
const _emitirPesos = emitirDraft;
emitirDraft = async function (d, o = {}) { const rec = await _emitirPesos(d, o); if (rec && d.cp && d.cp.merc && !o.silent) aprenderPesos(d.cp.merc); return rec; };
