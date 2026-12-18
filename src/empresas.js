/* ============ CATÁLOGOS POR EMPRESA ============
   Cada empresa (emisor) tiene sus propios clientes, productos, vehículos, operadores, ubicaciones y mapeos de Excel
   (el filtro vive en app1.js: POR_EMPRESA, TODO_EMP). Aquí:
     · empresaMigrar(): a los registros guardados antes de este cambio (sin emisorId) les asigna empresa.
         - Con una sola empresa, todos son de ella.
         - Con varias, se deduce de los comprobantes: el cliente es de la empresa que le facturó; el producto, de la que
           lo usó en un concepto; vehículos, operadores y ubicaciones, de la que los usó en una Carta Porte. Si lo usaron
           varias, cada una recibe su propia copia. Lo que no aparece en ningún comprobante queda pendiente.
     · Aviso y ventana para asignar los pendientes (no se muestran en ninguna empresa hasta asignarlos).
     · «Copiar a otra empresa» en cada registro, para cuando dos empresas comparten un cliente o un vehículo. */

const EMP_NOM = {cliente: 'Clientes', producto: 'Productos', vehiculo: 'Vehículos', operador: 'Operadores', ubicacion: 'Ubicaciones', mapeo: 'Mapeos de Excel'};
const normEmp = v => String(v == null ? '' : v).toUpperCase().replace(/\s+/g, ' ').trim();
/* Llave para reconocer el mismo registro en dos empresas (evita duplicar al copiar o migrar) */
const EMP_LLAVE = {
  cliente: r => normEmp(r.rfc),
  producto: r => normEmp(r.clave) + '|' + normEmp(r.descripcion),
  vehiculo: r => normEmp(r.placa).replace(/[-\s]/g, ''),
  operador: r => normEmp(r.rfc) || normEmp(r.nombre),
  ubicacion: r => normEmp(r.rfc) + '|' + normEmp(r.cp) + '|' + normEmp(r.calle),
  mapeo: r => normEmp(r.nombre) + '|' + (r.layout || '')
};
const EMP_ETQ = {
  cliente: r => `${r.rfc || ''} · ${r.nombre || ''}`,
  producto: r => `${r.clave || ''} · ${r.descripcion || ''}`,
  vehiculo: r => `${r.alias || ''} · ${r.placa || ''}`,
  operador: r => `${r.nombre || ''} · ${r.rfc || ''}`,
  ubicacion: r => `${r.alias || ''} · CP ${r.cp || ''}`,
  mapeo: r => r.nombre || 'Mapeo'
};

const empExiste = id => !!id && S.emisores.some(e => e.id === id);
function empPendientes() {
  const out = []; if (!S.acct) return out;
  Object.keys(POR_EMPRESA).forEach(coll => (TODO_EMP[coll] || []).forEach(r => { if (!empExiste(r.emisorId)) out.push({coll, r}); }));
  return out;
}
const empTiene = (coll, emId, r) => { const k = EMP_LLAVE[coll](r); return (TODO_EMP[coll] || []).some(x => x !== r && x.emisorId === emId && EMP_LLAVE[coll](x) === k); };

/* Asigna r a las empresas indicadas: la primera se queda con el registro y las demás reciben una copia */
async function empAsignar(coll, r, emIds) {
  const ids = emIds.filter((id, i) => empExiste(id) && emIds.indexOf(id) === i && !empTiene(coll, id, r));
  if (!ids.length) { await delRec(coll, r.id); return; }   // ya existía igual en esas empresas: se quita el duplicado
  r.emisorId = ids[0]; await saveRec(coll, r);
  for (const id of ids.slice(1)) { const c = clone(r); delete c.id; c.emisorId = id; await saveRec(coll, c); }
}

