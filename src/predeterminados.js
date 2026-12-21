/* ============ DATOS PREDETERMINADOS DE LA FACTURA ============
   En Configuración → Preferencias cada empresa (emisor) elige con qué datos empieza una factura nueva: moneda, método y
   forma de pago, uso del CFDI, exportación, lugar de expedición, condiciones de pago y unidad de medida de los conceptos.
   Se guardan en el registro del emisor (em.predet), así cada empresa tiene los suyos.
   Reglas que se respetan:
     · Método PPD siempre lleva forma de pago 99; con PUE la forma 99 no se permite.
     · Egresos: siguen con PUE, uso G02 y sin forma 99. Traslados: siguen con uso S01 y los datos del propio emisor.
     · Un cliente con uso del CFDI guardado o con días de crédito sigue ganando sobre el predeterminado. */

const PREDET_BASE = {moneda: 'MXN', metodoPago: 'PUE', formaPago: '03', uso: 'G03', exportacion: '01', lugarExp: '', condiciones: '', unidad: 'E48'};
const predetDe = em => Object.assign({}, PREDET_BASE, (em && em.predet) || {});
const enCat = (list, v) => list.some(x => x[0] === v);
function predetNormal(p) {
  const o = Object.assign({}, PREDET_BASE, p);
  if (!enCat(CAT.moneda, o.moneda)) o.moneda = PREDET_BASE.moneda;
  if (!enCat(CAT.metodoPago, o.metodoPago)) o.metodoPago = PREDET_BASE.metodoPago;
  if (!enCat(CAT.formaPago, o.formaPago)) o.formaPago = PREDET_BASE.formaPago;
  if (!enCat(CAT.uso, o.uso)) o.uso = PREDET_BASE.uso;
  if (!enCat(CAT.exportacion, o.exportacion)) o.exportacion = PREDET_BASE.exportacion;
  if (!enCat(CAT.unidad, o.unidad)) o.unidad = PREDET_BASE.unidad;
  if (o.metodoPago === 'PPD') o.formaPago = '99';
  else if (o.formaPago === '99') o.formaPago = PREDET_BASE.formaPago;
  o.lugarExp = /^\d{5}$/.test(String(o.lugarExp || '').trim()) ? String(o.lugarExp).trim() : '';
  o.condiciones = String(o.condiciones || '').trim().slice(0, 1000);
  return o;
}
const usoPredet = () => predetDe(EM()).uso;

/* ---- Aplicar a cada factura nueva ---- */
const _newConceptoPred = newConcepto;
newConcepto = function (p) { const c = _newConceptoPred(p); const em = EM(); if (!p && em && em.predet) c.unidad = predetDe(em).unidad; return c; };

const _newDraftPred = newDraft;
newDraft = function (tipo, o = {}) {
  const d = _newDraftPred(tipo, o), em = EM();
  if (!em || !em.predet) return d;
  const p = predetDe(em);
  if (p.lugarExp) { d.lugarExp = p.lugarExp; if (d.cp && d.cp.ubic && d.cp.ubic[0] && d.cp.ubic[0].cp === em.cp) d.cp.ubic[0].cp = p.lugarExp; }
  d.exportacion = p.exportacion;
  if (d.tipo === 'T') return d;
  d.moneda = p.moneda;
  d.condiciones = p.condiciones;
  if (d.tipo === 'E') { if (p.formaPago !== '99') d.formaPago = p.formaPago; return d; }
  Object.assign(d, {metodoPago: p.metodoPago, formaPago: p.formaPago});
  if (!d.receptor.rfc) d.receptor.uso = p.uso;
  return d;
};

/* Al regresar de Traslado o Egreso a Ingreso, el uso vuelve al predeterminado de la empresa */
const _setTipoPred = setTipo;
setTipo = function (d, tipo) {
  _setTipoPred(d, tipo);
  const em = EM();
  if (tipo === 'I' && em && em.predet && !d.receptor.rfc && ['G03', 'G02', 'S01'].includes(d.receptor.uso)) d.receptor.uso = usoPredet();
};

/* Cliente sin uso del CFDI guardado: se usa el predeterminado de la empresa en lugar de G03 */
const _pickClientePred = A2.pickCliente;
A2.pickCliente = el => {
  const c = S.clientes.find(x => x.id === el.value);
  _pickClientePred(el);
  if (c && !c.uso && S.draft && S.draft.tipo === 'I') { S.draft.receptor.uso = usoPredet(); render(); }
};

