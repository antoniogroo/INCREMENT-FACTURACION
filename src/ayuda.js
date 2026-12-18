/* ============ ASISTENTE DE AYUDA (chat con IA) ============
   Un panel lateral para resolver dudas de facturación y de uso del programa.
   Elige el motor automáticamente, en este orden:
     1. FOLIA_CONFIG.ia.endpoint → tu servidor (backend/fastapi: POST /ia/chat), que llama a Claude con tu clave.
     2. Dentro de claude.ai → claude.use('sample'), con la cuenta de Claude de quien usa la página.
     3. Sin IA disponible → respuestas sin conexión de la base de conocimiento de abajo.
   Nunca se envían RFC, nombres ni importes de clientes: solo la pantalla actual y los avisos de validación. */

const AYUDA = {open: false, msgs: [], busy: false, ctl: null, motor: null};

/* Preguntas frecuentes: también son la respuesta sin conexión */
const AYUDA_KB = [
  {k: 'pue ppd metodo pago contado credito parcialidades', q: '¿PUE o PPD?', a: '**PUE** (pago en una sola exhibición): el cliente ya te pagó todo al emitir la factura, o te pagará antes del día 17 del mes siguiente (si al final no te paga en ese plazo, tendrás que cancelarla y emitirla como PPD).\n**PPD** (pago en parcialidades o diferido): todavía no te pagan o te pagarán en partes. Usa forma de pago **99 · Por definir** y, cuando cobres, emite un **complemento de pago** a más tardar el día 5 del mes siguiente.'},
  {k: 'complemento pago cobr recib rep', q: '¿Cuándo hago un complemento de pago?', a: 'Solo para facturas **PPD**. Cada vez que recibas un pago (total o parcial), ve a **Cobros** y registra el pago: el programa calcula el saldo y la parcialidad. Plazo: a más tardar el **día 5 del mes siguiente** al cobro.'},
  {k: 'cancel cancelar motivo sustitu', q: '¿Cómo cancelo una factura?', a: 'Abre la factura en **Comprobantes** y pulsa **Cancelar**. Elige el motivo:\n- **01** Con errores y la sustituyes (primero emite la nueva).\n- **02** Con errores sin sustitución.\n- **03** No se llevó a cabo la operación.\n- **04** Operación nominativa en factura global.\nPlazo: a más tardar en la declaración anual del ejercicio en que se emitió.'},
  {k: 'uso cfdi g03 g01 s01 gastos', q: '¿Qué uso de CFDI pongo?', a: 'Lo decide tu **cliente**, según cómo deducirá el gasto. Los más comunes: **G03** Gastos en general, **G01** Adquisición de mercancías, **I04** Equipo de cómputo. Si el cliente no lo va a deducir o es público en general, usa **S01 · Sin efectos fiscales**.'},
  {k: 'regimen fiscal receptor cliente constancia 612 626 601', q: '¿Qué régimen fiscal tiene mi cliente?', a: 'Viene en su **Constancia de Situación Fiscal** (CSF). En CFDI 4.0 el **nombre**, **RFC**, **código postal** y **régimen** del cliente deben coincidir exactamente con esa constancia, o el PAC rechaza la factura. Pídele la CSF actualizada y guárdalo en **Clientes**.'},
  {k: 'publico general xaxx generico global mostrador periodicidad bimestral', q: '¿Cómo facturo a público en general?', a: 'Usa el RFC genérico **XAXX010101000**, nombre **PUBLICO EN GENERAL**, régimen **616**, uso **S01** y tu propio código postal. Para juntar las ventas de mostrador usa la **factura global**: eliges periodicidad (diaria, semanal, quincenal o mensual) y el mes. La periodicidad **bimestral** solo aparece si tu régimen es **621** y entonces eliges el bimestre (13 enero-febrero … 18 noviembre-diciembre). En la global puedes poner tus productos o servicios con su clave SAT, o un concepto por ticket con la clave **01010101**. El método es siempre **PUE** y la forma de pago es la del ticket de mayor monto. Se emite a más tardar **24 horas** después del cierre del periodo (regla 2.7.1.21). Si vendiste a una persona sin RFC y quiere su factura, usa XAXX010101000 con **su nombre** (no PUBLICO EN GENERAL) y sin factura global.'},
  {k: 'extranjero xexx exportacion', q: '¿Cómo facturo a un cliente extranjero?', a: 'RFC genérico **XEXX010101000**, régimen **616**, uso **S01**, tu código postal como domicilio, y captura el **país de residencia** y su **número de identificación fiscal**. Si es exportación de mercancías, puede requerir el complemento de comercio exterior.'},
  {k: 'csd certificado sello firma fiel efirma timbrar pac', q: '¿Qué es el CSD y para qué sirve?', a: 'El **Certificado de Sello Digital** es distinto a tu e.firma: sirve solo para sellar facturas. Se tramita gratis en el portal del SAT (con tu e.firma) y dura 4 años. Captura su número en **Perfil fiscal**; el programa te avisa cuando esté por vencer.'},
  {k: 'egreso nota credito devolucion descuento bonificacion', q: '¿Cómo hago una nota de crédito?', a: 'Es un **CFDI de egreso**. En Inicio elige "Devolución, descuento o bonificación". Relaciónalo con la factura original (tipo de relación **01 · Nota de crédito**) y usa el mismo método de pago de la factura original.'},
  {k: 'carta porte traslado flete transporte mercancia', q: '¿Necesito Carta Porte?', a: 'Sí, si transportas mercancía por **carreteras federales** (propia o de terceros). Si mueves tu propia mercancía: **CFDI de traslado + Carta Porte**. Si cobras el flete: **CFDI de ingreso + Carta Porte**. Excepción: vehículos ligeros (clase C2 o menor) en tramos que no son federales. Con **Facturapi** como PAC, Folia la timbra de verdad: elige **Traslado propio** si mueves tu mercancía o **Ingreso (flete)** si cobras el transporte.'},
  {k: 'objeto impuesto 01 02 03 iva exento', q: '¿Qué es "objeto de impuesto"?', a: 'Dice si el concepto causa impuestos:\n- **02 · Sí objeto de impuesto**: lo normal; se desglosa IVA (16 %, 0 % o exento).\n- **01 · No objeto de impuesto**: operaciones que no están en la ley del IVA (p. ej. ciertos reembolsos).\n- **03 · Sí objeto, no obligado al desglose**.'},
  {k: 'configuracion configuración cuenta contraseña correo nombre usuario preferencias tema perfil', q: '¿Dónde cambio mi contraseña, mi correo o mi nombre?', a: 'En **Configuración → Mi cuenta**. Para cambiar la contraseña escribe la actual y la nueva. Al cambiar el correo te enviamos un enlace para verificarlo; mientras no lo confirmes sigues entrando con el anterior, y tus facturas se conservan. Solo puede haber una cuenta por correo.\nEn **Configuración** también están tu perfil fiscal, el CSD, el logo y diseño del PDF, las preferencias y el respaldo.'},
  {k: 'constancia situacion fiscal csf validar regimen nombre cp padron', q: '¿Para qué sirve cargar mi Constancia de Situación Fiscal?', a: 'En **Configuración → Perfil fiscal** carga el PDF de tu constancia. Folia la lee en tu navegador (no se guarda el PDF) y antes de timbrar revisa que tu nombre o razón social, tu régimen vigente y tu estatus en el padrón coincidan con el SAT, y te avisa si el código postal es distinto. Si algo no coincide, puedes **Actualizar mi perfil con la constancia** en un clic.'},
  {k: 'impuesto impuestos sugerencia aceptar manual iva traslado capturar', q: '¿Cómo se ponen los impuestos de una factura?', a: '1. En **Conceptos** captura la clave SAT: la **Descripción SAT** se llena sola. Escribe en **Descripción de lo que vendes** lo que va en la factura (si la dejas vacía, se usa la del SAT).\n2. En cuanto el primer concepto tiene descripción, en **Impuestos** el sistema sugiere ObjetoImp, IVA y retenciones de cada concepto y explica **por qué** (clave SAT, tu régimen, tu cliente y la ley).\n3. Pulsa **Aceptar sugerencia**, o **No acepto: capturar impuestos manualmente** y agrega cada traslado o retención.\nSi cambias conceptos o cliente después de aceptar, te pedirá revisarla otra vez.'},
  {k: 'catalogo catalogos descargar subir cargar modificar clave sat', q: '¿Puedo cargar o cambiar el catálogo del SAT?', a: 'No: los catálogos del SAT son oficiales y no se modifican. En **Productos → Catálogos oficiales del SAT** puedes **buscarlos** y **descargarlos** en CSV. Lo que sí administras son **tus productos** frecuentes.'},
  {k: 'buscar busqueda uuid folio serie fecha monto filtrar cobros cobranza', q: '¿Cómo busco una factura por cobrar?', a: 'En **Cobros**, la sección **Buscar facturas y pagos** tiene un filtro bajo cada encabezado (serie, folio, UUID, fecha, RFC, cliente, conceptos, moneda, total, saldo) y un buscador general. En montos puedes escribir **>1000**, **<500** o **1000-2000**; en fecha, **10/2026** muestra todo octubre. Pulsa **Cobrar** para registrar el pago de esa factura.'},
  {k: 'kilometros distancia km mapa ruta google carta porte', q: '¿Cómo calculo los kilómetros de la Carta Porte?', a: 'En la sección **Ruta** captura el CP (y si puedes la calle) de origen y destinos, y pulsa **Calcular km con mapa**. Se llena la distancia de cada destino y el total. Con tu servidor usa **Google Maps**; sin servidor, **OpenStreetMap**. Es una estimación por carretera: revísala con **Ver la ruta en Google Maps** y corrígela si tu ruta es otra.'},
  {k: 'mercancia mercancias factura xml pdf peso cargar carta porte estimar', q: '¿Puedo llenar las mercancías con la factura?', a: 'Sí. En **Mercancías** pulsa **Cargar factura de la mercancía (XML o PDF)**. El XML se lee exacto; el PDF se lee en tu navegador y te muestra una **vista previa** para confirmar. Luego **Estimar pesos** calcula el peso sin IA con la unidad, la densidad, la descripción (\"50 kg\"), el peso por unidad de tus **Productos** o tus Carta Portes anteriores; la IA solo para lo que falte. Confirma los pesos estimados con la remisión o la báscula.'},
  {k: 'vista previa ver antes pdf borrador guardar guardado cerrar perder recuperar', q: '¿Puedo ver la factura antes de emitirla o recuperar una que no terminé?', a: 'Sí. En el editor pulsa **Vista previa**: ves el PDF tal como saldrá, con la marca *VISTA PREVIA · SIN VALIDEZ FISCAL*, y puedes descargarlo. Además, la factura se **guarda sola** mientras escribes: si cierras la página por error, al volver verás en **Inicio** el aviso **Tienes una factura sin terminar** con **Continuar**; también se recupera al abrir **Nueva factura**. Al emitirla, el borrador se borra.'},
  {k: 'eliminar borrar quitar importados xml comprobantes importacion', q: '¿Cómo elimino comprobantes que importé por error?', a: 'En **Comprobantes**, elige el periodo y pulsa **Eliminar importados**. Solo aparecen los XML importados de otro sistema (lo emitido en Folia no se puede borrar así). Marca cuáles quitar, descarga el **respaldo ZIP** si lo quieres, acepta el aviso y escribe **ELIMINAR**. Si quitas un complemento de pago, el saldo de su factura se recalcula. También puedes hacerlo desde el detalle del comprobante, en **Más acciones**.'},
  {k: 'periodo mes año rango consultar comprobantes buscar fecha', q: '¿Cómo consulto los comprobantes de un mes o un año?', a: 'En **Comprobantes**, en **Periodo** elige **Mes**, **Año**, **Rango de fechas** o **Todos los periodos**; las flechas pasan al mes o año anterior o siguiente. Las pestañas (Ingresos, Egresos, Pagos…) muestran solo las columnas de ese tipo, y la verificación en el SAT y las exportaciones usan solo lo que ves.'},
  {k: 'eliminar borrar quitar emisor rfc dar de baja', q: '¿Cómo elimino un emisor?', a: 'En **Perfil fiscal**, en la tarjeta del emisor, pulsa **Eliminar**. Si tiene comprobantes **con validez ante el SAT** no se puede: la ley obliga a conservarlos 5 años (CFF art. 30); solo deja de usarlo. Si no, Folia te pide **descargar su respaldo**, aceptar cada aviso (cobros pendientes, CSD en el PAC), **escribir su RFC** y tu **contraseña**. Se borran sus comprobantes de demostración y pruebas, recurrentes, logo, folios y su CSD del PAC. Tus clientes y productos no cambian.'},
  {k: 'descargar xml pdf zip acuse cancelacion archivo original pac', q: '¿Cómo descargo el XML y el PDF?', a: 'Abre el comprobante en **Comprobantes**. Abajo tienes **Descargar PDF**, **Descargar XML** y **XML y PDF (.zip)**. El PDF lo genera Folia con tu logo a partir del XML timbrado; si es de **pruebas** o está **cancelado**, lleva una marca de agua. Si se timbró con tu PAC, también puedes bajar los archivos tal como los guarda el PAC: **XML original**, **PDF del PAC** y, si se canceló, el **acuse de cancelación**.'},
  {k: 'boveda descarga masiva sat xml emitidos recibidos efirma fiel reportes excel diot iva carpeta zip', q: '¿Cómo descargo mis XML emitidos y recibidos y saco reportes?', a: 'En **Más opciones → Bóveda de XML**. Reúne tus XML de Folia, de tu equipo (archivos, **.zip del SAT** o una **carpeta**) o **del SAT con Facturapi** (necesita tu **e.firma** y el servicio *Descarga masiva CFDI* de Facturapi, que tiene costo). Filtra por periodo, emitidos/recibidos, tipo, estado, método o RFC. Guárdalos en la **carpeta que elijas** (RFC/año/mes/emitidos-recibidos) o en un ZIP, y descarga **reportes en Excel**: listado, conceptos, **IVA por mes** (criterio de flujo), **por RFC** (base DIOT), **PPD pendientes** y complementos de pago. Puedes elegir columnas y guardar **plantillas**.'},
  {k: 'csd sello digital cer key timbrar timbrado pac validez real facturama facturapi certificado', q: '¿Cómo empiezo a facturar con validez ante el SAT?', a: 'En **Perfil fiscal → Timbrado ante el SAT** pulsa **Cargar CSD** y elige tus archivos **.cer** y **.key** del **certificado de sello digital** (no la e.firma) y su contraseña. Se guardan en la bóveda del PAC, no en Folia. Desde ese momento tus facturas de ingreso, egreso y traslado se timbran de verdad. El CSD se tramita gratis en el portal del SAT con tu e.firma.'},
  {k: 'retencion isr iva resico persona moral honorarios arrendamiento', q: '¿Cuándo retengo impuestos?', a: 'Si tú (persona física) facturas a una **persona moral**: en servicios profesionales o arrendamiento te retienen **10 % de ISR** y **2/3 del IVA** (10.6667 %). En **RESICO** la retención de ISR es **1.25 %**. Los fletes llevan retención de IVA del **4 %**.'},
  {k: 'clave producto servicio prodserv unidad catalogo sat buscar', q: '¿Cómo encuentro la clave de producto del SAT?', a: 'En el editor de factura, en el campo **Clave** escribe una palabra (p. ej. "consultoría") y elige del buscador. Si no sabes cuál, **01010101 · No existe en el catálogo** es válida en algunos casos, pero es mejor usar la específica. Guarda tus productos frecuentes en **Productos** para no buscarlos otra vez.'},
  {k: 'masiva excel lote plantilla', q: '¿Puedo facturar muchas a la vez?', a: 'Sí: en **Más opciones → Facturación masiva y Excel** descarga la plantilla, llénala (una fila por factura o concepto) y súbela. El programa revisa cada fila antes de emitir y te dice qué corregir.'},
  {k: 'duplicar copiar repetir misma factura', q: '¿Cómo repito una factura?', a: 'Abre la factura en **Comprobantes** y pulsa **Duplicar**. Se crea un borrador con los mismos datos y el siguiente folio; solo revisa fecha e importes.'},
  {k: 'error rechaz pac cfdi40 traduc', q: 'Mi PAC rechazó la factura', a: 'En el editor pulsa **"¿Tu PAC rechazó un CFDI? Traduce el error"** y pega el mensaje: te dice en palabras simples qué corregir. Los rechazos más comunes en 4.0 son nombre, régimen o código postal del cliente distintos a su constancia.'},
  {k: 'empezar inicio como usar primera factura pasos', q: '¿Cómo hago mi primera factura?', a: '1. Llena tu **Perfil fiscal** (RFC, nombre, régimen, código postal).\n2. Pulsa **Nueva factura**.\n3. Elige o escribe el **cliente** (datos de su constancia).\n4. Agrega los **conceptos**: descripción, cantidad y precio.\n5. Revisa el panel de **datos por corregir** y pulsa **Revisar y emitir**.'},
  {k: 'recurrente renta mensualidad iguala repetir cada mes', q: '¿Puedo programar facturas que se repiten?', a: 'Sí. Abre la factura en **Comprobantes** y pulsa **Hacer recurrente**: eliges la frecuencia (semanal, mensual, anual…) y la próxima fecha. Cuando toque, aparece en **Inicio** con el botón **Preparar factura**. Las administras en **Más opciones → Recurrentes**.'},
  {k: 'recordar recordatorio cobrar cobro vencida deuda whatsapp correo enviar mandar', q: '¿Cómo envío una factura o un recordatorio de cobro?', a: 'Abre la factura en **Comprobantes** y pulsa **Enviar al cliente** o **Recordar cobro**: el mensaje sale listo para **WhatsApp** o **correo**. En **Inicio**, la sección **Cobros vencidos** muestra las facturas PPD que ya pasaron sus días de crédito (los del cliente, o 30 si no tiene).'},
  {k: 'autofactura autofacturacion portal ticket tienda mostrador cliente pide', q: '¿Mis clientes pueden pedir su factura solos?', a: 'Sí, con el **portal de autofacturación** (**Más opciones → Autofacturación**). Compartes un enlace; tu cliente captura su ticket y sus datos fiscales, y tú emites con **Crear factura**. Necesita el servidor FastAPI configurado.'},
  {k: 'escribir describir texto borrador rapido dictar', q: '¿Puedo crear una factura escribiéndola?', a: 'Sí. En **Inicio**, en **Crear una factura escribiéndola**, escribe algo como "Factura a Xenon 3 horas de consultoría a 1,200, transferencia" y pulsa **Crear borrador**. Se usan tus clientes y productos guardados; revisa antes de emitir.'},
  {k: 'guardar datos respaldo navegador equipos sincronizar', q: '¿Dónde se guardan mis datos?', a: 'Si no hay un servidor configurado, en **este navegador**. Para usarlos en varios equipos, configura Supabase o la API propia en `folia.config.js` (ver README).'}
];

