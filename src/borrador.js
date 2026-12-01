/* ============ AUTOGUARDADO DEL BORRADOR ============
   Si la página se cierra por error (pestaña, navegador, se va la luz), no se pierde lo capturado:
     · Cada cambio en la factura o Carta Porte en edición (y en el pago y la constancia de retenciones) se guarda:
       al instante en este navegador (localStorage) y, unos segundos después, en la base de datos de la cuenta
       (Store: IndexedDB, Supabase o tu API), para recuperarlo también desde otro equipo.
     · Al volver, Inicio avisa que hay un borrador y "Nueva factura" lo recupera; se puede descartar.
     · Al emitir el comprobante, el borrador guardado se borra. */

const BORR_ID = () => docId('borrador', 'actual');
const BORR_LS = () => 'folia:borrador:' + S.acct;
S.borrador = null;
let borrT = null, borrUltimo = '';

const tieneContenido = d => !!d && (String(d.receptor && d.receptor.rfc || '').trim() !== '' && d.tipo !== 'T' || (d.conceptos || []).some(c => String(c.descripcion || '').trim() || num(c.vu) > 0) || (d.cp && ((d.cp.merc || []).length || (d.cp.ubic || []).some((u, i) => i > 0 && u.cp))));
const pagoConContenido = P => !!P && (P.rfc || num(P.monto) > 0);
function fotoBorrador() {
  const d = ['factura', 'cartaporte'].includes(S.view) || S.draft ? S.draft : null;
  return {acct: S.acct, coll: 'borrador', t: Date.now(), view: d && d.cp ? 'cartaporte' : 'factura',
    draft: tieneContenido(d) ? d : null, pago: pagoConContenido(S.pago) ? S.pago : null, ret: S.ret && (S.ret.rfc || num(S.ret.montoOp) > 0) ? S.ret : null};
}
function guardarBorrador(inmediato) {
  if (!S.acct || S._descartando) return;
  const f = fotoBorrador(); if (!f.draft && !f.pago && !f.ret) return;      // nada que guardar: no se sobrescribe un borrador anterior
  const sig = JSON.stringify([f.draft, f.pago, f.ret]); if (sig === borrUltimo) return; borrUltimo = sig;
  try { localStorage.setItem(BORR_LS(), JSON.stringify(f)); } catch (e) { /* sin espacio o sin localStorage: queda la base */ }
  S.borrador = f; marcarGuardado();
  clearTimeout(borrT); borrT = setTimeout(() => { Store.put(BORR_ID(), f).catch(() => {}); }, inmediato ? 0 : 2500);
}
async function borrarBorrador(parte) {
  if (!S.acct) return;
  const f = S.borrador ? Object.assign({}, S.borrador) : null;
  if (parte && f) { f[parte] = null; if (f.draft || f.pago || f.ret) { S.borrador = f; try { localStorage.setItem(BORR_LS(), JSON.stringify(f)); } catch (e) {} await Store.put(BORR_ID(), f).catch(() => {}); return; } }
  S.borrador = null; borrUltimo = ''; clearTimeout(borrT);
  try { localStorage.removeItem(BORR_LS()); } catch (e) {}
  await Store.del(BORR_ID()).catch(() => {});
}
async function cargarBorrador() {
  let a = null, b = null;
  try { a = JSON.parse(localStorage.getItem(BORR_LS()) || 'null'); } catch (e) {}
  try { b = await Store.get(BORR_ID()); } catch (e) {}
  const f = [a, b].filter(x => x && (x.draft || x.pago || x.ret)).sort((x, y) => y.t - x.t)[0] || null;
  S.borrador = f; borrUltimo = f ? JSON.stringify([f.draft, f.pago, f.ret]) : '';
  if (f && f.pago && !S.pago) S.pago = clone(f.pago);
  if (f && f.ret && !S.ret) S.ret = clone(f.ret);
}
const haceCuanto = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'hace un momento' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `el ${fmtDate(nowLocal(new Date(t)).slice(0, 10))}`; };
function resumenBorrador(d) {
  const k = calcDoc(d), cli = d.receptor && d.receptor.nombre ? d.receptor.nombre : 'sin cliente';
  return `${lbl(CAT.tipo, d.tipo)}${d.cp ? ' + Carta Porte' : ''} · ${cli} · ${money(k.total, d.moneda)}`;
}
function marcarGuardado() { const el = $('#borrest'); if (el && S.borrador) el.textContent = 'Borrador guardado ' + haceCuanto(S.borrador.t); }