/* ---- Sección en Configuración → Preferencias ---- */
function predetHTML() {
  const em = EM();
  if (!em) return `<section class="card cfgcard"><h2>Datos predeterminados de la factura</h2><div class="alert info"><span>Primero agrega una empresa en Perfil fiscal: los datos predeterminados son de cada empresa.</span></div></section>`;
  const p = predetDe(em), ppd = p.metodoPago === 'PPD';
  const formas = ppd ? CAT.formaPago.filter(x => x[0] === '99') : CAT.formaPago.filter(x => x[0] !== '99');
  const usos = CAT.uso.filter(u => !['CP01', 'CN01'].includes(u[0]));
  const s = (id, list, v, extra = '') => `<select id="pd_${id}" name="${id}" ${extra}>${opts(list, v)}</select>`;
  const varias = S.emisores.length > 1;
  return `<section class="card cfgcard" id="predet"><h2>Datos predeterminados de la factura</h2>
    <p class="muted small">Con estos datos empieza cada factura nueva de <b>${esc(em.nombre)}</b> (<span class="mono">${esc(em.rfc)}</span>). Siempre puedes cambiarlos en la factura antes de timbrar.${varias ? ' Cada empresa tiene los suyos: para otra empresa, cámbiala en el selector «Emisor» del menú y vuelve aquí.' : ''}</p>
    <form class="cfgform" data-predet="1">
      <div class="grid3">
        <div class="fld"><label for="pd_moneda">Moneda</label>${s('moneda', CAT.moneda, p.moneda)}</div>
        <div class="fld"><label for="pd_metodoPago">Método de pago</label>${s('metodoPago', CAT.metodoPago, p.metodoPago, 'data-a2="predetMetodo"')}</div>
        <div class="fld"><label for="pd_formaPago">Forma de pago</label>${s('formaPago', formas, p.formaPago)}${ppd ? '<small class="muted">Con PPD la forma de pago siempre es 99 · Por definir.</small>' : ''}</div>
        <div class="fld"><label for="pd_uso">Uso del CFDI</label>${s('uso', usos, p.uso)}<small class="muted">Si el cliente tiene su propio uso guardado, se usa el del cliente.</small></div>
        <div class="fld"><label for="pd_exportacion">Exportación</label>${s('exportacion', CAT.exportacion, p.exportacion)}</div>
        <div class="fld"><label for="pd_lugarExp">Lugar de expedición (CP)</label><input id="pd_lugarExp" name="lugarExp" inputmode="numeric" maxlength="5" pattern="\\d{5}" value="${esc(p.lugarExp)}" placeholder="${esc(em.cp || '')}"><small class="muted">Vacío = el CP de tu domicilio fiscal${em.cp ? ` (${esc(em.cp)})` : ''}.</small></div>
        <div class="fld"><label for="pd_unidad">Unidad de medida de los conceptos</label>${s('unidad', CAT.unidad, p.unidad)}<small class="muted">Los productos guardados usan su propia unidad.</small></div>
        <div class="fld span2"><label for="pd_condiciones">Condiciones de pago</label><input id="pd_condiciones" name="condiciones" maxlength="1000" value="${esc(p.condiciones)}" placeholder="Ejemplo: Contado"></div>
      </div>
      <p class="muted small">La serie predeterminada de cada tipo de comprobante se elige en <button type="button" class="link" data-a="go" data-v="series">Series y folios</button>.</p>
      <div class="row wrap"><button class="btn">Guardar datos predeterminados</button>${em.predet ? '<button type="button" class="btn ghost" data-a="predetRestablecer">Volver a los valores de fábrica</button>' : ''}</div>
    </form></section>`;
}
CFG_EXTRA.preferencias.push(predetHTML);

/* Método de pago: la lista de formas se ajusta en el momento (PPD → solo 99) */
A2.predetMetodo = el => {
  const f = $('#pd_formaPago'); if (!f) return;
  const ppd = el.value === 'PPD', antes = f.value;
  const formas = ppd ? CAT.formaPago.filter(x => x[0] === '99') : CAT.formaPago.filter(x => x[0] !== '99');
  f.innerHTML = opts(formas, ppd ? '99' : (antes === '99' ? PREDET_BASE.formaPago : antes));
};
A.predetRestablecer = async () => {
  const em = EM(); if (!em) return;
  if (!confirm('¿Volver a los valores de fábrica? Las facturas nuevas empezarán con MXN, PUE, transferencia (03) y uso G03.')) return;
  delete em.predet; await saveRec('emisor', em); render(); toast('Se restablecieron los datos predeterminados.', 'ok');
};
async function predetGuardar(f) {
  const em = EM(); if (!em) return;
  const lugar = f.lugarExp.value.trim();
  if (lugar && !/^\d{5}$/.test(lugar)) return toast('El lugar de expedición debe ser un código postal de 5 dígitos.', 'bad');
  const p = predetNormal({moneda: f.moneda.value, metodoPago: f.metodoPago.value, formaPago: f.formaPago.value, uso: f.uso.value, exportacion: f.exportacion.value, lugarExp: lugar, condiciones: f.condiciones.value, unidad: f.unidad.value});
  em.predet = p; await saveRec('emisor', em);
  render(); toast(`Datos predeterminados guardados para ${em.nombre}.`, 'ok');
}
document.addEventListener('submit', e => { const f = e.target.closest && e.target.closest('form[data-predet]'); if (!f) return; e.preventDefault(); predetGuardar(f); });
