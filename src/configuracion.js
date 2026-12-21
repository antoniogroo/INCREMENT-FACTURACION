/* ============ CONFIGURACIÓN ============
   Reúne en una sola pantalla, con un menú de secciones, todo lo que antes estaba en Perfil fiscal más los ajustes de la
   cuenta y las preferencias:
     · Mi cuenta: nombre de usuario, correo (una cuenta por correo; el nuevo se vuelve a verificar) y contraseña.
     · Perfil fiscal: emisores y Constancia de Situación Fiscal.
     · Certificados y timbrado: CSD y conexión con el PAC.
     · Logo y diseño del PDF.
     · Preferencias: tema, menú, pantalla al entrar y datos predeterminados de la factura (predeterminados.js).
     · Datos y respaldo.
   Al entrar se ve un cuadro por sección con su estado; al abrir uno se despliegan sus opciones.
   La vista sigue llamándose 'perfil' internamente para que los enlaces y avisos existentes lleguen aquí. */

const CFG_SECC = [
  ['cuenta', 'Mi cuenta', 'Nombre de usuario, correo y contraseña'],
  ['emisores', 'Perfil fiscal', 'Emisores y Constancia de Situación Fiscal'],
  ['certificados', 'Certificados y timbrado', 'CSD y conexión con el PAC'],
  ['pdf', 'Logo y diseño del PDF', 'Logotipo, colores y sello'],
  ['preferencias', 'Preferencias', 'Tema, menú, pantalla al entrar y datos predeterminados de la factura'],
  ['datos', 'Datos y respaldo', 'Respaldo y cierre de sesión'],
];
/* Otros módulos agregan contenido a una sección: CFG_EXTRA.emisores.push(() => html) */
const CFG_EXTRA = {cuenta: [], emisores: [], certificados: [], pdf: [], preferencias: [], datos: []};
NAV.forEach(n => { if (n[0] === 'perfil') n[1] = 'Configuración'; });
if (typeof NAV_NOMBRES === 'object') NAV_NOMBRES.perfil = 'Configuración';

/* ---- Tema (se aplica antes de iniciar sesión) ---- */
const TEMA_KEY = 'folia:tema';
const temaActual = () => { try { return localStorage.getItem(TEMA_KEY) || 'claro'; } catch (e) { return 'claro'; } };
function aplicarTema(t) {
  const oscuro = t === 'oscuro' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = oscuro ? 'dark' : 'light';
}
aplicarTema(temaActual());
if (window.matchMedia) { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (temaActual() === 'auto') aplicarTema('auto'); }); } catch (e) { /* navegador antiguo */ } }

const esCuentaEjemplo = () => Store.adapter !== Store.primary || (S.user && S.user.email === 'demo@ejemplo.mx');
const cuentaServidor = () => !!(AuthHooks && AuthHooks.cuenta) && !esCuentaEjemplo();
const CFG = {srv: null, cargando: false};
async function cfgCuentaLeer(forzar) {
  if (!cuentaServidor() || CFG.cargando || (CFG.srv && !forzar)) return;
  CFG.cargando = true;
  try {
    CFG.srv = await AuthHooks.cuenta();
    // Si el correo nuevo ya se confirmó mientras la sesión seguía abierta, se actualiza el perfil de la cuenta
    if (CFG.srv && CFG.srv.email && CFG.srv.email !== S.user.email) { S.user.email = CFG.srv.email; await saveUser(); }
  } catch (e) { CFG.srv = {error: e.message}; }
  CFG.cargando = false;
  if (S.view === 'perfil' && S.cfgTab === 'cuenta' && $('#modal').hidden) render();
}

