/* ============ ADAPTADOR FACTURAPI (www.facturapi.io/v2) ============
   Folia arma el comprobante en un solo formato (el de Facturama, ver aFacturama en src/timbrado.js) y aquí se traduce
   al de Facturapi. Referencia: especificación OpenAPI oficial (FacturAPI/facturapi-docs, website/openapi_v2.yaml).

   Modelo multi-RFC de Facturapi:
   · La "User Secret Key" (sk_user_…) de la cuenta crea una organización por RFC, le pone datos fiscales y le sube el CSD.
   · Cada organización tiene su llave de pruebas (sk_test_…) y sus llaves Live (sk_live_…). Las facturas se emiten con
     la llave de la organización. La de pruebas se consulta cuando se necesita; la Live solo se entrega al crearla,
     así que se guarda CIFRADA (AES-GCM) en folia_pac_orgs, una tabla que solo lee la función. */

export const FACTURAPI = 'https://www.facturapi.io/v2/';

const PERIODICIDAD = {'01': 'day', '02': 'week', '03': 'fortnight', '04': 'month', '05': 'two_months'};
const r2 = n => Math.round((+n || 0) * 100) / 100;

/* ---------- Comprobante: formato Folia/Facturama → Facturapi ---------- */
function impuestosItem(it) {
  const t = Array.isArray(it.Taxes) ? it.Taxes : [];
  const iva = t.find(x => !x.IsRetention && x.Name === 'IVA');
  const ieps = t.find(x => !x.IsRetention && x.Name === 'IEPS');
  // Si la base del IVA incluye el IEPS, Facturapi lo calcula con "sum_before_taxes"; si no, se desglosa al mismo nivel
  const modoIeps = ieps && iva && Math.abs(r2(iva.Base) - r2(r2(it.Subtotal) - r2(it.Discount) + r2(ieps.Total))) < 0.02 ? 'sum_before_taxes' : 'break_down';
  return t.map(x => {
    if (x.Name === 'IVA Exento') return {type: 'IVA', factor: 'Exento', rate: 0};   // Facturapi exige rate aunque sea exento
    const o = {type: x.Name, rate: +x.Rate, factor: x.IsQuota ? 'Cuota' : 'Tasa', withholding: !!x.IsRetention};
    if (x.Name === 'IEPS' && !x.IsRetention) o.ieps_mode = modoIeps;
    return o;
  });
}

/* Complemento de pagos 2.0: del nodo pago20 (nombres del SAT) al formato de Facturapi */
const IMP = {'001': 'ISR', '002': 'IVA', '003': 'IEPS'};
function aPagosFacturapi(pagos) {
  return pagos.map(p => {
    // FechaPago va con la hora del centro de México (-06:00) si no trae zona
    const o = {payment_form: p.FormaDePagoP, currency: p.MonedaP || 'MXN', date: /[Z+-]\d\d:?\d\d$|Z$/.test(p.FechaPago || '') ? p.FechaPago : p.FechaPago + '-06:00', related_documents: (p.DoctoRelacionado || []).map(dr => {
      const x = {uuid: dr.IdDocumento, amount: +dr.ImpPagado, installment: +dr.NumParcialidad, last_balance: +dr.ImpSaldoAnt, taxability: dr.ObjetoImpDR,
        taxes: (dr.Impuestos || []).map(t => {
          const tx = {base: +t.BaseDR, type: IMP[t.ImpuestoDR] || t.ImpuestoDR, rate: +(t.TasaOCuotaDR || 0), withholding: !!t.Retencion};
          if (t.TipoFactorDR && t.TipoFactorDR !== 'Tasa') tx.factor = t.TipoFactorDR;
          return tx;
        })};
      if (dr.MonedaDR && dr.MonedaDR !== 'MXN') x.currency = dr.MonedaDR;
      if (dr.MonedaDR && dr.MonedaDR !== p.MonedaP && +dr.EquivalenciaDR > 0) x.exchange = +dr.EquivalenciaDR;
      if (dr.Serie) x.series = dr.Serie;
      if (/^\d{1,9}$/.test(String(dr.Folio || ''))) x.folio_number = +dr.Folio;
      return x;
    })};
    if (p.MonedaP && p.MonedaP !== 'MXN' && +p.TipoCambioP > 0) o.exchange = +p.TipoCambioP;
    if (p.NumOperacion) o.numOperacion = p.NumOperacion;
    return o;
  });
}

