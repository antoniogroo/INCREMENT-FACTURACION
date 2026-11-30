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

## Siguientes mejoras sugeridas (por impacto)

1. **Facturas recurrentes** (rentas, igualas, mensualidades): plantilla + frecuencia + aviso en Inicio el día que toca.
2. **Recordatorios de cobro**: en Inicio, lista de facturas PPD vencidas según los días de crédito del cliente (el dato ya existe en Clientes) y un botón para copiar un mensaje de cobro.
3. **Enviar por correo o WhatsApp** el PDF y el XML desde el comprobante (enlaces `mailto:` y `wa.me` con el texto listo).
4. **Validar el RFC del cliente** contra la lista de contribuyentes del SAT (necesita un servicio del PAC o del servidor).
5. **Asistente que actúa**: que la IA pueda llenar un borrador a partir de un texto ("factura a Xenon 3 horas de consultoría a 1,200").
6. **Portal de autofacturación** para que los clientes de mostrador o de tienda en línea generen su propia factura.

## Fuentes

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
