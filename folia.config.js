/* =====================================================================
   Configuración de Folia (INCREMENT FACTURACION) para tu propio dominio
   ---------------------------------------------------------------------
   Sin cambiar nada, la página guarda cuentas, CFDIs y catálogos en el
   navegador (IndexedDB) y funciona igual que en claude.ai.

   Para sincronizar entre equipos, descomenta UNA de las opciones de abajo
   (Supabase o tu API con FastAPI). Las instrucciones están en README.md.
   ===================================================================== */
window.FOLIA_CONFIG = {
  // 'auto' (recomendado) · 'idb' · 'local' · 'supabase' · 'api' · o el nombre de un adaptador propio
  backend: 'auto',

  // Nombre de la base IndexedDB y prefijo de localStorage (cámbialos si alojas dos copias en el mismo dominio)
  dbName: 'folia',
  prefix: 'cfdi26:',

  // Registro de cuentas desde la página. false = uso interno: se oculta «Crear cuenta» y las cuentas se crean en
  // Supabase (Authentication → Users → Add user). Desactiva también «Allow new users to sign up» en Supabase:
  // ocultar el botón no impide registrarse por la API.
  registro: false,

  // Asistente de ayuda (botón "Ayuda"). Sin configurar, responde con la ayuda sin conexión;
  // dentro de claude.ai usa la cuenta de Claude de quien abre la página.
  // Con la Opción B de abajo se conecta solo a tu servidor FastAPI (POST /ia/chat).
  // ia: {endpoint: 'https://api.tu-dominio.com/ia/chat'},

  // Avisos opcionales para tu integración (analítica, respaldo, cola de sincronización…)
  hooks: {
    // onReady(mode) { console.log('[Folia] almacenamiento:', mode); },
    // onSave(id, doc, mode) {},
    // onDelete(id, mode) {}
  }
};

/* ---------------------------------------------------------------------
   OPCIÓN A · SUPABASE  (tabla y políticas: backend/supabase/schema.sql)  · ACTIVA
   La clave "anon" es pública por diseño: la protección son las políticas RLS de schema.sql.
   Nunca pongas aquí la service_role ni la secret key.
   --------------------------------------------------------------------- */