/* CFDI de retenciones 2.0 (POST /v2/retentions) */
export function aRetencionFacturapi(r) {
  const R = r.Receptor, T = r.Totales;
  const o = {
    customer: {legal_name: R.Nombre, tax_id: R.Rfc, tax_system: R.Regimen, address: {zip: R.CodigoPostal}},
    cve_retenc: r.CveRetenc,
    periodo: {mes_ini: +r.Periodo.MesIni, mes_fin: +r.Periodo.MesFin, ejerc: +r.Periodo.Ejercicio},
    totales: {monto_tot_operacion: +T.MontoTotOperacion, monto_tot_exent: +T.MontoTotExent,
      imp_retenidos: T.ImpRetenidos.map(m => ({base_ret: +m.BaseRet, impuesto: IMP[m.Impuesto] || m.Impuesto, monto_ret: +m.MontoRet, tipo_pago_ret: m.TipoPagoRet}))},
  };
  if (R.Email) o.customer.email = R.Email;
  if (r.CveRetenc === '25' && r.DescRetenc) o.desc_retenc = r.DescRetenc;
  return o;
}

export function aFacturapi(c) {
  const R = c.Receiver || {};
  const rfc = String(R.Rfc || '').toUpperCase();
  const customer = {legal_name: R.Name, tax_id: rfc};
  if (rfc === 'XEXX010101000') {
    // Extranjero: Facturapi lo reconoce por el país; tax_id es su número de registro fiscal (NumRegIdTrib)
    customer.tax_id = R.TaxRegistrationNumber || undefined;
    customer.address = {country: R.TaxResidence || undefined};
  } else {
    customer.tax_system = R.FiscalRegime;
    if (R.TaxZipCode) customer.address = {zip: R.TaxZipCode};
  }
  if (c.CfdiType === 'P') {
    const p = {type: 'P', customer, complements: [{type: 'pago', data: aPagosFacturapi(c.Pagos || [])}]};
    if (c.ExpeditionPlace) p.address = {zip: c.ExpeditionPlace};
    if (c.Serie) p.series = c.Serie;
    if (/^\d{1,9}$/.test(String(c.Folio || ''))) p.folio_number = +c.Folio;
    return p;
  }
  const o = {
    type: c.CfdiType,
    customer,
    use: R.CfdiUse,
    currency: c.Currency || 'MXN',
    export: c.Exportation || '01',
    items: (c.Items || []).map(it => {
      const item = {
        quantity: +it.Quantity,
        product: {
          description: it.Description,
          product_key: it.ProductCode,
          unit_key: it.UnitCode,
          price: +it.UnitPrice,
          tax_included: false,        // el precio va SIN impuestos (por omisión Facturapi lo toma con IVA incluido)
          taxability: it.TaxObject,
          taxes: impuestosItem(it),   // siempre explícito: si se omite, Facturapi agrega IVA 16 %
        },
      };
      if (it.Unit) item.product.unit_name = it.Unit;
      if (it.IdentificationNumber) item.product.sku = it.IdentificationNumber;
      if (Array.isArray(it.LocalTaxes) && it.LocalTaxes.length) item.product.local_taxes = it.LocalTaxes.map(l => ({type: String(l.Name).slice(0, 100), rate: +l.Rate, base: +l.Base, withholding: !!l.IsRetention}));
      if (+it.Discount > 0) item.discount = r2(it.Discount);
      return item;
    }),
  };
  if (c.CfdiType !== 'T') { o.payment_form = c.PaymentForm; o.payment_method = c.PaymentMethod; }
  if (c.ExpeditionPlace) o.address = {zip: c.ExpeditionPlace};
  if (c.Serie) o.series = c.Serie;
  if (/^\d{1,9}$/.test(String(c.Folio || ''))) o.folio_number = +c.Folio;
  if (c.PaymentConditions) o.conditions = c.PaymentConditions;
  if (c.Currency && c.Currency !== 'MXN' && +c.ExchangeRate > 0) o.exchange = +c.ExchangeRate;
  if (c.GlobalInformation) o.global = {periodicity: PERIODICIDAD[c.GlobalInformation.Periodicity] || c.GlobalInformation.Periodicity, months: c.GlobalInformation.Months, year: +c.GlobalInformation.Year};
  if (c.Relations && Array.isArray(c.Relations.Cfdis) && c.Relations.Cfdis.length) o.related_documents = [{relationship: c.Relations.Type, documents: c.Relations.Cfdis.map(x => x.Uuid)}];
  if (c.CfdiType === 'T') delete o.export;   // el traslado de Facturapi no lleva este campo
  // Carta Porte 3.1: Folia ya la arma con los nombres del SAT (ver datosCP en src/timbrado.js), que son los que usa Facturapi
  if (c.CartaPorte) { o.complements = [{type: 'carta_porte', data: c.CartaPorte}]; o.pdf_options = {render_carta_porte: true}; }
  return o;
}