function ayudaLocal(pregunta) {
  const t = (pregunta || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const pal = t.split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const score = it => it.k.split(' ').reduce((s, k) => s + (pal.some(w => w.startsWith(k) || k.startsWith(w)) ? 1 : 0), 0);
  const top = AYUDA_KB.map(it => [score(it), it]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]);
  if (!top.length) return 'No encontré una respuesta para eso en la ayuda sin conexión. Prueba con palabras como **PUE**, **cancelar**, **complemento de pago**, **público en general** o **Carta Porte**.';
  const [best, ...rest] = top;
  return best[1].a + (rest.length ? `\n\nTambién te puede servir: ${rest.slice(0, 2).map(x => `*${x[1].q}*`).join(' · ')}` : '');
}

/* Contexto sin datos personales: pantalla, tipo de comprobante y avisos de validación */
const AYUDA_VISTAS = {inicio: 'Inicio', factura: 'Editor de factura', cartaporte: 'Editor de Carta Porte', pagos: 'Complemento de pago', retenciones: 'Retenciones', comprobantes: 'Comprobantes', masiva: 'Facturación masiva', clientes: 'Clientes', productos: 'Productos', flota: 'Flota', guia: 'Guía', perfil: 'Perfil fiscal', series: 'Series y folios'};
function ayudaContexto() {
  const c = {pantalla: AYUDA_VISTAS[S.view] || S.view || 'inicio'};
  try {
    const em = EM(); if (em) c.regimenEmisor = em.regimen;
    if (S.draft && (S.view === 'factura' || S.view === 'cartaporte')) {
      const v = validar(S.draft, em);
      c.comprobante = lbl(CAT.tipo, S.draft.tipo) + (S.draft.cp ? ' + Carta Porte' : '');
      c.avisos = v.E.map(e => 'Error: ' + e.m).concat(v.W.map(w => 'Aviso: ' + w.m)).slice(0, 12);
    }
  } catch (e) { /* el contexto es opcional */ }
  return c;
}

