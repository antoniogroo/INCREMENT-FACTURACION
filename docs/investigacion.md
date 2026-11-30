# Investigación: otros programas de facturación

Revisión de cómo trabajan otros programas de facturación (México y fuera) para quedarnos con lo que funciona.
Fuentes: sitios y blogs de los propios proveedores y reseñas de terceros (noviembre 2026), así que tómalo como orientación y no como una comparativa independiente.

## Qué hacen bien los demás

| Programa | Punto fuerte | ¿Lo tiene Folia? |
|---|---|---|
| **Alegra** (MX) | Asistente con IA que responde en lenguaje natural sobre facturas, gastos y reportes (solo lectura). También permite facturar desde WhatsApp. | **Sí, desde ahora:** botón *Ayuda* con IA. WhatsApp: no. |
| **Facturama** (MX) | Catálogos de clientes y productos para facturar más rápido; importación de clientes desde Excel; validador de RFC; facturación masiva; portal de autofacturación para tiendas en línea. | Clientes, productos y masiva: sí. Validar el RFC contra la lista del SAT y la autofacturación: no. |
| **CONTPAQi** (MX) | Fuerte en lo contable: DIOT, contabilidad electrónica, pólizas, administración de XML. | Parcial: pólizas en la carga masiva y administración de XML. |
| **FreshBooks** | Facturas recurrentes; recordatorios automáticos de cobro antes y después del vencimiento; duplicar factura en un clic; portal del cliente. | Duplicar: sí. Recurrentes, recordatorios por correo y portal: no. |
| **Holded** | Cada factura recurrente con su propio calendario; marca vencidas automáticamente; portal donde el cliente ve, descarga y paga. | No. |
| **Zoho Invoice** | Recurrentes fáciles de configurar; recordatorios de pagos próximos y vencidos. | Solo el aviso del complemento de pago en Inicio. |

## Principios de uso que se repiten

1. **Lo esencial a la vista:** crear, enviar y dar seguimiento a facturas, con lo demás agrupado aparte. → Aplicado: menú corto y **Más opciones**.
2. **Facturar sin capacitación:** lenguaje del negocio, no del SAT. → Folia ya tenía accesos como "Vendí y ya me pagaron"; ahora se muestran primero los cuatro más comunes.
3. **Diseño limpio y legible**, también en el celular. → Aplicado: estilo minimalista, modo oscuro y chat a pantalla completa en el teléfono.
4. **Cobrar es parte de facturar:** recordatorios y pagos en línea aceleran el cobro.
5. **Elegir un programa por cómo maneja cancelaciones y complementos de pago**, no solo por generar XML y PDF. → Es un punto fuerte de Folia (plazos de cancelación, motivos y complemento con saldos).

## Hecho en esta versión

- Chat de ayuda con IA (Claude) con tres modos: servidor propio, claude.ai o ayuda sin conexión.
- Enlace del editor que explica en palabras simples los "datos por corregir".
- Menú simplificado y accesos directos reducidos en Inicio.
- Estilo minimalista: paleta neutra, una sola tipografía (Inter) y menos bordes.

## Mejoras de la segunda versión (hechas)

1. **Facturas recurrentes** con frecuencia y aviso en Inicio.
2. **Recordatorios de cobro**: sección *Cobros vencidos* según los días de crédito del cliente.
3. **Enviar por correo o WhatsApp** desde cada comprobante, con el texto listo.
4. **Validación del RFC**: dígito verificador y gancho para consultar al SAT/PAC.
5. **Borrador desde texto**: con IA (salida estructurada) o lector local.
6. **Portal de autofacturación** (`autofactura.html` + servidor).

## Ideas para después

- Adjuntar PDF y XML automáticamente al enviar (necesita un servidor de correo o la API de WhatsApp Business).
- Consulta real a la lista de contribuyentes del SAT a través del PAC con el que timbres.
- Pagos en línea desde el portal (Stripe, Mercado Pago, Conekta).

## Tercera revisión: cómo capturan conceptos e impuestos otros sistemas

### Cómo lo hacen

| Sistema | Cómo se capturan los impuestos | Lo que tomamos |
|---|---|---|
| **CONTPAQi Factura electrónica** | Los porcentajes se definen al crear la empresa (*Redefinir empresa → Impuestos*) y se pueden ajustar **por servicio o por cliente**. Al capturar la factura se ve el desglose por partida y el total. Permite capturar precios con IVA incluido. | Los impuestos se deciden por concepto, no para toda la factura, y el desglose se ve por partida. |
| **Aspel FACTURE / SAE** | Usa **esquemas de impuestos**: se crea un esquema (p. ej. honorarios con retenciones) y se asigna al producto o al cliente. Al capturar partidas, el producto trae su esquema. | La sugerencia parte de la **clave del producto** y del **cliente**. |
| **Tesk** (ERP en la nube) | Factura CFDI 4.0, facturas recurrentes, cotización → factura, CFDI de retenciones, cálculo de ISR/IVA y DIOT. No se encontraron reseñas independientes de usuarios. | Facturas recurrentes (ya hechas en la versión anterior). |
| **Facturama / Alegra** | Portal sencillo con catálogos de clientes y productos. Una opinión de usuario señala que Facturama no separa productos exentos y gravados dentro de un mismo kit. | Cada concepto lleva su propio IVA (0 %, 16 % o exento) en la misma factura. |

