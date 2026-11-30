/* ============ SEGURIDAD DE LA SESIÓN Y DEL ALMACENAMIENTO ============
   1. Falla cerrada: si hay una base en la nube configurada (Supabase o API) pero no conecta, NO se entra guardando
      en el navegador sin avisar (así se perdían datos o se mezclaban equipos). Se muestra el problema.
   2. Si folia.config.js tiene un error de sintaxis, la página lo avisa en lugar de ignorar la configuración.
   3. Cierre de sesión por inactividad (30 min) en cuentas con servidor: la sesión de un equipo compartido no queda abierta.
   4. Al cerrar sesión se borra del navegador la copia local del borrador (la de la nube se conserva). */

const INACTIVIDAD_MIN = 30;
const nubeConfigurada = () => !!(window.FOLIA_CONFIG && (window.FOLIA_CONFIG.supabase || window.FOLIA_CONFIG.api));
const configRota = () => typeof window.FOLIA_CONFIG === 'undefined';
const demoActiva = () => { try { return !!localStorage.getItem('cfdi26:__demo'); } catch (e) { return false; } };

/* 1 y 2: avisos en la pantalla de acceso y bloqueo de entrada si la nube no conecta */
const _viewAuthSeg = viewAuth;
viewAuth = function (mode, msg) {
  _viewAuthSeg(mode, msg);
  const card = $('.auth-card'); if (!card) return;
  let aviso = '';
  if (configRota()) aviso = 'La configuración (folia.config.js) tiene un error y no se pudo leer. Las cuentas se crearían solo en este navegador: corrígela antes de usar Folia con datos reales.';
  else if (nubeConfigurada() && !(Store.adapter && Store.adapter.remote)) aviso = `No se pudo conectar con la base de datos en la nube. Para no guardar tus datos solo en este navegador, el acceso queda bloqueado. Revisa tu conexión y recarga la página.`;
  if (aviso) card.insertAdjacentHTML('afterbegin', `<div class="alert bad" role="alert"><span>${esc(aviso)}</span></div>`);
};
const _loginSeg = login;
login = async function (id, u, keep) {
  if (!demoActiva() && nubeConfigurada() && !(Store.adapter && Store.adapter.remote)) { viewAuth('login', 'No se pudo conectar con la base de datos en la nube. Recarga la página.'); return; }
  const r = await _loginSeg(id, u, keep); reiniciarInactividad(); return r;
};

/* 3: inactividad */
let inactT = null;
function reiniciarInactividad() {
  clearTimeout(inactT);
  if (!S.acct || demoActiva() || !(window.FOLIA_CONFIG && window.FOLIA_CONFIG.auth)) return;
  inactT = setTimeout(() => {
    if (!S.acct) return;
    logout(); viewAuth('login', `Cerramos tu sesión después de ${INACTIVIDAD_MIN} minutos sin actividad. Tu trabajo en curso quedó guardado.`);
  }, INACTIVIDAD_MIN * 60000);
}
let ultimaActividad = 0;
['click', 'keydown', 'pointerdown', 'touchstart', 'scroll'].forEach(ev => document.addEventListener(ev, () => { const t = Date.now(); if (t - ultimaActividad > 15000) { ultimaActividad = t; if (S.acct) reiniciarInactividad(); } }, {passive: true, capture: true}));

/* 4: limpieza local al salir */
const _logoutSeg = logout;
logout = function () {
  const acct = S.acct; clearTimeout(inactT);
  const r = _logoutSeg.apply(this, arguments);
  if (acct && !demoActiva()) { try { localStorage.removeItem('folia:borrador:' + acct); } catch (e) { /* sin localStorage */ } }
  return r;
};
