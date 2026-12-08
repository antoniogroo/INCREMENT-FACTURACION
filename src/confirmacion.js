/* ============ CONFIRMACIÓN DEL CORREO SIN PASOS EXTRA ============
   Con un servidor de cuentas (Supabase), la cuenta nueva queda pendiente hasta que se abre el enlace del correo.
   · En el dispositivo donde te registraste: aparece una pantalla de espera que revisa sola si ya se confirmó
     (cada 5 s el primer minuto, luego cada 15 s, y al volver a la pestaña) y entra en cuanto se confirma.
     La contraseña solo vive en la memoria de esta pestaña mientras espera; no se guarda.
   · En el dispositivo donde abres el enlace (otro celular o navegador): la cuenta se confirma y entra directo. */

let ESPERA = null;

async function entrarConServidor(email, nombre, keep) {
  const id = await acctDe(email);
  let u = await Store.get(id);
  if (!u) { u = {id, acct: id, coll: 'acct', email, nombre: nombre || email.split('@')[0], creado: nowLocal(), activeEmisor: ''}; await Store.put(id, u); }
  else if (u.email !== email) { u.email = email; await Store.put(id, u); }
  await login(id, u, keep);
}

function pararEspera() { if (!ESPERA) return; clearTimeout(ESPERA.t); clearInterval(ESPERA.reloj); document.removeEventListener('visibilitychange', ESPERA.alVolver); window.removeEventListener('focus', ESPERA.alVolver); ESPERA = null; }

async function revisarConfirmacion(manual) {
  const E = ESPERA; if (!E || E.revisando) return; E.revisando = true;
  const estado = $('#espera_estado');
  try {
    await AuthHooks.signIn({email: E.email, password: E.password});
    pararEspera(); toast('Correo confirmado. ¡Bienvenido!', 'ok');
    await entrarConServidor(E.email, E.nombre, E.keep);
    toast('Ahora configura tu perfil fiscal.', 'ok');
    return;
  } catch (e) {
    if (!ESPERA) return;
    E.intentos++;
    if (e && e.limite) E.pausa = 60000;
    else if (e && !e.pendiente && !/conect|fetch|network/i.test(e.message || '')) { pararEspera(); viewAuth('login', e.message); return; }
    if (estado) estado.textContent = manual ? 'Todavía no aparece confirmado. Abre el enlace del correo y regresa aquí.' : 'Esperando la confirmación…';
  } finally { if (ESPERA) ESPERA.revisando = false; }
  programar();
}
function programar() {
  const E = ESPERA; if (!E) return; clearTimeout(E.t);
  if (Date.now() - E.inicio > 30 * 60000) { const est = $('#espera_estado'); if (est) est.textContent = 'Dejamos de revisar automáticamente. Cuando confirmes, pulsa “Ya lo confirmé”.'; return; }
  const ms = E.pausa || (Date.now() - E.inicio < 60000 ? 5000 : 15000); E.pausa = 0;
  E.t = setTimeout(() => revisarConfirmacion(false), ms);
}

function esperarConfirmacion({email, password, keep, nombre, registro = true}) {
  pararEspera();
  ESPERA = {email, password, keep, nombre, inicio: Date.now(), intentos: 0, t: null, revisando: false, reenviado: 0,
    alVolver: () => { if (document.visibilityState === 'visible') revisarConfirmacion(false); }};
  const card = $('.auth-card'); if (!card) return;
  card.innerHTML = `<div class="espera" role="status" aria-live="polite">
    <div class="sobre" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></div>
    <h2>Confirma tu correo</h2>
    <p>${registro ? `Enviamos un enlace a <b>${esc(email)}</b>.` : `La cuenta <b>${esc(email)}</b> todavía no está confirmada. Usa el enlace que te enviamos al registrarte o pide otro.`} Ábrelo desde <b>cualquier dispositivo</b> (tu celular, por ejemplo): esta página entrará sola en cuanto lo confirmes.</p>
    <p class="muted small"><span class="pulso" aria-hidden="true"></span> <span id="espera_estado">Esperando la confirmación…</span> <span id="espera_t" class="mono"></span></p>
    <button class="btn block" data-a="esperaRevisar">Ya lo confirmé</button>
    <div class="row wrap" style="justify-content:space-between"><button class="link small" data-a="esperaReenviar">Reenviar el correo</button><button class="link small" data-a="esperaCancelar">Usar otro correo</button></div>
    <p class="muted small">¿No llega? Revisa spam o promociones. El remitente es Supabase Auth.</p></div>`;
  ESPERA.reloj = setInterval(() => { const t = $('#espera_t'); if (t && ESPERA) { const s = Math.round((Date.now() - ESPERA.inicio) / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 1000);
  document.addEventListener('visibilitychange', ESPERA.alVolver); window.addEventListener('focus', ESPERA.alVolver);
  programar();
}

Object.assign(A, {
  esperaRevisar: () => revisarConfirmacion(true),
  esperaCancelar: () => { pararEspera(); viewAuth('signup'); },
  esperaReenviar: async el => {
    const E = ESPERA; if (!E || !AuthHooks.resend) return;
    if (Date.now() - E.reenviado < 60000) return toast('Espera un minuto antes de pedir otro correo.', 'warn');
    el.disabled = true;
    try { await AuthHooks.resend({email: E.email}); E.reenviado = Date.now(); toast('Te enviamos otro correo.', 'ok'); }
    catch (e) { toast(e.message || 'No se pudo reenviar.', 'warn'); }
    finally { el.disabled = false; }
  }
});

/* En el dispositivo donde se abre el enlace del correo: se confirma y entra directo */
(async function alAbrirEnlace() {
  if (!AuthHooks || !AuthHooks.enlace) return;
  let r = null;
  try { r = await AuthHooks.enlace(); } catch (e) { return; }
  if (!r) return;
  for (let i = 0; i < 100 && !Store.adapter; i++) await new Promise(ok => setTimeout(ok, 100));
  if (r.error) { if (!S.acct) viewAuth('login', /expired|invalid/i.test(r.error) ? 'El enlace ya se usó o expiró. Inicia sesión; si tu cuenta no está confirmada, te enviaremos otro.' : r.error); return; }
  if (!r.email || S.acct) return;
  try { await entrarConServidor(r.email, r.nombre, true); toast('Correo confirmado. Ya puedes usar Folia aquí y en el dispositivo donde te registraste.', 'ok'); }
  catch (e) { viewAuth('login', 'Tu correo quedó confirmado. Inicia sesión para entrar.'); }
})();