/* ---------- Cifrado de la llave Live (AES-GCM con una llave derivada del secreto FOLIA_CIFRADO) ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
async function llaveAes(secreto) {
  if (!secreto || String(secreto).length < 24) throw Object.assign(new Error(secreto ? 'El secreto FOLIA_CIFRADO es muy corto (necesita 24 caracteres o más). Genera uno aleatorio y vuelve a guardarlo en Supabase: ver docs/facturacion-real.md, paso 3.' : 'Falta el secreto FOLIA_CIFRADO (24 caracteres o más) en el servidor. Ver docs/facturacion-real.md, paso 3.'), {publico: true, status: 503});
  const h = await crypto.subtle.digest('SHA-256', enc.encode(String(secreto)));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const aB64 = u => btoa(String.fromCharCode(...u));
const deB64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
export async function cifrar(texto, secreto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await llaveAes(secreto), enc.encode(texto)));
  return 'v1:' + aB64(iv) + ':' + aB64(ct);
}
export async function descifrar(s, secreto) {
  const [v, iv, ct] = String(s || '').split(':');
  if (v !== 'v1' || !iv || !ct) throw new Error('Llave cifrada no válida');
  return dec.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: deB64(iv)}, await llaveAes(secreto), deB64(ct)));
}

/* ---------- Cliente Facturapi para la función ---------- */
export function crearFacturapi({env, deps, ambiente, errorPac}) {
  const userKey = env.FACTURAPI_USER_KEY;
  if (!userKey || !/^sk_user_/.test(userKey)) return null;
  const llamar = (llave, ruta, opt = {}) => deps.fetch(FACTURAPI + ruta, Object.assign({}, opt, {headers: Object.assign({Authorization: 'Bearer ' + llave, 'User-Agent': 'Folia'}, opt.json !== false ? {'Content-Type': 'application/json'} : {}, opt.headers || {})}));
  // Un 401 casi siempre es la llave mal copiada o renovada: se dice qué secreto revisar
  const falla = async (r, pre) => Object.assign(new Error(pre + await errorPac(r) + (r.status === 401 ? ' Revisa el secreto FACTURAPI_USER_KEY en Supabase: copia de nuevo la llave de usuario (sk_user_…) del panel de Facturapi, sin espacios ni comillas.' : '')), {publico: true, status: 422});
  const cacheTest = new Map();
  // Descarga del XML recién timbrado con reintentos. Si aun así falla, devuelve '' (el comprobante YA existe ante el SAT:
  // nunca se lanza un error que invite a timbrar de nuevo).
  async function xmlCon(k, ruta) {
    for (let i = 0; i < 3; i++) {
      try { const x = await llamar(k, ruta, {method: 'GET', json: false}); if (x.ok) return await x.text(); } catch (e) { /* red: se reintenta */ }
      if (i < 2 && deps.esperar !== false) await new Promise(ok => setTimeout(ok, 700 * (i + 1)));
    }
    return '';
  }

  async function organizacion(rfc, crear, nombre) {
    const fila = await deps.db.orgs.get('facturapi', rfc);
    if (fila && fila.org_id) return fila;
    if (!crear) throw Object.assign(new Error(`El RFC ${rfc} no está registrado en Facturapi. Vuelve a cargar su CSD en Perfil fiscal.`), {publico: true, status: 403});
    // ¿Ya existe en la cuenta (por ejemplo, creada desde el dashboard con su CSD)? Se reutiliza.
    let id = null;
    const l = await llamar(userKey, 'organizations?q=' + encodeURIComponent(rfc), {method: 'GET'});
    if (l.ok) { const j = await l.json().catch(() => ({})); const o = (j.data || []).find(x => x.legal && String(x.legal.tax_id || '').toUpperCase() === rfc); if (o) id = o.id; }
    if (!id) {
      const r = await llamar(userKey, 'organizations', {method: 'POST', body: JSON.stringify({name: String(nombre || rfc).slice(0, 100)})});
      if (!r.ok) throw await falla(r, 'Facturapi no creó la organización: ');
      id = (await r.json()).id;
    }
    const nueva = {proveedor: 'facturapi', rfc, org_id: id};
    await deps.db.orgs.upsert(nueva);
    return nueva;
  }

  async function llaveOrg(org, amb) {
    if (amb !== 'produccion') {
      if (cacheTest.has(org.org_id)) return cacheTest.get(org.org_id);
      const r = await llamar(userKey, `organizations/${encodeURIComponent(org.org_id)}/apikeys/test`, {method: 'GET'});
      if (!r.ok) throw await falla(r, 'Facturapi no entregó la llave de pruebas: ');
      const k = await r.json(); cacheTest.set(org.org_id, k); return k;
    }
    if (org.llave_live) return descifrar(org.llave_live, env.FOLIA_CIFRADO);
    await llaveAes(env.FOLIA_CIFRADO);   // falla antes de crear la llave si no hay con qué cifrarla
    const r = await llamar(userKey, `organizations/${encodeURIComponent(org.org_id)}/apikeys/live`, {method: 'PUT'});
    if (!r.ok) throw await falla(r, 'Facturapi no entregó la llave Live (revisa que la organización tenga suscripción y Carta Manifiesto firmada): ');
    const k = await r.json();
    await deps.db.orgs.upsert({proveedor: 'facturapi', rfc: org.rfc, org_id: org.org_id, llave_live: await cifrar(k, env.FOLIA_CIFRADO)});
    return k;
  }

  return {
    nombre: 'facturapi',

    async guardarCsd({rfc, cer, key, password, info, legal}) {
      if (!legal || !/^\d{3}$/.test(legal.regimen || '') || !/^\d{5}$/.test(legal.cp || '')) throw Object.assign(new Error('Faltan el régimen fiscal o el código postal del emisor. Complétalos en Perfil fiscal.'), {publico: true, status: 400});
      const org = await organizacion(rfc, true, legal.nombre || info.nombre);
      const nombre = String(legal.nombre || info.nombre || rfc).slice(0, 100);
      const l = await llamar(userKey, `organizations/${encodeURIComponent(org.org_id)}/legal`, {method: 'PUT', body: JSON.stringify({name: nombre, legal_name: nombre, tax_system: legal.regimen, address: {zip: legal.cp}})});
      if (!l.ok) throw await falla(l, 'Facturapi no aceptó los datos fiscales: ');
      const f = new FormData();
      f.append('cer', new Blob([cer], {type: 'application/octet-stream'}), 'csd.cer');
      f.append('key', new Blob([key], {type: 'application/octet-stream'}), 'csd.key');
      f.append('password', password);
      const r = await llamar(userKey, `organizations/${encodeURIComponent(org.org_id)}/certificate`, {method: 'PUT', body: f, json: false});
      if (!r.ok) throw await falla(r, 'Facturapi no aceptó el CSD: ');
    },

    async timbrar(cfdi, rfc) {
      const org = await organizacion(rfc, false);
      const k = await llaveOrg(org, ambiente);
      const r = await llamar(k, 'invoices', {method: 'POST', body: JSON.stringify(aFacturapi(cfdi))});
      if (!r.ok) throw await falla(r, 'Facturapi rechazó el comprobante: ');
      const inv = await r.json();
      return {id: inv.id, uuid: inv.uuid || '', fecha: (inv.stamp && inv.stamp.date) || inv.date || '', xml: await xmlCon(k, `invoices/${encodeURIComponent(inv.id)}/xml`)};
    },

    async orgEstado(rfc) {
      const fila = await deps.db.orgs.get('facturapi', rfc);
      if (!fila || !fila.org_id) return {registrada: false, listo: false, pendientes: [{type: 'certificate', description: 'Carga el CSD desde Folia para registrar el RFC en Facturapi.'}]};
      const r = await llamar(userKey, `organizations/${encodeURIComponent(fila.org_id)}`, {method: 'GET'});
      if (!r.ok) throw await falla(r, 'Facturapi no informó el estado de la organización: ');
      const o = await r.json(), L = o.legal || {}, C = o.certificate || {};
      return {registrada: true, listo: !!o.is_production_ready,
        pendientes: (o.pending_steps || []).map(p => ({type: String(p.type || ''), description: String(p.description || '')})),
        csd: {cargado: !!C.has_certificate, vence: C.expires_at || null},
        legal: {nombre: L.legal_name || L.name || '', regimen: L.tax_system || '', cp: (L.address || {}).zip || ''}};
    },
    async borrarCsd(rfc) {
      const fila = await deps.db.orgs.get('facturapi', rfc);
      if (!fila || !fila.org_id) return;
      const r = await llamar(userKey, `organizations/${encodeURIComponent(fila.org_id)}/certificate`, {method: 'DELETE'});
      if (!r.ok && r.status !== 404) throw await falla(r, 'Facturapi no retiró el CSD: ');
    },

    async retencion(ret, rfc) {
      const org = await organizacion(rfc, false);
      const k = await llaveOrg(org, ambiente);
      const r = await llamar(k, 'retentions', {method: 'POST', body: JSON.stringify(aRetencionFacturapi(ret))});
      if (!r.ok) throw await falla(r, 'Facturapi rechazó la constancia de retenciones: ');
      const rt = await r.json();
      // El prefijo "ret:" indica que se cancela en /retentions y no en /invoices
      return {id: 'ret:' + rt.id, uuid: rt.uuid || '', fecha: (rt.stamp && rt.stamp.date) || rt.date || '', xml: await xmlCon(k, `retentions/${encodeURIComponent(rt.id)}/xml`)};
    },

    /* ---- Descarga masiva (requiere la e.firma en la organización y el servicio "Descarga masiva CFDI" de Facturapi) ---- */
    async guardarFiel({rfc, cer, key, password, info}) {
      const org = await organizacion(rfc, true, info.nombre);
      const f = new FormData();
      f.append('cer', new Blob([cer], {type: 'application/octet-stream'}), 'fiel.cer');
      f.append('key', new Blob([key], {type: 'application/octet-stream'}), 'fiel.key');
      f.append('password', password);
      const r = await llamar(userKey, `organizations/${encodeURIComponent(org.org_id)}/fiel`, {method: 'PUT', body: f, json: false});
      if (!r.ok) throw await falla(r, 'Facturapi no aceptó la e.firma: ');
    },
    async satListar({rfc, tipo, desde, hasta, page}) {
      // Los CFDI del SAT son reales: se consultan siempre con la llave Live de la organización
      const org = await organizacion(rfc, false), k = await llaveOrg(org, 'produccion');
      const q = new URLSearchParams({issuer_type: tipo === 'recibidos' ? 'receiving' : 'issuing', limit: '100', page: String(page), 'date[gte]': desde + 'T00:00:00.000Z', 'date[lte]': hasta + 'T23:59:59.999Z'});
      if (tipo === 'recibidos') q.set('sat_imported', 'true');
      const r = await llamar(k, 'invoices?' + q, {method: 'GET'});
      if (!r.ok) throw await falla(r, r.status === 402 ? 'Facturapi pide activar la suscripción o el servicio de Descarga masiva: ' : 'Facturapi no entregó la lista: ');
      const j = await r.json();
      const persona = o => o ? {rfc: o.tax_id || '', nombre: o.legal_name || ''} : {rfc: '', nombre: ''};
      return {page: j.page || page, paginas: j.total_pages || 1, total: j.total_results || 0, items: (j.data || []).map(i => ({
        id: i.id, uuid: i.uuid || '', fecha: i.date || i.created_at || '', tipo: i.type, total: i.total, moneda: i.currency || 'MXN', serie: i.series || '', folio: i.folio_number || '',
        estado: i.status === 'canceled' ? 'Cancelado' : 'Vigente', cancelacion: i.cancellation_status || 'none',
        emisor: tipo === 'recibidos' ? persona(i.issuer_info) : {rfc, nombre: ''}, receptor: tipo === 'recibidos' ? {rfc, nombre: ''} : persona(i.customer),
      }))};
    },
    async satXml(rfc, ids) {
      const org = await organizacion(rfc, false), k = await llaveOrg(org, 'produccion');
      const out = [];
      for (const id of ids) {
        const r = await llamar(k, `invoices/${encodeURIComponent(id)}/xml`, {method: 'GET', json: false});
        out.push(r.ok ? {id, xml: await r.text()} : {id, error: 'No disponible (' + r.status + ')'});
      }
      return out;
    },

    async descargar({id, formato, timbre}) {
      const org = await organizacion(timbre.rfc, false);
      const k = await llaveOrg(org, timbre.ambiente || ambiente);
      const ret = id.startsWith('ret:'), base = ret ? 'retentions/' + encodeURIComponent(id.slice(4)) : 'invoices/' + encodeURIComponent(id);
      const acuse = formato.startsWith('acuse_'), fmt = acuse ? formato.slice(6) : formato;
      if (acuse && ret) throw Object.assign(new Error('Facturapi no ofrece acuse de cancelación para constancias de retenciones.'), {publico: true, status: 422});
      const r = await llamar(k, acuse ? `${base}/cancellation_receipt/${fmt}` : `${base}/${fmt}`, {method: 'GET', json: false});
      if (!r.ok) throw await falla(r, acuse ? 'Facturapi no entregó el acuse (¿ya se completó la cancelación?): ' : 'Facturapi no entregó el archivo: ');
      return {bytes: new Uint8Array(await r.arrayBuffer()), mime: fmt === 'pdf' ? 'application/pdf' : 'application/xml'};
    },

    async cancelar({id, motivo, sustituye, timbre}) {
      const org = await organizacion(timbre.rfc, false);
      const k = await llaveOrg(org, timbre.ambiente || ambiente);
      const q = `motive=${motivo}` + (sustituye ? `&substitution=${encodeURIComponent(sustituye)}` : '');
      const ruta = id.startsWith('ret:') ? 'retentions/' + encodeURIComponent(id.slice(4)) : 'invoices/' + encodeURIComponent(id);
      const r = await llamar(k, `${ruta}?${q}`, {method: 'DELETE'});
      if (!r.ok) throw await falla(r, 'Facturapi no pudo cancelar: ');
      const inv = await r.json().catch(() => ({}));
      const pend = inv.cancellation_status === 'pending' || (inv.cancellation && inv.cancellation.status === 'pending');
      return {estado: inv.status === 'canceled' ? 'Cancelado' : pend ? 'Pendiente de aceptación del receptor' : String(inv.status || 'en proceso'), mensaje: pend ? 'El receptor debe aceptar la cancelación en el buzón tributario (tiene 3 días hábiles).' : ''};
    },
  };
}