const AYUDA_INSTRUCCIONES = `Eres el asistente de ayuda de Folia, un programa mexicano de facturación electrónica CFDI 4.0 (ingreso, egreso, traslado, Carta Porte 3.1, complemento de pagos 2.0 y retenciones 2.0).
Responde en español de México, en lenguaje sencillo para alguien que no es contador, en pocas líneas (máximo unas 120 palabras salvo que pidan detalle). Usa listas cortas cuando haya pasos.
Cuando la pregunta sea sobre cómo hacer algo en el programa, indica dónde: el menú tiene Inicio, Nueva factura, Cobros (complemento de pago), Comprobantes, Clientes, Productos y "Más opciones" (Carta Porte, Retenciones, Series y folios, Recurrentes, Autofacturación, Facturación masiva, Flota y rutas, Guía, Perfil fiscal).
Funciones útiles: en Inicio "Crear una factura escribiéndola" y "Cobros vencidos"; en cada comprobante "Enviar al cliente", "Recordar cobro", "Hacer recurrente" y "Duplicar".
Si algo depende de la situación fiscal particular, dilo y sugiere confirmarlo con su contador. No inventes claves ni reglas del SAT: si no estás seguro, dilo.`;

/* ---- Motores ---- */
async function ayudaMotor() {
  if (AYUDA.motor) return AYUDA.motor;
  const ia = (window.FOLIA_CONFIG && window.FOLIA_CONFIG.ia) || {};
  if (ia.endpoint) return (AYUDA.motor = 'servidor');
  if (enClaude()) { const s = await window.claude.use('sample').catch(() => null); if (s) { AYUDA.sample = s; return (AYUDA.motor = 'claude'); } }
  return (AYUDA.motor = 'local');
}