/* ---- Secciones ---- */
function cfgCuentaHTML() {
  const srv = cuentaServidor(), c = CFG.srv || {}, demo = esCuentaEjemplo();
  if (srv && !CFG.srv) cfgCuentaLeer();
  const nota = demo ? '<div class="alert info"><span>Estás en la cuenta de ejemplo: aquí no se pueden cambiar el correo ni la contraseña.</span></div>' : '';
  const pend = c.pendiente && c.pendiente !== S.user.email ? `<div class="alert warn"><span>Falta confirmar el correo nuevo <b>${esc(c.pendiente)}</b>. Abre el enlace que te enviamos${' '}(revisa también tu correo actual: puede pedir confirmación en ambos). Mientras tanto sigues entrando con <b>${esc(S.user.email)}</b>.</span></div>` : '';
  return `${nota}
  <section class="card cfgcard"><h2>Nombre de usuario</h2>
    <p class="muted small">Así te saluda Folia y aparece en tu cuenta. No cambia los datos fiscales de tus facturas.</p>
    <form class="row wrap cfgform" data-cfg="nombre"><div class="fld grow"><label for="cfg_nombre">Nombre</label><input id="cfg_nombre" value="${esc(S.user.nombre || '')}" maxlength="80" autocomplete="name" required></div><button class="btn">Guardar nombre</button></form></section>
  <section class="card cfgcard"><h2>Correo electrónico</h2>
    <p class="small">Correo actual: <b>${esc(S.user.email)}</b></p>${pend}
    <p class="muted small">Solo puede haber una cuenta por correo. Al cambiarlo te enviaremos un enlace para verificar el correo nuevo; tus facturas y emisores se conservan.</p>
    <form class="row wrap cfgform" data-cfg="correo"><div class="fld grow"><label for="cfg_correo">Correo nuevo</label><input id="cfg_correo" type="email" autocomplete="email" ${demo || !srv ? 'disabled' : 'required'}></div><button class="btn"${demo || !srv ? ' disabled' : ''}>Cambiar correo</button></form>
    ${!srv && !demo ? '<p class="muted small">Cambiar el correo requiere una cuenta en el servidor (Supabase).</p>' : ''}</section>
  <section class="card cfgcard"><h2>Contraseña</h2>
    <form class="cfgform grid3" data-cfg="contrasena">
      <div class="fld"><label for="cfg_pa">Contraseña actual</label><input id="cfg_pa" type="password" autocomplete="current-password" ${demo ? 'disabled' : 'required'}></div>
      <div class="fld"><label for="cfg_pn">Contraseña nueva</label><input id="cfg_pn" type="password" autocomplete="new-password" minlength="8" ${demo ? 'disabled' : 'required'}><small class="muted">Mínimo 8 caracteres.</small></div>
      <div class="fld"><label for="cfg_pc">Repite la contraseña nueva</label><input id="cfg_pc" type="password" autocomplete="new-password" minlength="8" ${demo ? 'disabled' : 'required'}></div>
      <p class="ferr" id="cfg_perr" hidden></p>
      <div><button class="btn"${demo ? ' disabled' : ''}>Cambiar contraseña</button></div></form></section>`;
}
function cfgPreferenciasHTML() {
  const t = temaActual(), u = S.user.prefInicio || 'inicio';
  let mas = false; try { mas = localStorage.getItem(NAV_KEY) === '1'; } catch (e) { /* opcional */ }
  return `<section class="card cfgcard"><h2>Apariencia</h2>
    <div class="fld"><label for="cfg_tema">Tema</label><select id="cfg_tema" data-a2="cfgTema">${[['claro', 'Claro'], ['oscuro', 'Oscuro'], ['auto', 'Automático (como tu dispositivo)']].map(([k, l]) => `<option value="${k}"${k === t ? ' selected' : ''}>${l}</option>`).join('')}</select><small class="muted">Se guarda en este navegador.</small></div></section>
  <section class="card cfgcard"><h2>Menú y pantalla al entrar</h2>
    <label class="check"><input type="checkbox" data-a2="cfgMenuMas"${mas ? ' checked' : ''}> Mostrar siempre abiertas las «Más opciones» del menú</label>
    <div class="fld"><label for="cfg_inicio">Al iniciar sesión, abrir</label><select id="cfg_inicio" data-a2="cfgInicio">${[['inicio', 'Inicio'], ['factura', 'Nueva factura'], ['comprobantes', 'Comprobantes'], ['pagos', 'Cobros']].map(([k, l]) => `<option value="${k}"${k === u ? ' selected' : ''}>${l}</option>`).join('')}</select><small class="muted">Se guarda en tu cuenta.</small></div></section>`;
}

const _perfilCfg = VIEWS.perfil;
VIEWS.perfil = () => {
  const t = document.createElement('template'); t.innerHTML = _perfilCfg();
  const partes = {emisores: [], certificados: [], pdf: [], datos: []}; let agregar = '';
  [...t.content.children].forEach(k => {
    if (k.matches('header.ph')) { const b = k.querySelector('[data-a="addEm"]'); if (b) agregar = b.outerHTML; return; }
    const h2 = (k.querySelector('h2') || {}).textContent || '';
    (/Timbrado/.test(h2) ? partes.certificados : /Diseño del PDF/.test(h2) ? partes.pdf : /Tus datos/.test(h2) ? partes.datos : partes.emisores).push(k.outerHTML);
  });
  // Sin emisores se entra directo a Perfil fiscal (primer paso); con emisores, al inicio de Configuración
  const sin = !S.emisores.length, tab = S.cfgTab || (sin ? 'emisores' : 'hub');
  if (tab === 'hub') return cfgHubHTML();
  const extra = k => CFG_EXTRA[k].map(f => { try { return f(); } catch (e) { return ''; } }).join('');
  let cuerpo;
  if (tab === 'cuenta') cuerpo = cfgCuentaHTML();
  else if (tab === 'preferencias') cuerpo = cfgPreferenciasHTML();
  else if (tab === 'emisores') cuerpo = `<div class="row wrap cfghead"><p class="muted small grow">Los datos de quien emite las facturas. Si eres contador, agrega un emisor por cada cliente que atiendes.</p>${agregar}</div>` + partes.emisores.join('');
  else if (tab === 'pdf' && !partes.pdf.length) cuerpo = '<div class="alert info"><span>Primero agrega un emisor en Perfil fiscal: el logo y el diseño del PDF son de cada emisor.</span></div>';
  else cuerpo = (partes[tab] || []).join('').replace(/^<section class="block">/, '<section class="block first">');
  cuerpo += extra(tab);
  const sec = CFG_SECC.find(s => s[0] === tab) || CFG_SECC[1];
  const chips = CFG_SECC.map(([k, l]) => `<button class="cfgchip${k === tab ? ' on' : ''}" data-a="cfgTab" data-t="${k}"${k === tab ? ' aria-current="page"' : ''}>${l}</button>`).join('');
  return `<header class="ph cfgph"><div><button class="link cfgback" data-a="cfgTab" data-t="hub">${CFG_IC.atras}Configuración</button><h1>${sec[1]}</h1><p class="hsub">${sec[2]}</p></div></header>
  <nav class="cfgchips" aria-label="Secciones de configuración">${chips}</nav>
  <div class="cfgbody">${cuerpo}</div>`;
};

