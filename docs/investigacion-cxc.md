# Cuentas por cobrar y reportes de CFDI: cómo prefieren ver la información

Investigación de diciembre de 2026 para los reportes de Cobros y la exportación de Comprobantes (`src/cxc.js`).

## 1. Directores financieros de empresas multinacionales

**Antigüedad por fecha de vencimiento, no por fecha de factura.** Los términos de crédito (neto 30, neto 15) cambian cuándo una factura está realmente atrasada. Los rangos estándar son: al corriente, 1-30, 31-60, 61-90 y más de 90 días. Muchas empresas abren también 91-120 y más de 120 para apartar lo que probablemente no se cobre.

**Tres niveles de lectura.**
1. Un resumen ejecutivo con pocos indicadores:
   - saldo total
   - saldo vencido y su porcentaje
   - DSO (días de venta pendientes de cobro)
   - atraso promedio
   - concentración en los principales clientes
2. La antigüedad por cliente, ordenada por saldo, para decidir a quién llamar.
3. El detalle por factura, para conciliar y para la cobranza diaria.

**Varias monedas sin mezclarlas.** Cada saldo se muestra en su moneda y también en la moneda de reporte (aquí MXN), con el tipo de cambio que se usó.

**Indicadores más citados.** DSO, costo de la operación de cobranza y precisión del pronóstico de caja. El DSO se revisa junto con la antigüedad, porque una tendencia al alza es la primera señal de deterioro. La concentración (por ejemplo, el porcentaje en los 5 clientes principales) mide el riesgo de crédito.

**Frecuencia y conciliación.** El reporte se corre cada semana, no solo al cierre de mes. Su total debe cuadrar con la cuenta de clientes del balance. También sirve para pronosticar la cobranza de 30 y 60 días.

**Acción según el rango.**
- 1-30 días: recordatorio automático.
- 31-60 días: contacto personal.
- Más de 60 días: plan de pagos, revisar si se sigue dando crédito y crear una estimación de cuentas incobrables.

## 2. Contadores y empresarios en México: CFDI con todos sus encabezados

- **Una fila por CFDI con los encabezados del XML:**
  - serie, folio, UUID
  - fechas de emisión y de timbrado
  - RFC, nombre y régimen del emisor y del receptor
  - CP del receptor y uso del CFDI
  - método y forma de pago, condiciones de pago, exportación
  - moneda y tipo de cambio
  - subtotal, descuento, IVA, IEPS, retenciones, total y total en MXN
  - estatus y estatus en el SAT, CFDI relacionados
  - RFC del PAC y número de certificado

  Esto replica la "metadata" del SAT (UUID, RFCs, fechas, monto, efecto, estatus), más los importes que necesitan para la DIOT y el IVA.
- **Una hoja aparte de conceptos (una fila por producto o servicio)** ligada a su factura por el UUID:
  - clave del producto o servicio, con su nombre en el catálogo
  - número de identificación y descripción
  - cantidad, clave y nombre de la unidad
  - valor unitario, importe y descuento
  - objeto de impuesto
  - impuestos de cada concepto
- **Complementos de pago aparte**, con la parcialidad, el saldo anterior, el importe pagado y el saldo insoluto. Así se cuadran las facturas PPD y el IVA de flujo.
- **Formato que se pueda trabajar en Excel:**
  - números reales, no texto, con separador de miles
  - fechas ordenables
  - encabezado fijo y autofiltro
  - serie y folio como texto, para no perder ceros
  - una hoja con los criterios del reporte

## 3. Qué se implementó

**Cobros → «Reporte de cuentas por cobrar».** Se elige una fecha de corte y las facturas que entran: las de la tabla filtrada, todas las que tienen saldo o todas las PPD. El reporte sale en Excel o en CSV, con estas hojas:
- Resumen: indicadores, antigüedad y saldos por moneda.
- Antigüedad por cliente.
- Facturas por cobrar: 50 columnas con todos los encabezados del CFDI, vencimiento, días vencidos, pagado, notas y saldo.
- Conceptos: cada concepto con su factura, su rango de antigüedad y el saldo pendiente proporcional.
- Pagos recibidos.
- Criterios.

El saldo se reconstruye a la fecha de corte: al saldo de hoy se suman los cobros posteriores al corte.

**Cobros → «Estado de cuenta del cliente elegido».** Es el mismo libro, con todas las facturas PPD de un solo RFC.

**Comprobantes → «Exportar a Excel».** Usa los filtros de la pantalla y genera tres hojas: comprobantes con 46 encabezados, conceptos y complementos de pago.

**Conceptos aunque la factura no los traiga en la captura.** Se leen del XML timbrado de cada factura, lo que incluye las facturas importadas de XML. Solo si el XML no se puede leer se usa la captura; la columna «Fuente» dice de dónde salió cada concepto. La columna Conceptos de la tabla de Cobros también usa el XML.

## Fuentes

- [5 essential metrics to master accounts receivable performance (Esker)](https://www.esker.com/en-gb/blog/order-cash/5-essential-metrics-master-accounts-receivable-performance/)
- [International A/R challenges and success metrics (Flywire)](https://www.flywire.com/resources/international-a-r-challenges-and-success-metrics)
- [Accounts receivable aging report: 30-60-90 day buckets (Beancount)](https://beancount.io/es/blog/2026/07/17/accounts-receivable-aging-report-30-60-90-day-buckets-guide)
- [13 A/R KPIs every finance exec must track (HighRadius)](https://www.highradius.com/resources/?p=167216)
- [The top accounts receivable KPIs (insightsoftware)](https://www.insightsoftware.com/blog/the-top-accounts-receivable-kpis-you-should-be-tracking/)
- [Usar XML en Excel para obtener reportes (El Conta)](https://elconta.mx/usar-xml-excel-obtener-reportes/)
- [Lector de metadata del SAT en Excel (ContadorMx)](https://contadormx.com/2018/12/10/descargar-el-lector-de-metadata-del-sat-en-excel-gratis/)