async function ayudaPreguntar(historial, onText, signal) {
  const motor = await ayudaMotor(), ctx = ayudaContexto();
  if (motor === 'servidor') {
    const cfg = window.FOLIA_CONFIG, api = cfg.api;
    const headers = Object.assign({'Content-Type': 'application/json'}, api && api.headers ? await api.headers() : {});
    const r = await fetch(cfg.ia.endpoint, {method: 'POST', headers, signal, body: JSON.stringify({messages: historial, contexto: ctx})});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.detail || 'El asistente no respondió.'), {code: 'servidor'});
    return j.respuesta;
  }
  if (motor === 'claude') {
    const turnos = historial.map((m, i) => i === 0 ? {role: m.role, content: `${AYUDA_INSTRUCCIONES}\n\nContexto de la pantalla (JSON): ${JSON.stringify(ctx)}\n\nPregunta: ${m.content}`} : m);
    const {text} = await AYUDA.sample(turnos, {onText: ({text}) => onText(text), signal, cache: false});
    return text;
  }
  return ayudaLocal(historial[historial.length - 1].content);
}

/* ---- Interfaz ---- */
function ayudaMD(t) {
  const lines = esc(t || '').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*]+)\*/g, '$1<i>$2</i>').split('\n');
  let html = '', list = null;
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-•]|(\d+)\.)\s+(.*)$/);
    if (m) { const tag = m[1] ? 'ol' : 'ul'; if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; } html += `<li>${m[2]}</li>`; continue; }
    if (list) { html += `</${list}>`; list = null; }
    if (l.trim()) html += `<p>${l}</p>`;
  }
  return html + (list ? `</${list}>` : '');
}