/* ---- Inicio de Configuración: un cuadro por sección con su estado actual; al abrirlo se despliegan sus opciones ---- */
const CFG_IC = {atras: ico('<path d="m15 18-6-6 6-6"/>'), abrir: ico('<path d="m9 18 6-6-6-6"/>')};
function cfgEstado(k) {
  const em = EM(), n = S.emisores.length;
  const T = {claro: 'Tema claro', oscuro: 'Tema oscuro', auto: 'Tema automático'};
  const INI = {inicio: 'Inicio', factura: 'Nueva factura', comprobantes: 'Comprobantes', pagos: 'Cobros'};
  try {
    if (k === 'cuenta') return [`${S.user.nombre ? esc(S.user.nombre) + ' · ' : ''}${esc(S.user.email)}`];
    if (k === 'emisores') return n ? [`${n} ${n === 1 ? 'emisor' : 'emisores'} · en uso <span class="mono">${esc(em.rfc)}</span>`] : ['Falta agregar quién emite tus facturas', 'warn'];
    if (k === 'certificados') {
      if (!em) return ['Primero agrega un emisor', 'warn'];
      const lp = typeof listoProduccion === 'function' ? listoProduccion(em) : null;
      if (lp) return [esc(lp.texto), lp.tono];
      if (!em.csdNo) return ['Sin CSD registrado', 'warn'];
      const dias = em.csdVence ? Math.round((new Date(em.csdVence) - new Date()) / 864e5) : null;
      const modo = typeof modoTimbrado === 'function' ? {demo: 'modo demostración', pruebas: 'ambiente de pruebas', produccion: 'producción'}[modoTimbrado()] : '';
      const v = dias === null ? 'CSD registrado' : dias < 0 ? 'CSD vencido' : `CSD vence ${fmtDate(em.csdVence)}`;
      return [v + (modo ? ` · ${modo}` : ''), dias !== null && dias < 0 ? 'bad' : dias !== null && dias < 45 ? 'warn' : 'ok'];
    }
    if (k === 'pdf') {
      if (!em) return ['Primero agrega un emisor', 'warn'];
      const pr = (em.pdf || {}).primary, pal = typeof PDF_PALETTES !== 'undefined' && PDF_PALETTES.find(p => p[0] === (pr || PDF_DEF.primary));
      return [!em.pdf ? 'Diseño predeterminado' : pal ? `Paleta ${esc(pal[2])}` : 'Colores personalizados'];
    }
    if (k === 'preferencias') { const pd = em && em.predet; return [`${T[temaActual()] || 'Tema claro'} · al entrar: ${INI[S.user.prefInicio || 'inicio'] || 'Inicio'}${em ? ` · factura: ${pd ? `${esc(pd.moneda)}, ${esc(pd.metodoPago)}, forma ${esc(pd.formaPago)}` : 'datos de fábrica'}` : ''}`]; }
    if (k === 'datos') return [Store.adapter !== Store.primary ? 'Guardados solo en este navegador' : Store.mode === 'db' ? 'Base de datos privada de tu cuenta' : `Guardados en ${esc(Store.label)}`];
  } catch (e) { /* el estado es informativo */ }
  return [''];
}
function cfgHubHTML() {
  const tiles = CFG_SECC.map(([k, l, d]) => {
    const [txt, tono] = cfgEstado(k);
    return `<button class="cfgtile" data-a="cfgTab" data-t="${k}"><span class="cfgtile-h"><b>${l}</b>${CFG_IC.abrir}</span><span class="cfgtile-d">${d}</span>${txt ? `<span class="cfgtile-s${tono ? ' ' + tono : ''}">${txt}</span>` : ''}</button>`;
  }).join('');
  return `<header class="ph"><div><h1>Configuración</h1><p class="hsub">Cuenta de ${esc(S.user.email)}. Abre una sección para ver y cambiar sus opciones.</p></div></header>
  <div class="cfghub">${tiles}</div>`;
}

