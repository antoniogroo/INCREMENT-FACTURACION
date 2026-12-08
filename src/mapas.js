/* ============ CARTA PORTE: KILÓMETROS ESTIMADOS CON UN SERVICIO DE MAPAS ============
   Calcula la DistanciaRecorrida de cada destino (desde el punto anterior) y, con ella, TotalDistRec.
   Motores, en este orden:
     1. Tu servidor (FOLIA_CONFIG.mapas.endpoint, o la API FastAPI configurada: POST /mapas/ruta).
        Con GOOGLE_MAPS_API_KEY usa Google Routes API; sin ella, OpenStreetMap (Nominatim + OSRM).
     2. Sin servidor: el navegador consulta directo a OpenStreetMap (Nominatim para ubicar y OSRM para la ruta).
        Son servicios públicos de demostración con uso limitado: solo se llaman al pulsar el botón,
        una ubicación por segundo, y las coordenadas se guardan en este navegador para no repetir consultas.
   Siempre es una estimación por carretera para auto: revísala contra la ruta real del vehículo. */

const MAPAS_CFG = () => Object.assign({}, (window.FOLIA_CONFIG && window.FOLIA_CONFIG.mapas) || {});
const mapasEndpoint = () => { const m = MAPAS_CFG(), api = window.FOLIA_CONFIG && window.FOLIA_CONFIG.api; return m.endpoint || (api && api.baseUrl ? api.baseUrl + '/mapas/ruta' : ''); };
const pausa = ms => new Promise(r => setTimeout(r, ms));

/* El catálogo c_CodigoPostal del SAT no trae el municipio de unas dos terceras partes de los CP, y OpenStreetMap
   no reconoce los códigos postales de México: sin municipio no había cómo ubicar el punto. Para el mapa (no para el
   CFDI) se deduce el municipio más frecuente entre los CP vecinos del mismo catálogo (mismos 4 dígitos y, si no hay,
   mismos 3). Medido contra los CP que sí lo traen, acierta en el 96 % de los casos. */
function munAprox(cp) {
  cp = String(cp || ''); const sh = GEO_SH[cp.slice(0, 2)]; if (!sh || !/^\d{5}$/.test(cp)) return null;
  for (const n of [4, 3]) {
    const cuenta = {};
    for (const [k, v] of Object.entries(sh.cp)) if (v[1] && k.startsWith(cp.slice(0, n))) { const id = v[0] + '|' + v[1]; cuenta[id] = (cuenta[id] || 0) + 1; }
    const mejor = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0];
    if (mejor) { const [e, m] = mejor[0].split('|'); const nom = munNombre(e, m); if (nom) return {estado: e, municipio: m, nombre: nom}; }
  }
  return null;
}
/* Texto de dirección a partir de los catálogos del SAT */
function direccionUbic(u) {
  const g = u.cp && /^\d{5}$/.test(u.cp) ? geoInfo(u.cp) : null;
  const col = g && u.colonia ? (g.colonias.find(c => c[0] === u.colonia) || [])[1] : '';
  const est = lbl(CAT.estados, u.estado) || (g && g.estNombre) || '';
  let mun = munNombre(u.estado || (g && g.estado), u.municipio || (g && g.municipio)) || '', aprox = false;
  if (!mun && u.cp) { const a = munAprox(u.cp); if (a && (!u.estado || u.estado === a.estado)) { mun = a.nombre; aprox = true; } }
  return {calle: u.calle || '', colonia: col || '', cp: u.cp || '', municipio: mun, estado: est, aprox,
    texto: [u.calle, col, u.cp ? 'C.P. ' + u.cp : '', mun, est, 'México'].filter(Boolean).join(', ')};
}

/* ---- OpenStreetMap desde el navegador ---- */
const GEO_CACHE_KEY = 'folia:geocache';
const geoCache = () => { try { return JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}'); } catch (e) { return {}; } };
const geoGuardar = (k, v) => { try { const c = geoCache(); c[k] = v; localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(c)); } catch (e) { /* opcional */ } };
async function nominatim(params) {
  const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams(Object.assign({format: 'jsonv2', limit: '1', countrycodes: 'mx', 'accept-language': 'es'}, params)));
  if (!r.ok) throw new Error('Nominatim respondió ' + r.status);
  const j = await r.json(); return j[0] ? {lat: +j[0].lat, lon: +j[0].lon, fuente: j[0].display_name} : null;
}
async function ubicarOSM(dir) {
  const k = [dir.calle, dir.cp, dir.municipio, dir.estado].join('|'); const c = geoCache()[k]; if (c) return c;
  const intentos = [];
  if (dir.calle && dir.municipio) intentos.push({street: dir.calle, city: dir.municipio, state: dir.estado, postalcode: dir.cp});
  if (dir.cp) intentos.push({postalcode: dir.cp, state: dir.estado});
  if (dir.colonia && dir.municipio) intentos.push({q: `${dir.colonia}, ${dir.municipio}, ${dir.estado}, México`});
  if (dir.municipio) intentos.push({q: `${dir.municipio}, ${dir.estado}, México`});
  for (const p of intentos) { const x = await nominatim(p); await pausa(1100); if (x) { geoGuardar(k, x); return x; } }
  return null;
}
async function rutaOSM(puntos, avance) {
  const coords = [];
  for (let i = 0; i < puntos.length; i++) { avance(`Ubicando ${i + 1} de ${puntos.length}: ${puntos[i].texto}`); const c = await ubicarOSM(puntos[i]); if (!c) throw new Error(`No se pudo ubicar en el mapa: ${puntos[i].texto}. ${puntos[i].municipio ? 'Revisa el CP, municipio o calle.' : 'El catálogo del SAT no trae el municipio de este CP: elígelo en la ubicación y vuelve a calcular.'}`); coords.push(c); }
  avance('Calculando la ruta por carretera…');
  const r = await fetch('https://router.project-osrm.org/route/v1/driving/' + coords.map(c => `${c.lon.toFixed(6)},${c.lat.toFixed(6)}`).join(';') + '?overview=false');
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.code !== 'Ok') throw new Error('El servicio de rutas no respondió (' + (j.message || r.status) + '). Inténtalo en un momento.');
  return {tramos: j.routes[0].legs.map(l => l.distance / 1000), fuente: 'OpenStreetMap (Nominatim + OSRM)', coords};
}
async function rutaServidor(puntos) {
  const api = window.FOLIA_CONFIG && window.FOLIA_CONFIG.api;
  const headers = Object.assign({'Content-Type': 'application/json'}, api && api.headers ? await api.headers() : {});
  let r; try { r = await fetch(mapasEndpoint(), {method: 'POST', headers, body: JSON.stringify({puntos})}); } catch (e) { throw Object.assign(new Error('El servidor de mapas no respondió.'), {sinServidor: true}); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.detail || 'El servidor de mapas no respondió.'), {sinServidor: r.status === 404});
  return {tramos: j.tramos_km, fuente: j.fuente};
}