function ayudaRoot() {
  let r = document.getElementById('ayuda');
  if (!r) {
    r = document.createElement('div'); r.id = 'ayuda';
    r.innerHTML = `<button class="ayfab" data-a="ayudaToggle" aria-label="Abrir el asistente de ayuda"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg><span>Ayuda</span></button>
    <aside class="aypanel" role="dialog" aria-label="Asistente de ayuda" hidden>
      <header class="ayhead"><div><b>Asistente</b><small id="aymotor"></small></div><button class="x" data-a="ayudaToggle" aria-label="Cerrar">${IC.x}</button></header>
      <div class="aymsgs" id="aymsgs" aria-live="polite"></div>
      <form class="ayform" id="ayform"><textarea id="ayin" rows="1" placeholder="Escribe tu duda…" aria-label="Tu pregunta"></textarea><button class="btn" id="aysend" aria-label="Enviar">Enviar</button></form>
    </aside>`;
    document.body.appendChild(r);
    r.querySelector('#ayform').addEventListener('submit', e => { e.preventDefault(); ayudaEnviar(); });
    const ta = r.querySelector('#ayin');
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ayudaEnviar(); } });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; });
  }
  return r;
}

function ayudaPintar() {
  const box = $('#aymsgs'); if (!box) return;
  const sug = ['¿PUE o PPD?', '¿Cómo hago mi primera factura?', '¿Cómo cancelo una factura?', '¿Cómo facturo a público en general?'];
  box.innerHTML = AYUDA.msgs.length ? AYUDA.msgs.map(m => `<div class="aymsg ${m.role === 'user' ? 'yo' : 'ia'}">${m.role === 'user' ? `<p>${esc(m.content)}</p>` : (m.content ? ayudaMD(m.content) : '<p class="muted">Pensando…</p>')}</div>`).join('')
    : `<div class="ayhola"><p>Hola. Pregúntame lo que necesites sobre tus facturas o sobre cómo usar el programa.</p><div class="aysug">${sug.map(s => `<button class="chip" data-a="ayudaSug">${esc(s)}</button>`).join('')}</div></div>`;
  box.scrollTop = box.scrollHeight;
  const send = $('#aysend'); if (send) { send.textContent = AYUDA.busy ? 'Detener' : 'Enviar'; send.type = AYUDA.busy ? 'button' : 'submit'; if (AYUDA.busy) send.dataset.a = 'ayudaStop'; else delete send.dataset.a; }
}

