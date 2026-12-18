/* ============ ELIMINAR UN EMISOR (con verificaciones) ============
   Bloquea:   comprobantes con validez fiscal (producción). El CFF (art. 30) obliga a conservarlos 5 años y Folia es
              donde están guardados; se ofrece el respaldo.
   Exige:     respaldo descargado (si hay datos), aceptar cada consecuencia, escribir el RFC y la contraseña de la cuenta.
   Hace, en orden: retira el CSD del PAC (si nadie más lo usa), borra comprobantes de demostración/pruebas, recurrentes,
              logo y sello del PDF, series y folios, el borrador abierto y, al final, el emisor. Si algo falla, se detiene
              antes de borrar el emisor para que se pueda reintentar. */

function analizarBaja(em) {
  const cf = S.cfdis.filter(c => c.emisorId === em.id);
  const reales = cf.filter(c => c.pac && c.pac.ambiente === 'produccion');
  const cxc = cf.filter(c => c.tipo === 'I' && c.metodo === 'PPD' && c.estado !== 'Cancelado' && c.saldo > 0.009);
  const mismoRfc = S.emisores.filter(e => e.id !== em.id && String(e.rfc).toUpperCase() === String(em.rfc).toUpperCase());
  return {
    cf, reales, cxc, mismoRfc,
    externos: cf.filter(c => c.externo),
    pruebas: cf.filter(c => c.pac && c.pac.ambiente !== 'produccion'),
    demo: cf.filter(c => !c.pac && !c.externo),
    rec: S.recurrentes.filter(r => r.emisorId === em.id),
    cat: Object.keys(POR_EMPRESA).flatMap(coll => (TODO_EMP[coll] || []).filter(r => r.emisorId === em.id).map(r => ({coll, r}))),
    imgs: Object.keys((S.pdfimg || {})[em.id] || {}),
    activo: !!EM() && EM().id === em.id,
    borrador: !!EM() && EM().id === em.id && !!(S.borrador && (S.borrador.draft || S.borrador.pago || S.borrador.ret)),
    // El CSD se retira del PAC solo si hay timbrado configurado y ningún otro emisor de la cuenta usa ese RFC
    csd: !!pacCfg() && !esDemo() && !mismoRfc.length && !!(em.csdNo || csdDe(em.rfc)),
  };
}

let BAJA = null;   // estado del formulario mientras está abierto
function respaldoEmisor(em) {
  const a = analizarBaja(em), F = (S.folReg || {})[em.id] || null;
  const data = {tipo: 'respaldo-emisor', generado: nowLocal(), emisor: em, comprobantes: a.cf, recurrentes: a.rec, catalogos: Object.fromEntries(Object.entries(POR_EMPRESA).map(([coll, k]) => [k, a.cat.filter(x => x.coll === coll).map(x => x.r)])), folios: F, imagenesPdf: (S.pdfimg || {})[em.id] || {}};
  const blob = new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'});
  const u = URL.createObjectURL(blob), link = Object.assign(document.createElement('a'), {href: u, download: `respaldo_${em.rfc}_${nowLocal().slice(0, 10)}.json`});
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}