/* Enlace para revisar la ruta en Google Maps (no requiere clave) */
const gmapsLink = puntos => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + encodeURIComponent(puntos[0].texto) + '&destination=' + encodeURIComponent(puntos[puntos.length - 1].texto) + (puntos.length > 2 ? '&waypoints=' + encodeURIComponent(puntos.slice(1, -1).map(p => p.texto).join('|')) : '');

async function calcularDistancias(btn) {
  const d = S.draft; if (!d || !d.cp) return; const U = d.cp.ubic;
  const faltan = U.map((u, i) => (!u.cp && !u.municipio) ? i + 1 : 0).filter(Boolean);
  if (faltan.length) return toast(`Captura al menos el código postal de la ubicación ${faltan.join(', ')}.`, 'warn');
  const box = $('#mapaest'), avance = t => { if (box) box.textContent = t; };
  try { await geoEnsure(U.map(u => u.cp)); } catch (e) { /* se usa lo que haya */ }
  const puntos = U.map(direccionUbic);
  const srv = mapasEndpoint();
  btn.disabled = true; btn.textContent = 'Calculando…';
  try {
    if (!srv && !S._osmOk) { S._osmOk = confirm('Para estimar los kilómetros se enviarán a OpenStreetMap (Nominatim y OSRM) las direcciones de origen y destino (calle, CP, municipio y estado), sin RFC ni nombres. ¿Continuar?'); if (!S._osmOk) return; }
    const osm = () => { if (!S._osmOk) { S._osmOk = confirm('Para estimar los kilómetros se enviarán a OpenStreetMap (Nominatim y OSRM) las direcciones de origen y destino (calle, CP, municipio y estado), sin RFC ni nombres. ¿Continuar?'); if (!S._osmOk) throw new Error('Cálculo cancelado.'); } return rutaOSM(puntos, avance); };
    // Si la función de servicios aún no está desplegada, se calcula desde el navegador como antes
    const res = srv ? await rutaServidor(puntos).catch(e => { avance('El servidor de mapas no pudo (' + e.message + '). Probando desde el navegador…'); return osm(); }) : await rutaOSM(puntos, avance);
    U.forEach((u, i) => { if (i > 0 && u.tipo === 'Destino') u.dist = String(r2(res.tramos[i - 1] || 0)); });
    const aprox = puntos.filter(p => p.aprox).length;
    d.cp.mapa = {fuente: res.fuente + (aprox ? ` · municipio deducido del CP en ${aprox} ubicación(es)` : ''), fecha: nowLocal(), link: gmapsLink(puntos), total: r2(res.tramos.reduce((a, x) => a + x, 0))};
    render(); toast(`Distancia estimada: ${f2(d.cp.mapa.total)} km (${res.fuente}). Revísala antes de emitir.`, 'ok');
  } catch (e) { avance(''); toast(e.message || 'No se pudo calcular la distancia.', 'bad'); }
  finally { btn.disabled = false; btn.textContent = 'Calcular km con mapa'; }
}
A.mapaKm = el => calcularDistancias(el);

/* Botón y resultado en la sección Ruta */
const _cpHTMLMapa = cartaPorteHTML;
cartaPorteHTML = function (d) {
  const h = _cpHTMLMapa(d), m = d.cp.mapa, srv = mapasEndpoint();
  const panel = `<div class="mapabox"><div class="row wrap"><button class="btn sm" data-a="mapaKm">Calcular km con mapa</button>
    ${m ? `<span class="small">Última estimación: <b>${f2(m.total)} km</b> · ${esc(m.fuente)} · ${fmtDate(m.fecha)}</span> <a class="link small" href="${esc(m.link)}" target="_blank" rel="noopener">Ver la ruta en Google Maps</a>` : `<span class="muted small">${srv ? 'Usa el servicio de mapas de tu servidor.' : 'Usa OpenStreetMap (gratuito, uso moderado).'} Llena la distancia de cada destino; puedes corregirla a mano.</span>`}</div>
    <p class="small muted" id="mapaest" role="status" aria-live="polite"></p></div>`;
  return h.replace('<button class="btn ghost sm" data-a="addUbic">Agregar otro destino</button>', () => '<button class="btn ghost sm" data-a="addUbic">Agregar otro destino</button>' + panel);
};