/* Qué empresas usaron cada registro, según sus comprobantes */
function empUsos() {
  const U = {}; Object.keys(POR_EMPRESA).forEach(c => { U[c] = new Map(); });
  const add = (coll, k, em) => { if (!k || /^\|*$/.test(k)) return; const m = U[coll]; if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(em)) m.get(k).push(em); };
  for (const c of S.cfdis || []) {
    if (!empExiste(c.emisorId)) continue; const em = c.emisorId, d = c.draft || {};
    if (c.receptor && c.receptor.rfc) add('cliente', normEmp(c.receptor.rfc), em);
    (d.conceptos || []).forEach(k => { add('producto', normEmp(k.clave) + '|' + normEmp(k.descripcion), em); add('producto', 'CLAVE:' + normEmp(k.clave), em); });
    const cp = d.cp; if (!cp) continue;
    if (cp.veh && cp.veh.placa) add('vehiculo', normEmp(cp.veh.placa).replace(/[-\s]/g, ''), em);
    (cp.ops || []).forEach(o => { add('operador', normEmp(o.rfc), em); add('operador', normEmp(o.nombre), em); });
    (cp.ubic || []).forEach(u => { add('ubicacion', normEmp(u.rfc) + '|' + normEmp(u.cp), em); });
  }
  return U;
}
function empDeducir(U, coll, r) {
  const m = U[coll], g = k => m.get(k) || [];
  if (coll === 'producto') { const a = g(EMP_LLAVE.producto(r)); return a.length ? a : g('CLAVE:' + normEmp(r.clave)).length === 1 ? g('CLAVE:' + normEmp(r.clave)) : []; }
  if (coll === 'operador') { const a = g(normEmp(r.rfc)); return a.length ? a : g(normEmp(r.nombre)); }
  if (coll === 'ubicacion') return g(normEmp(r.rfc) + '|' + normEmp(r.cp));
  if (coll === 'mapeo') return r.rfc ? (U.cliente.get(normEmp(r.rfc)) || []) : [];
  return g(EMP_LLAVE[coll](r));
}

async function empresaMigrar() {
  if (!S.emisores.length) return;
  const pend = empPendientes(); if (!pend.length) return;
  if (S.emisores.length === 1) { const id = S.emisores[0].id; for (const {coll, r} of pend) await empAsignar(coll, r, [id]); return; }
  if (S.user.empMigrado) return;   // la deducción automática corre una sola vez; lo demás lo decide la persona
  const U = empUsos(); let n = 0;
  for (const {coll, r} of pend) { const ems = empDeducir(U, coll, r); if (ems.length) { await empAsignar(coll, r, ems); n++; } }
  S.user.empMigrado = nowLocal(); await saveUser();
  if (n && typeof bitaLog === 'function') bitaLog({fuente: 'perfil', origen: 'Datos por empresa', code: 'CATALOGOS_SEPARADOS', diag: `Se asignaron ${n} registros a su empresa según los comprobantes emitidos.`});
}

/* Al guardar la primera empresa, lo que se capturó antes se queda con ella */
const _saveRecEmp = saveRec;
saveRec = async function (coll, obj) { const r = await _saveRecEmp(coll, obj); if (coll === 'emisor' && S.emisores.length === 1 && empPendientes().length) await empresaMigrar(); return r; };

/* ---------- Aviso y nombre de la empresa en las pantallas de catálogos ---------- */
function avisoPendientesEmp() {
  const p = empPendientes(); if (!p.length || !EM()) return '';
  return `<div class="alert warn"><span><b>${p.length} ${p.length === 1 ? 'registro anterior no tiene' : 'registros anteriores no tienen'} empresa.</b> Ahora cada empresa tiene sus propios clientes, productos, flota y rutas. Indica a cuál pertenecen; mientras tanto no aparecen en ninguna.</span><button class="link" data-a="empPend">Asignar</button></div>`;
}
const enHeader = (h, extra) => { const i = h.indexOf('</header>'); return i < 0 ? extra + h : h.slice(0, i + 9) + extra + h.slice(i + 9); };
['inicio', 'clientes', 'productos', 'flota'].forEach(v => {
  const f = VIEWS[v]; if (!f) return;
  VIEWS[v] = function () {
    let h = f.apply(this, arguments); const em = EM();
    if (v !== 'inicio' && em && S.emisores.length > 1) h = h.replace(/<p class="hsub">([\s\S]*?)<\/p>/, (m, t) => `<p class="hsub">${t} · solo de <b>${esc(em.nombre)}</b></p>`);
    return enHeader(h, avisoPendientesEmp());
  };
});