async function ayudaEnviar(texto) {
  const ta = $('#ayin'); const q = (texto ?? (ta ? ta.value : '')).trim();
  if (!q || AYUDA.busy) return;
  if (ta) { ta.value = ''; ta.style.height = 'auto'; }
  AYUDA.msgs.push({role: 'user', content: q});
  const resp = {role: 'assistant', content: ''}; AYUDA.msgs.push(resp);
  AYUDA.busy = true; AYUDA.ctl = new AbortController(); ayudaPintar();
  const historial = AYUDA.msgs.slice(0, -1).slice(-12);
  try {
    resp.content = await ayudaPreguntar(historial, t => { resp.content = t; ayudaPintar(); }, AYUDA.ctl.signal) || 'No obtuve respuesta.';
  } catch (e) {
    const code = e && (e.code || e.name);
    if (code === 'AbortError' || code === 'aborted') resp.content = (e.text || resp.content || '') + (resp.content ? '' : '(Detenido)');
    else if (code === 'not_granted' || code === 'servidor' || e instanceof TypeError) {
      // Sin permiso o sin servidor: seguimos con la ayuda sin conexión
      AYUDA.motor = 'local'; ayudaEtiqueta();
      resp.content = ayudaLocal(q) + (code === 'not_granted' ? '' : '\n\n*(El asistente con IA no está disponible ahora; esta respuesta viene de la ayuda sin conexión.)*');
    } else if (code === 'rate_limited') resp.content = 'Hay muchas preguntas seguidas. Espera unos segundos e inténtalo de nuevo.';
    else resp.content = (e && e.message) || 'Algo falló. Inténtalo de nuevo.';
  } finally { AYUDA.busy = false; AYUDA.ctl = null; ayudaPintar(); }
}