function abrirBaja(id) {
  const em = S.emisores.find(e => e.id === id); if (!em) return;
  const a = analizarBaja(em), cuenta = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  BAJA = {id, respaldo: false};
  const cab = `<header class="mh"><div><p class="eyebrow mono">${esc(em.rfc)}</p><h3>Eliminar emisor · ${esc(em.nombre)}</h3></div><button class="x" data-a="bajaCerrar" aria-label="Cerrar">${IC.x}</button></header>`;
  if (a.reales.length) {
    openModal(`${cab}<div class="alert bad"><span><b>No se puede eliminar.</b> Este emisor tiene ${cuenta(a.reales.length, 'comprobante timbrado', 'comprobantes timbrados')} con validez ante el SAT. La ley obliga a conservarlos al menos 5 años (Código Fiscal de la Federación, art. 30) y Folia es donde están guardados.</span></div>
      <p class="small">Si ya no lo atiendes, simplemente deja de usarlo: cambia a otro emisor desde el menú. Si de todos modos quieres sacar sus datos, descarga el respaldo.</p>
      <footer class="mf"><button class="btn ghost" data-a="bajaRespaldo">Descargar respaldo de este emisor</button><button class="btn" data-a="bajaCerrar">Entendido</button></footer>`);
    return;
  }
  const filas = [
    [cuenta(a.demo.length, 'comprobante de demostración', 'comprobantes de demostración'), a.demo.length],
    [cuenta(a.pruebas.length, 'comprobante de pruebas del PAC', 'comprobantes de pruebas del PAC'), a.pruebas.length],
    [cuenta(a.externos.length, 'XML importado de otro sistema', 'XML importados de otro sistema'), a.externos.length],
    [cuenta(a.rec.length, 'factura recurrente programada', 'facturas recurrentes programadas'), a.rec.length],
    [cuenta(a.cat.length, 'registro de sus clientes, productos, flota y rutas', 'registros de sus clientes, productos, flota y rutas'), a.cat.length],
    ['Logo y sello del PDF', a.imgs.length],
    ['Series y folios de este emisor', 1],
    ['El borrador que tienes abierto', a.borrador],
  ].filter(f => f[1]);
  const avisos = [];   // [id, texto] → cada uno se debe aceptar
  if (a.cxc.length) avisos.push(['cxc', `Tiene ${cuenta(a.cxc.length, 'factura por cobrar', 'facturas por cobrar')} (${money(a.cxc.reduce((s, c) => s + c.saldo, 0))}). Se pierde su control de cobranza y no podrás emitir sus complementos de pago desde Folia.`]);
  if (a.externos.length) avisos.push(['ext', 'Los XML importados se borran de Folia. Los originales siguen en el SAT y en el sistema donde se emitieron.']);
  if (a.csd) avisos.push(['csd', `Se retirará el CSD de ${em.rfc} del PAC. Para volver a timbrar con este RFC tendrás que cargarlo otra vez.`]);
  if (a.mismoRfc.length) avisos.push(['dup', `Otro emisor de tu cuenta usa el mismo RFC (${em.rfc}): su CSD en el PAC se conserva.`]);
  if (a.activo) avisos.push(['act', S.emisores.length > 1 ? 'Es el emisor que estás usando: Folia cambiará al siguiente de la lista.' : 'Es tu único emisor: no podrás facturar hasta agregar otro.']);
  const conDatos = a.cf.length || a.rec.length || a.cat.length;
  const pideClave = !esDemo();
  openModal(`${cab}
    <p>Se borrará de forma <b>permanente</b>:</p>
    <ul class="small">${filas.map(f => `<li>${esc(f[0])}</li>`).join('')}</ul>
    ${a.cf.length ? '' : '<p class="muted small">No tiene comprobantes.</p>'}
    <p class="muted small">Los demás emisores y sus clientes, productos, flota y rutas no cambian.</p>
    ${conDatos ? `<div class="row wrap" style="margin:.6rem 0"><button class="btn ghost" data-a="bajaRespaldo">1. Descargar respaldo de este emisor</button><span class="small" id="baja_resp">${chip('Pendiente', 'warn')}</span></div>` : ''}
    ${avisos.map(([k, t]) => `<label class="check"><input type="checkbox" data-baja="${k}"> ${esc(t)}</label>`).join('')}
    <div class="grid2">
      <div class="fld"><label for="baja_rfc">Escribe el RFC <b class="mono">${esc(em.rfc)}</b> para confirmar</label><input id="baja_rfc" class="mono up" maxlength="13" autocomplete="off" spellcheck="false"></div>
      ${pideClave ? '<div class="fld"><label for="baja_pass">Contraseña de tu cuenta</label><input type="password" id="baja_pass" autocomplete="current-password"></div>' : ''}
    </div>
    <p class="ferr" id="baja_err" hidden></p>
    <footer class="mf"><button class="btn ghost" data-a="bajaCerrar">Cancelar</button><button class="btn danger" data-a="bajaOk">Eliminar definitivamente</button></footer>`);
}