(function () {
  const SUPABASE_URL = 'https://hcfvcuwqbjpjbbtrdhde.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjZnZjdXdxYmpwamJidHJkaGRlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNjUyNTYsImV4cCI6MjExMTY0MTI1Nn0.8PlqDIyO8F2wAMQQOblVMv5dVNByTDJYn-SrmyIXomA';
  let cliente;
  // supabase-js 2.45.4 va incluido en vendor/supabase (sin CDN de terceros: nadie más puede servir código a esta página)
  const cargar = () => window.supabase ? Promise.resolve(window.supabase) : new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = 'vendor/supabase/supabase.js';
    s.onload = () => window.supabase ? ok(window.supabase) : ko(new Error('No se pudo cargar supabase-js'));
    s.onerror = () => ko(new Error('No se pudo cargar supabase-js')); document.head.appendChild(s);
  });
  const sb = () => cliente || (cliente = cargar().then(m => m.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)));
  const acctDeCorreo = async email => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)); return 'acct~' + [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24); };
  const token = async () => { const {data} = await (await sb()).auth.getSession(); return data.session ? data.session.access_token : null; };

  window.FOLIA_CONFIG.supabase = {url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, table: 'folia_docs', getToken: token};
  // Los datos se guardan siempre en Supabase (no en la API de servicios de abajo)
  window.FOLIA_CONFIG.backend = 'supabase';
  // Servicios: asistente con IA, factura desde texto, mercancías, kilómetros y portal de autofacturación
  // (función supabase/functions/servicios). Usa la misma sesión de Supabase.
  const SERVICIOS = SUPABASE_URL + '/functions/v1/servicios';
  window.FOLIA_CONFIG.api = {baseUrl: SERVICIOS, headers: async () => { const t = await token().catch(() => null); return Object.assign({apikey: SUPABASE_ANON_KEY}, t ? {Authorization: 'Bearer ' + t} : {}); }};
  window.FOLIA_CONFIG.ia = {endpoint: SERVICIOS + '/ia/chat'};
  // Timbrado real: función de servidor "pac" (supabase/functions/pac). Guarda el CSD en la bóveda del PAC y timbra.
  // Mientras no esté desplegada, la página sigue emitiendo en modo demostración.
  window.FOLIA_CONFIG.pac = {endpoint: SUPABASE_URL + '/functions/v1/pac', getToken: token};
  // La contraseña la valida Supabase Auth (nunca el navegador) cuando hay base compartida:
  window.FOLIA_CONFIG.auth = {
    async signUp({email, password, nombre}) {
      // El enlace de confirmación regresa a esta misma página (agrega su dirección en Supabase → Authentication → URL Configuration → Redirect URLs)
      const regreso = location.origin + location.pathname;
      const {data, error} = await (await sb()).auth.signUp({email, password, options: {data: {nombre, folia_acct: await acctDeCorreo(email)}, emailRedirectTo: regreso}});
      if (error) throw new Error(/registered/i.test(error.message) ? 'Ya existe una cuenta con ese correo. Inicia sesión.' : error.message);
      // Sin sesión = falta confirmar el correo: la página espera y entra sola al confirmarse (src/confirmacion.js)
      if (!data.session) throw Object.assign(new Error('Te enviamos un correo para confirmar tu cuenta.'), {pendiente: true});
    },
    async signIn({email, password}) {
      const {error} = await (await sb()).auth.signInWithPassword({email, password});
      if (error && /confirm/i.test(error.message)) throw Object.assign(new Error('Confirma tu correo antes de iniciar sesión.'), {pendiente: true});
      if (error && /rate|too many/i.test(error.message)) throw Object.assign(new Error('Demasiados intentos seguidos. Espera un momento.'), {limite: true});
      if (error) throw new Error('Correo o contraseña incorrectos.');
    },
    async signOut() { await (await sb()).auth.signOut(); },
    /* ---- Configuración → Mi cuenta ----
       Los documentos de la cuenta se identifican con folia_acct (guardado en los datos del usuario de Supabase), no con
       el correo: así, al cambiar el correo se conservan todas las facturas. Supabase no permite dos cuentas con el mismo
       correo y manda un enlace para confirmar el nuevo (y, si está activo «Secure email change», también al anterior). */
    async cuenta() {
      const {data} = await (await sb()).auth.getUser(); const u = data && data.user; if (!u) return null;
      const m = u.user_metadata || {};
      return {email: (u.email || '').toLowerCase(), pendiente: (u.new_email || '').toLowerCase(), nombre: m.nombre || '', acct: m.folia_acct || ''};
    },
    async cambiarNombre(nombre) { const {error} = await (await sb()).auth.updateUser({data: {nombre}}); if (error) throw new Error(error.message); },
    async cambiarCorreo(nuevo, acct) {
      const c = await sb();
      // Primero se fija el identificador de la cuenta, para que el correo nuevo abra los mismos datos
      const r1 = await c.auth.updateUser({data: {folia_acct: acct}}); if (r1.error) throw new Error(r1.error.message);
      const {error} = await c.auth.updateUser({email: nuevo}, {emailRedirectTo: location.origin + location.pathname});
      if (error) throw new Error(/registered|exists|already/i.test(error.message) ? 'Ese correo ya tiene una cuenta en Folia. Solo se permite una cuenta por correo.' : /rate|seconds|too many/i.test(error.message) ? 'Espera un momento antes de volver a intentarlo.' : error.message);
    },
    async cambiarContrasena(email, actual, nueva) {
      const c = await sb();
      const r1 = await c.auth.signInWithPassword({email, password: actual});
      if (r1.error) throw new Error(/rate|too many/i.test(r1.error.message) ? 'Demasiados intentos seguidos. Espera un momento.' : 'La contraseña actual no es correcta.');
      const {error} = await c.auth.updateUser({password: nueva});
      if (error) throw new Error(/different|same/i.test(error.message) ? 'La contraseña nueva debe ser distinta de la actual.' : /weak|short|least/i.test(error.message) ? 'La contraseña nueva es muy débil: usa al menos 8 caracteres con letras y números.' : error.message);
    },
    async restore() { return !!(await token()); },
    // Reenvía el correo de confirmación
    async resend({email}) {
      const {error} = await (await sb()).auth.resend({type: 'signup', email, options: {emailRedirectTo: location.origin + location.pathname}});
      if (error) throw new Error(/rate|seconds|too many/i.test(error.message) ? 'Espera un momento antes de pedir otro correo.' : error.message);
    },
    // Al abrir el enlace del correo: Supabase deja la sesión en la dirección (#access_token=…); se procesa y se limpia
    async enlace() {
      const h = location.hash + location.search;
      if (!/access_token|error_description|[?&]code=/.test(h)) return null;
      const client = await sb(), {data} = await client.auth.getSession();
      const err = new URLSearchParams(location.hash.slice(1)).get('error_description') || new URLSearchParams(location.search).get('error_description');
      history.replaceState(null, '', location.pathname);
      if (err) return {error: err.replace(/\+/g, ' ')};
      const user = data.session && data.session.user;
      return user ? {email: (user.email || '').toLowerCase(), nombre: (user.user_metadata || {}).nombre || ''} : null;
    }
  };
})();