/* Guardar al escribir o elegir, y al cerrar o esconder la pestaña */
['input', 'change'].forEach(ev => document.addEventListener(ev, () => { if (S.acct && (S.draft || S.pago || S.ret)) setTimeout(() => guardarBorrador(false), 0); }));
const _renderBorr = render;
render = function () { _renderBorr(); if (S.acct && ['factura', 'cartaporte', 'pagos', 'retenciones'].includes(S.view)) guardarBorrador(false); };
window.addEventListener('pagehide', () => guardarBorrador(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') guardarBorrador(true); });

/* Al entrar a la cuenta se carga el borrador guardado */
const _loginBorr = login;
login = async function (id, u, keep) { const r = await _loginBorr(id, u, keep); await cargarBorrador(); if (S.borrador && S.view === 'inicio') render(); return r; };
const _logoutBorr = logout;
logout = function () { guardarBorrador(true); S.borrador = null; borrUltimo = ''; return _logoutBorr.apply(this, arguments); };

/* "Nueva factura" o "Carta Porte" recupera el borrador del mismo tipo */
const _goBorr = go;
go = function (v, keep) {
  const f = S.borrador;
  if ((v === 'factura' || v === 'cartaporte') && !keep && f && f.draft && (v === 'cartaporte') === !!f.draft.cp && EM()) {
    S.draft = clone(f.draft); S._recuperado = f.t; _goBorr(v, true);
    toast('Recuperamos la ' + (v === 'cartaporte' ? 'Carta Porte' : 'factura') + ' que no terminaste.', 'ok'); return;
  }
  S._recuperado = null; _goBorr(v, keep);
};

/* Al emitir, se borra el borrador guardado (solo si lo emitido es el borrador en edición) */
const _emitirBorr = emitirDraft;
emitirDraft = async function (d, o = {}) { const rec = await _emitirBorr(d, o); if (rec && d === S.draft) await borrarBorrador('draft'); return rec; };
const _emitirPagoBorr = emitirPago;
emitirPago = async function (P, o) { const r = await _emitirPagoBorr(P, o); if (r !== false) await borrarBorrador('pago'); return r; };

Object.assign(A, {
  borrContinuar: () => { const f = S.borrador; if (f && f.draft) go(f.draft.cp ? 'cartaporte' : 'factura'); },
  borrDescartar: async () => {
    S._descartando = true;
    try {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      if (!confirm('¿Descartar el borrador guardado? Se perderán los datos capturados.')) return;
      await borrarBorrador('draft'); await new Promise(r => setTimeout(r, 0));
      if (['factura', 'cartaporte'].includes(S.view)) { const cp = S.view === 'cartaporte'; S.draft = null; _goBorr(cp ? 'cartaporte' : 'factura'); } else render();
      toast('Borrador descartado.');
    } finally { S._descartando = false; }
  }
});
const _resetBorr = A.resetDraft;
A.resetDraft = async el => { S._descartando = true; try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); await borrarBorrador('draft'); await new Promise(r => setTimeout(r, 0)); if (_resetBorr) _resetBorr(el); } finally { S._descartando = false; } };

/* Aviso en Inicio y en el editor */
const _inicioBorr = VIEWS.inicio;
VIEWS.inicio = () => {
  const h = _inicioBorr(), f = S.borrador; if (!f || !f.draft) return h;
  const aviso = `<section class="alerts"><div class="alert info"><span><b>Tienes una ${f.draft.cp ? 'Carta Porte' : 'factura'} sin terminar</b> (${esc(resumenBorrador(f.draft))}), guardada ${haceCuanto(f.t)}.</span><button class="btn sm" data-a="borrContinuar">Continuar</button><button class="link small" data-a="borrDescartar">Descartar</button></div></section>`;
  return h.replace('</header>', () => '</header>' + aviso);
};
['factura', 'cartaporte'].forEach(v => {
  const f0 = VIEWS[v];
  VIEWS[v] = () => {
    const h = f0(); const rec = S._recuperado;
    const barra = `<p class="borrbar"><span id="borrest" class="muted small">${S.borrador && S.borrador.draft ? 'Borrador guardado ' + haceCuanto(S.borrador.t) : 'Se guarda automáticamente mientras escribes'}</span>${rec ? ` · <span class="small">Recuperado de tu sesión anterior.</span> <button class="link small" data-a="borrDescartar">Descartar y empezar una nueva</button>` : ''}</p>`;
    return h.replace('</header>', () => '</header>' + barra);
  };
});