### Qué opinan los usuarios

- **CONTPAQi:** es el que todos los contadores conocen y el más completo, pero se le critica la curva de aprendizaje, el soporte y las actualizaciones que interrumpen la operación.
- **Aspel:** robusto, pero con una interfaz que se percibe como anticuada; solo funciona en Windows.
- **Alegra:** el más amigable según los comparativos; se le piden más tutoriales para funciones avanzadas.
- **Facturama:** sencillo para timbrar; algunos contadores mencionan una curva de aprendizaje en su portal.
- **Lo que valoran los contadores:** buscar por fecha, RFC, tipo, estatus, UUID o monto; ver el desglose de impuestos; controlar cancelaciones; exportar reportes.
- **Errores que más rechaza el SAT:** datos del receptor (nombre, CP, régimen), RFC genérico mal usado, **ObjetoImp que no coincide con los impuestos** (CFDI40170), uso de CFDI incompatible con el régimen y complementos de pago.

### Cambios aplicados en esta versión

1. **Impuestos en dos pasos.** Primero se capturan los conceptos (clave, descripción, cantidad y precio); después el sistema sugiere ObjetoImp, IVA y retenciones **de cada concepto** y explica por qué, con el artículo de ley:
   - por la **clave SAT**: tasa 0 % (alimentos, medicinas, libros), exento (casa habitación, enseñanza con RVOE, servicios médicos de persona física), retención de 4 % en fletes y de 6 % en personal puesto a disposición;
   - por la **actividad del emisor**: honorarios (612) y arrendamiento (606) a persona moral con 10 % de ISR y 2/3 de IVA; RESICO (626) con 1.25 % de ISR; región fronteriza con 8 %;
   - por el **contexto**: exportación, cliente extranjero, factura global y la situación habitual guardada en Clientes.
   Si no se acepta, el usuario captura manualmente cada traslado y retención; un concepto con ObjetoImp 02 sin impuestos no se puede emitir.
2. **Factura global:** el campo de mes solo ofrece lo que corresponde a la periodicidad (01–12, o 13–18 si es bimestral) y la periodicidad bimestral solo aparece para el régimen 621.
3. **Catálogos del SAT de solo lectura:** se quitaron las cargas de catálogos; se pueden buscar y descargar en CSV.
4. **Formato para contadores:** tema claro de alto contraste, tablas compactas con importes alineados, fechas dd/mm/aaaa, estados con un punto de color, y en Comprobantes: Serie-Folio, fecha, UUID, RFC, razón social, método/forma, subtotal, IVA, retenciones, total y totales del filtro.

## Servicios de mapas para la distancia de Carta Porte

| Servicio | Cómo funciona | Costo y límites | Uso en Folia |
|---|---|---|---|
| **Google Routes API** (`computeRoutes`) | Recibe direcciones de texto y devuelve la distancia de cada tramo. Sustituye a las APIs Directions y Distance Matrix, que ya no reciben funciones nuevas. | Pago por uso, por cada 1,000 solicitudes (nivel Essentials desde unos 5 USD). La clave debe quedarse en el servidor. | Endpoint `/mapas/ruta` cuando existe `GOOGLE_MAPS_API_KEY`. |
| **OSRM** (OpenStreetMap) | Calcula rutas entre coordenadas. | El servidor público es de demostración: sin garantías, uso moderado, con atribución. Para producción conviene montar uno propio. | Ruta cuando no hay Google. |
| **Nominatim** (OpenStreetMap) | Convierte CP, calle y municipio en coordenadas. | Capacidad limitada: máximo 1 consulta por segundo, guardar en caché y no usarlo de forma masiva. | Ubicación de cada punto, con caché. |
| **OpenRouteService / Mapbox** | Alternativas con clave; OpenRouteService tiene perfil para vehículos pesados. | Planes gratuitos con límites y planes de pago. | No integrados; se pueden agregar en `/mapas/ruta`. |

Según el SAT, `DistanciaRecorrida` es la distancia en km desde el punto anterior hasta cada destino, y `TotalDistRec` es la suma de todas. Folia calcula ambas y deja que el usuario las corrija.