/* ---------------------------------------------------------------------
   OPCIÓN B · API PROPIA CON FASTAPI  (ejemplo: backend/fastapi/main.py)
   ---------------------------------------------------------------------
(function () {
  const API = 'https://api.tu-dominio.com';
  const KEY = 'folia_token';
  const leer = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const guardar = t => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) {} };
  const post = async (ruta, body) => {
    const r = await fetch(API + ruta, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || 'No se pudo conectar con el servidor.');
    return j;
  };

  window.FOLIA_CONFIG.ia = {endpoint: API + '/ia/chat'};   // asistente de ayuda con Claude (necesita ANTHROPIC_API_KEY en el servidor)
  window.FOLIA_CONFIG.api = {baseUrl: API, headers: async () => (leer() ? {Authorization: 'Bearer ' + leer()} : {})};
  window.FOLIA_CONFIG.auth = {
    async signUp({email, password, nombre}) { guardar((await post('/auth/signup', {email, password, nombre})).token); },
    async signIn({email, password}) { guardar((await post('/auth/login', {email, password})).token); },
    async signOut() { const t = leer(); guardar(null); if (t) fetch(API + '/auth/logout', {method: 'POST', headers: {Authorization: 'Bearer ' + t}}).catch(() => {}); },
    async restore() { const t = leer(); if (!t) return false; const r = await fetch(API + '/auth/me', {headers: {Authorization: 'Bearer ' + t}}).catch(() => null); return !!(r && r.ok); }
  };
})();
*/

/* ---------------------------------------------------------------------
   OPCIÓN C · ADAPTADOR PROPIO (Firebase, Appwrite, tu ERP…)
   ---------------------------------------------------------------------
window.FOLIA_CONFIG.backend = 'miBackend';
window.FOLIA_CONFIG.adapters = {
  miBackend: {
    remote: true, label: 'mi servidor',
    async init(cfg) {},                 // conecta; lanza un Error si no está disponible (se usa IndexedDB)
    async get(id) { return null; },     // documento o null
    async put(id, doc) {},              // doc.acct y doc.coll sirven para listar
    async del(id) {},
    async list(acct, coll) { return []; }
  }
};
*/