function ayudaEtiqueta() {
  const el = $('#aymotor'); if (!el) return;
  el.textContent = {servidor: 'Con IA · Claude', claude: 'Con IA · tu cuenta de Claude', local: 'Ayuda sin conexión'}[AYUDA.motor] || '';
}

Object.assign(A, {
  ayudaToggle: () => {
    AYUDA.open = !AYUDA.open; const r = ayudaRoot(); r.querySelector('.aypanel').hidden = !AYUDA.open; r.classList.toggle('abierto', AYUDA.open);
    if (AYUDA.open) { ayudaPintar(); ayudaMotor().then(ayudaEtiqueta); setTimeout(() => { const t = $('#ayin'); if (t) t.focus(); }, 30); }
  },
  ayudaSug: el => ayudaEnviar(el.textContent),
  ayudaStop: () => { if (AYUDA.ctl) AYUDA.ctl.abort(); },
  ayudaError: () => {
    if (!AYUDA.open) A.ayudaToggle();
    ayudaEnviar('Explícame en palabras simples los datos por corregir de mi comprobante y cómo arreglarlos.');
  }
});

/* Botón "Pregúntale al asistente" junto a los datos por corregir del editor */
const _updSideAy = updateSide;
updateSide = function () {
  _updSideAy();
  const b = $('#side .sidebtns'); if (!b || b.querySelector('[data-a^="ayuda"]')) return;
  b.insertAdjacentHTML('beforeend', $('#side li.e, #side li.w') ? '<button class="link small" data-a="ayudaError">¿No entiendes un aviso? Pregúntale al asistente</button>'
    : '<button class="link small" data-a="ayudaToggle">¿Dudas? Abre el asistente</button>');
};

document.addEventListener('keydown', e => { if (e.key === 'Escape' && AYUDA.open && $('#modal').hidden && $('#modal2').hidden) A.ayudaToggle(); });
ayudaRoot();