/* Entrar a Configuración desde el menú abre el inicio; un aviso puede pedir una sección (data-t) */
const _goCfg = go;
go = function (v, keep) { if (v === 'perfil') S.cfgTab = S.cfgNext || null; S.cfgNext = null; return _goCfg(v, keep); };
const _aGoCfg = A.go;
A.go = el => { if (el.dataset.v === 'perfil' && el.dataset.t) S.cfgNext = el.dataset.t; _aGoCfg(el); };

/* ---- Acciones ---- */
A.cfgTab = el => { S.cfgTab = el.dataset.t || 'hub'; render(); window.scrollTo(0, 0); const h = $('#main h1'); if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); } };
A2.cfgTema = el => { try { localStorage.setItem(TEMA_KEY, el.value); } catch (e) { /* opcional */ } aplicarTema(el.value); toast('Tema guardado en este navegador.', 'ok'); };
A2.cfgMenuMas = el => { try { localStorage.setItem(NAV_KEY, el.checked ? '1' : '0'); } catch (e) { /* opcional */ } render(); };
A2.cfgInicio = async el => { S.user.prefInicio = el.value; await saveUser(); toast('Preferencia guardada.', 'ok'); };

async function cfgEnviar(f) {
  const tipo = f.dataset.cfg, btn = f.querySelector('button.btn'), txt = btn && btn.textContent;
  const fallo = m => { const e = $('#cfg_perr'); if (tipo === 'contrasena' && e) { e.hidden = false; e.textContent = m; } else toast(m, 'bad'); };
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
  try {
    if (tipo === 'nombre') {
      const n = $('#cfg_nombre').value.trim(); if (!n) return fallo('Escribe tu nombre.');
      S.user.nombre = n; await saveUser();
      if (cuentaServidor() && AuthHooks.cambiarNombre) await AuthHooks.cambiarNombre(n).catch(() => {});
      toast('Nombre actualizado.', 'ok');
    } else if (tipo === 'correo') {
      const e = $('#cfg_correo').value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return fallo('Escribe un correo válido.');
      if (e === S.user.email) return fallo('Ese ya es tu correo actual.');
      if (!confirm(`Te enviaremos un enlace a ${e} para verificarlo. Hasta que lo confirmes seguirás entrando con ${S.user.email}. ¿Continuar?`)) return;
      await AuthHooks.cambiarCorreo(e, S.acct);
      CFG.srv = null; await cfgCuentaLeer(true);
      toast(`Te enviamos un enlace a ${e}. Ábrelo para confirmar el cambio.`, 'ok');
    } else if (tipo === 'contrasena') {
      const a = $('#cfg_pa').value, n = $('#cfg_pn').value, c = $('#cfg_pc').value;
      if (n.length < 8) return fallo('La contraseña nueva debe tener al menos 8 caracteres.');
      if (n !== c) return fallo('Las contraseñas nuevas no coinciden.');
      if (n === a) return fallo('La contraseña nueva debe ser distinta de la actual.');
      if (cuentaServidor() && AuthHooks.cambiarContrasena) await AuthHooks.cambiarContrasena(S.user.email, a, n);
      else {
        // Cuenta guardada solo en este navegador: la contraseña se guarda con sal y SHA-256
        if (S.user.hash !== await sha256(S.user.salt + ':' + a)) return fallo('La contraseña actual no es correcta.');
        S.user.salt = sid(); S.user.hash = await sha256(S.user.salt + ':' + n); await saveUser();
      }
      ['#cfg_pa', '#cfg_pn', '#cfg_pc'].forEach(s => { $(s).value = ''; }); const e = $('#cfg_perr'); if (e) e.hidden = true;
      toast('Contraseña actualizada.', 'ok');
    }
    if (tipo !== 'contrasena') render();
  } catch (e) { fallo(e.message || 'No se pudo guardar.'); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = txt; } }
}
document.addEventListener('submit', e => { const f = e.target.closest && e.target.closest('form[data-cfg]'); if (!f) return; e.preventDefault(); cfgEnviar(f); });

/* Al iniciar sesión: pantalla preferida y datos de la cuenta frescos */
const _loginCfg = login;
login = async function (id, u, keep) {
  CFG.srv = null; await _loginCfg(id, u, keep);
  const v = S.user.prefInicio; if (v && v !== 'inicio' && S.emisores.length && S.view === 'inicio') go(v);
};