async function verificarClave(pass) {
  if (esDemo()) return true;
  if (!pass) throw new Error('Escribe la contraseña de tu cuenta.');
  if (AuthHooks) { try { await AuthHooks.signIn({email: S.user.email, password: pass}); return true; } catch (e) { throw new Error(e && e.limite ? 'Demasiados intentos. Espera unos minutos.' : 'La contraseña no es correcta.'); } }
  if (S.user.hash && S.user.hash === await sha256(S.user.salt + ':' + pass)) return true;
  throw new Error('La contraseña no es correcta.');
}

async function ejecutarBaja(em, a) {
  // 1. CSD en el PAC: primero, para no dejarlo huérfano si después algo falla
  if (a.csd) await pacLlamar('csd_borrar', {rfc: em.rfc.toUpperCase()});
  // 2. Datos del emisor (el emisor se borra al final)
  for (const c of a.cf) await delRec('cfdi', c.id);
  for (const r of a.rec) await delRec('recurrente', r.id);
  for (const {coll, r} of a.cat) await delRec(coll, r.id);
  for (const slot of a.imgs) await Store.del(docId('pdfimg', em.id + '_' + slot)).catch(() => {});
  if (S.pdfimg) delete S.pdfimg[em.id];
  if (S.bovPor) delete S.bovPor[em.id];
  await Store.del(docId('folios', em.id)).catch(() => {}); if (S.folReg) delete S.folReg[em.id];
  if (a.activo) { S.draft = null; S.pago = null; S.ret = null; if (typeof borrarBorrador === 'function') await borrarBorrador(); }
  // 3. El emisor
  await delRec('emisor', em.id);
  if (a.activo || !S.emisores.some(e => e.id === S.user.activeEmisor)) { S.user.activeEmisor = (S.emisores[0] || {}).id || ''; await saveUser(); }
  if (typeof bitaLog === 'function') bitaLog({fuente: 'perfil', sev: 'warn', origen: 'Perfil fiscal', ref: em.rfc, code: 'EMISOR_ELIMINADO', diag: `Se eliminó el emisor ${em.rfc} (${em.nombre}) con ${a.cf.length} comprobantes sin validez fiscal${a.csd ? ' y se retiró su CSD del PAC' : ''}.`});
  if (a.csd) await pacEstado(true).catch(() => {});
}

Object.assign(A, {
  emBaja: el => abrirBaja(el.dataset.id),
  bajaCerrar: () => { BAJA = null; closeModal(); },
  bajaRespaldo: () => {
    const em = BAJA && S.emisores.find(e => e.id === BAJA.id); if (!em) return;
    respaldoEmisor(em); BAJA.respaldo = true;
    const s = $('#baja_resp'); if (s) s.innerHTML = chip('Descargado', 'ok');
  },
  bajaOk: async el => {
    const em = BAJA && S.emisores.find(e => e.id === BAJA.id); if (!em) return;
    const err = m => { const e = $('#baja_err'); e.hidden = !m; e.textContent = m || ''; };
    const a = analizarBaja(em);   // se vuelve a revisar al confirmar, por si algo cambió con la ventana abierta
    if (a.reales.length) return err('Este emisor ya tiene comprobantes con validez fiscal: no se puede eliminar.');
    if ((a.cf.length || a.rec.length) && !BAJA.respaldo) return err('Primero descarga el respaldo de este emisor.');
    const falta = [...document.querySelectorAll('[data-baja]')].filter(x => !x.checked);
    if (falta.length) return err('Marca cada aviso para confirmar que lo entiendes.');
    if (String(($('#baja_rfc') || {}).value || '').trim().toUpperCase() !== String(em.rfc).toUpperCase()) return err('El RFC no coincide.');
    el.disabled = true; el.textContent = 'Verificando…'; err('');
    try {
      await verificarClave(($('#baja_pass') || {}).value || '');
      el.textContent = 'Eliminando…';
      await ejecutarBaja(em, a);
    } catch (e) {
      el.disabled = false; el.textContent = 'Eliminar definitivamente'; const p = $('#baja_pass'); if (p) p.value = '';
      return err(e.message || 'No se pudo eliminar. Intenta de nuevo.');
    }
    BAJA = null; closeModal(); render();
    toast(`Emisor ${em.rfc} eliminado.`, 'ok');
  },
});