Fuentes: [Google Routes API: uso y facturación](https://developers.google.com/maps/documentation/routes/usage-and-billing?authuser=2) · [Precios de Google Maps Platform](https://developers.google.com/maps/billing/pricing) · [Política de uso de OSRM](https://github.com/Project-OSRM/osrm-backend/wiki/API%20Usage%20Policy) · [Política de uso de Nominatim](https://operations.osmfoundation.org/policies/nominatim/) · [SAT: Carta Porte](https://www.sat.gob.mx/minisitio/CartaPorte/documentos/04CartaPorte.pdf) · [Facturama: Carta Porte](https://facturama.mx/docs/es/complementos/carta-porte)

## Leer el PDF de una factura y estimar el peso sin IA

**Lectura del PDF.** `pdf.js` entrega cada texto con su posición, no una tabla. La práctica habitual es agrupar los textos en renglones por su coordenada vertical (con tolerancia), ordenarlos de izquierda a derecha y asignar columnas según las posiciones del encabezado. Folia hace eso y además valida cantidad × precio = importe. Límites: cada sistema acomoda la tabla distinto, y un PDF escaneado no tiene texto (necesitaría OCR o IA).

**Peso estimado.** `PesoEnKg` es obligatorio, pero ni el SAT ni las guías definen cómo estimarlo; el peso real sale de la remisión, la lista de empaque o la báscula. Opciones evaluadas:

| Método | Precisión | Uso en Folia |
|---|---|---|
| Unidad de peso de la factura (KGM, TNE…) | Exacto | Sí |
| Volumen × densidad (gasolina 0.72–0.78, diésel 0.82–0.85 kg/L a 15 °C) | Buena para líquidos | Sí, por palabras clave |
| Peso o volumen escrito en la descripción | Buena si el texto lo trae | Sí |
| Peso por unidad guardado en el catálogo propio | Tan buena como el dato | Sí (campo nuevo en Productos) |
| Lo aprendido de Carta Portes ya emitidas | Buena en cargas repetidas | Sí, por clave y unidad |
| Peso total impreso en la factura o remisión | Total exacto, reparto estimado | Sí, reparto por valor |
| Bases de productos por código de barras (Open Food Facts) | Solo alimentos de consumo; el peso es texto libre | No integrado |
| Peso volumétrico de paqueterías | Sirve para cobrar fletes, no para PesoEnKg | No |
| IA | Variable; siempre marcada como estimada | Solo para lo que falte |

Fuentes: [pdf.js: extracción de tablas por coordenadas](https://dev.to/bonzai2carn/the-three-tier-pdf-extraction-model-demystifying-pdfjs-52bc) · [pdf.js-extract](https://www.npmjs.com/package/pdf.js-extract) · [pdftables-ts](https://github.com/stevendecock/pdftables-ts) · [Guía FEP: PesoEnKg](https://fep.mx/descargables/complemento_carta_porte.pdf) · [Densidades de combustibles](https://orlenlietuva.lt/EN/FAQ/Pages/Oil-and-oil-products-are-measured.aspx) · [Densidad del diésel](https://learnmetrics.com/?p=24305) · [Open Food Facts: producto por código de barras](https://openfoodfacts.github.io/openfoodfacts-documentation/docs/Product-Opener/v3/products/get-product-by-barcode) · [DHL: peso cobrable](https://www.dhl.com/mx-es/home/global-forwarding/centro-de-capacitacion-en-transporte-de-mercancias/calcular-pesos-cobrables.html)

## PAC para timbrar y resguardo del CSD

Detalle en [facturacion-real.md](facturacion-real.md) y [seguridad.md](seguridad.md). En resumen, los sistemas en la nube guardan el CSD en la **bóveda del PAC** (Facturama, Facturapi, `sign_stamp` de Finkok) o **sellan ellos mismos** guardando la llave (ERP de escritorio, `stamp` de Finkok y SW). Folia usa la bóveda de Facturama (API Multiemisor): es la opción de menor costo a bajo volumen, maneja varios RFC y tiene sandbox con CSD de prueba.

Fuentes: [Facturapi: precios](https://www.facturapi.io/pricing) · [Facturama: API](https://facturama.mx/api-facturacion-electronica) · [Facturama: planes de folios](https://facturama.mx/planes-facturacion) · [SW sapien: 7 pasos de integración](https://sw.com.mx/blog/integraciones/7-pasos-para-el-proceso-de-integracion-de-timbrado-de-cfdi-con-sw-sapien) · [Observatorio CFDI: SW sapien](https://observatoriocfdi.com/pacs/sw-sapien-smartweb) · [Finkok: preguntas frecuentes](https://support.finkok.com/support/solutions/articles/31000156766-preguntas-de-uso-frecuente-faq-) · [Mejores APIs de facturación 2026](https://fotofacturas.ai/blog/mejores-apis-de-facturacion-en-mexico/)

## Fuentes

Tercera revisión:
- [CONTPAQi: configuración de impuestos y retenciones](https://conocimiento.blob.core.windows.net/conocimiento/2017/Comerciales/CambiosFiscales/Factura/configuracion_de_impuestos_y_retenciones.html) · [Manual elemental Factura Electrónica](http://gc.contpaqi.com/CAPACITACION/FACTURA_ELECTRONICA/Elemental_FACTURA_ELECTRONICA/files/assets/basic-html/page38.html)
- [Aspel SAE: parametrizar impuestos](https://saeportaldeclientes.aspel.com.mx/wp-content/uploads/2023/06/S100.-Parametrizando_correctamente_impuestos.pdf) · [Recibo de honorarios](https://saeportaldeclientes.aspel.com.mx/wp-content/uploads/2023/06/S013_Como-emitir-un-recibo-de-honorarios-en-Aspel-SAE-80.pdf) · [Factura global](https://saeportaldeclientes.aspel.com.mx/wp-content/uploads/2023/06/S002_Factura-global-notas-venta-aspel-SAE80CFDI40.pdf)
- [Tesk: impuestos](https://tesk.mx/funcionalidades/impuestos) · [Tesk: facturación](https://tesk.mx/blog/automatiza-tu-facturacion-con-un-sistema-administrativo)
- [Comparativa CONTPAQi, Alegra y Tesio](https://tesio.com.mx/blog/mejor-software-contable-ia-mexico-2026/) · [Alegra vs Facturama](https://programascontabilidad.com/comparativas-de-software/facturacion-en-mexico-alegra-facturama/) · [Guía de software: CONTPAQi](https://www.guiadesoftware.com/software/contpaqi) · [Facturama en Shopify](https://apps.shopify.com/facturama)
- [Edifact: qué debe tener un software para contadores](https://www.edifact.com.mx/blog/?p=12702) · [Facturama: factura global](https://facturama.mx/docs/es/cfdi40/factura-global)
- [Retención de IVA 2026](https://siemprealdia.co/mexico/fiscal/retencion-de-iva/) · [Retención de ISR en RESICO](https://siemprealdia.co/mexico/fiscal/retencion-del-isr-en-el-resico/) · [Alegra: retenciones de ISR e IVA](https://blog.alegra.com/mexico/retenciones-isr-iva/)
- [Errores comunes CFDI 4.0](https://siemprealdia.co/mexico/fiscal/errores-comunes-al-facturar-electronicamente/) · [Error CFDI40170](https://www.satfacil.com.mx/errores-sat/cfdi40170) · [Facturama: 10 errores en el CFDI 4.0](https://facturama.mx/blog/10-errores-en-el-llenado-del-cfdi-4-0/)

Revisiones anteriores:

- [Alegra: Alegra vs CONTPAQi](https://blog.alegra.com/mexico/alegra-vs-contpaqi/)
- [Alegra: mejor software para empresas en México](https://blog.alegra.com/mexico/mejor-software-para-empresas-en-mexico/)
- [Alegra: qué es el CFDI 4.0](https://blog.alegra.com/mexico/que-es-cfdi-4-0/)
- [Facturama: facturación](https://facturama.mx/facturacion) · [facturación masiva](https://facturama.mx/facturacion-masiva) · [tiendas](https://facturama.mx/sectores/tiendas) · [facturación 4.0](https://facturama.mx/blog/lista-la-facturacion-4-0-en-facturama/)
- [Edifact: comparativa de software de facturación en México](https://www.edifact.com.mx/blog/mejor-software-de-facturacion-electronica-en-mexico-comparativa-para-elegir-la-opcion-correcta/)
- [FreshBooks: consejos de facturación avanzada](https://www.freshbooks.com/hub/invoicing/advanced-invoicing-tips) · [software de gestión de facturas](https://freshbooks.com/hub/invoicing/invoice-management-software)
- [Holded: facturas recurrentes](https://www.holded.com/invoicing-software/recurring-invoices) · [software de facturación](https://www.holded.com/en-us/invoicing-software)
- [Fit Small Business: reseña de Zoho Invoice](https://fitsmallbusiness.com/zoho-invoice-review/)
- [Capterra: Holded vs Zoho Invoice](https://www.capterra.com/compare/153384-163114/Holded-vs-Zoho-Invoice)
- [Zintego: errores de UX en software de facturación](https://www.zintego.com/blog/?p=4619)
- [Harvest: software de facturación sencillo](https://www.getharvest.com/time-tracking/simple-invoicing-software)
- [Adobe: consejos para facturar fácil](https://www.adobe.com/sign/hub/how-to/four-tips-for-easy-invoicing.html)