/* ---------- Asignar pendientes ---------- */
function empOpts(sel, conTodas) { return (conTodas ? [['*', 'Todas las empresas (una copia en cada una)']] : []).concat(S.emisores.map(e => [e.id, `${e.rfc} · ${e.nombre}`])).concat([['-', 'Borrar este registro']]).map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join(''); }
function abrirPendientesEmp() {
  const p = empPendientes(); if (!p.length) { closeModal(); render(); return; }
  const em = EM(), grupos = Object.keys(POR_EMPRESA).map(coll => [coll, p.filter(x => x.coll === coll)]).filter(g => g[1].length);
  openModal(`<header class="mh"><h3>¿A qué empresa pertenece cada registro?</h3><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
    <p class="small">Son datos guardados antes de separar la información por empresa y que no aparecen en ningún comprobante, así que Folia no pudo deducir de quién son. Si dos empresas lo usan, elige «Todas».</p>
    <div class="row wrap" style="margin:.4rem 0"><label for="emp_todos" class="small">Poner todos en</label><select id="emp_todos" class="sm" data-a2="empTodos">${empOpts(em ? em.id : '', true)}</select></div>
    ${grupos.map(([coll, rows]) => `<h4>${EMP_NOM[coll]}</h4><div class="tw"><table><tbody>${rows.map(({r}) => `<tr><td>${esc(EMP_ETQ[coll](r))}</td><td><select class="sm" data-emp="${coll}|${esc(r.id)}" aria-label="Empresa de ${esc(EMP_ETQ[coll](r))}">${empOpts(em ? em.id : '', true)}</select></td></tr>`).join('')}</tbody></table></div>`).join('')}
    <footer class="mf"><button class="btn ghost" data-a="close">Después</button><button class="btn" data-a="empPendOk">Guardar</button></footer>`, true);
}

/* ---------- Copiar un registro a otra empresa ---------- */
function abrirCopiarEmp(coll, id) {
  const r = (TODO_EMP[coll] || []).find(x => x.id === id); if (!r) return;
  const otras = S.emisores.filter(e => e.id !== r.emisorId);
  openModal(`<header class="mh"><h3>Copiar a otra empresa</h3><button class="x" data-a="close" aria-label="Cerrar">${IC.x}</button></header>
    <p><b>${esc(EMP_ETQ[coll](r))}</b></p><p class="small muted">La copia es independiente: si después la editas en una empresa, la otra no cambia.</p>
    <div class="fld"><label for="emp_dest">Empresa</label><select id="emp_dest">${otras.map(e => `<option value="${esc(e.id)}"${empTiene(coll, e.id, r) ? ' disabled' : ''}>${esc(e.rfc)} · ${esc(e.nombre)}${empTiene(coll, e.id, r) ? ' (ya lo tiene)' : ''}</option>`).join('')}</select></div>
    <label class="check"><input type="checkbox" id="emp_mover"> Quitarlo de la empresa actual (mover en lugar de copiar)</label>
    <footer class="mf"><button class="btn ghost" data-a="close">Cancelar</button><button class="btn" data-a="empCopiarOk" data-c="${coll}" data-id="${esc(id)}">Copiar</button></footer>`);
}

Object.assign(A, {
  empPend: () => abrirPendientesEmp(),
  empPendOk: async el => {
    el.disabled = true; let n = 0;
    try {
      for (const s of document.querySelectorAll('#modal select[data-emp]')) {
        const [coll, id] = s.dataset.emp.split('|'), r = (TODO_EMP[coll] || []).find(x => x.id === id); if (!r) continue;
        if (s.value === '-') await delRec(coll, id);
        else await empAsignar(coll, r, s.value === '*' ? S.emisores.map(e => e.id) : [s.value]);
        n++;
      }
    } finally { el.disabled = false; }
    closeModal(); render(); toast(`Listo: ${n} ${n === 1 ? 'registro asignado' : 'registros asignados'}.`, 'ok');
  },
  empCopiar: el => abrirCopiarEmp(el.dataset.c, el.dataset.id),
  empCopiarOk: async el => {
    const coll = el.dataset.c, r = (TODO_EMP[coll] || []).find(x => x.id === el.dataset.id), dest = $('#emp_dest') && $('#emp_dest').value;
    if (!r || !empExiste(dest)) return toast('Elige la empresa.', 'warn');
    const e = S.emisores.find(x => x.id === dest);
    if ($('#emp_mover').checked) { r.emisorId = dest; await saveRec(coll, r); toast(`Se movió a ${e.nombre}.`, 'ok'); }
    else { const c = clone(r); delete c.id; c.emisorId = dest; await saveRec(coll, c); toast(`Se copió a ${e.nombre}.`, 'ok'); }
    closeModal(); render();
  }
});
Object.assign(A2, {empTodos: el => document.querySelectorAll('#modal select[data-emp]').forEach(s => { s.value = el.value; })});
