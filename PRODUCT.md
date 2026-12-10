# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Dueños de negocio**: pequeñas empresas y personas físicas en México que facturan sus propias ventas y no son expertos en el SAT.
- **Contadores**: despachos que facturan por varios clientes; cambian de emisor (RFC) dentro de la misma cuenta.
- **Transportistas**: empresas que emiten CFDI con complemento Carta Porte por mercancía propia o por ingresos por fletes.
- **Clientes finales**: personas que solicitan su factura en el portal público de autofacturación (`autofactura.html`), sin cuenta en Folia.

## Product Purpose
Folia emite y administra comprobantes fiscales CFDI 4.0 válidos ante el SAT: facturas de ingreso, egreso y traslado, Carta Porte 3.1, complemento de pagos 2.0 y CFDI de retenciones 2.0, timbrados con un PAC (Facturapi; Facturama también soportado). Éxito es emitir sin errores, sin tener que cancelar y sustituir después, y tener a la mano los XML, PDF, acuses y reportes que piden el contador y el SAT.

## Positioning
- **Todo en uno y simple**: facturas, Carta Porte, pagos, retenciones, bóveda de XML (emitidos y recibidos) y reportes en Excel dentro de una sola aplicación.
- **Revisión antes de timbrar**: valida reglas del SAT (catálogos, impuestos, Carta Porte, cancelaciones) y avisa los errores antes de emitir.
- **Ayuda con IA**: arma borradores de factura y las mercancías de Carta Porte a partir de texto libre.

## Operating Context
- Página estática publicada en GitHub Pages; datos en Supabase; funciones de servidor (Supabase Edge Functions) para timbrar con el PAC, IA, mapas y portal.
- Flujo: el usuario da de alta emisores (RFC, régimen, CP), carga su CSD (va solo al PAC) y, para producción, firma la Carta Manifiesto con su e.firma.
- Trabajo diario: capturar una factura, revisarla, timbrarla, descargar XML/PDF, enviar al cliente, registrar cobros y pagos, cancelar con motivo y acuse.
- Se usa en escritorio y en celular (por ejemplo, el transportista en ruta).
- Existe una cuenta de ejemplo («Explorar con datos de ejemplo») que guarda solo en el navegador.

## Capabilities and Constraints
- Un solo `index.html` generado por `src/build.sh` a partir de `src/*.js` y `src/head.html`; no hay framework ni compilación aparte de esa concatenación.
- La CSP del `index.html` lleva el hash SHA-256 del script en línea; cualquier script adicional exige actualizar la CSP. Solo se cargan recursos propios, Supabase, Google Fonts y los dominios permitidos (OSM, Facturapi para el módulo de la Carta Manifiesto).
- Los PDF (factura, Carta Porte, acuse de cancelación) se dibujan en el navegador con un pintor propio de PDF.
- El CSD y la e.firma (.key y contraseña) nunca se guardan en el navegador ni en la base de datos.
- Idioma: español de México; terminología fiscal del SAT (CFDI, RFC, UUID, PUE/PPD, régimen, uso de CFDI).
- Aviso de privacidad en `privacidad.html`. Sin enlazar mientras el uso sea interno; pendiente completar los datos del responsable y la revisión legal.

## Brand Commitments
- El nombre **Folia** (producto «Folia · INCREMENT FACTURACION») se conserva. Colores, tipografía y estilo visual no son compromisos: pueden cambiar.

## Evidence on Hand
- Sin testimonios, clientes, cifras ni precios públicos confirmados: no deben inventarse.
- Investigación comparativa con otros sistemas de facturación en `docs/investigacion.md`.

## Product Principles
1. Evitar el error fiscal antes que corregirlo: revisar y explicar antes de timbrar.
2. Lenguaje claro para quien no es contador; el término técnico del SAT acompaña, no reemplaza.
3. Todo lo necesario en un solo lugar, sin obligar a salir a otro portal.
4. Los datos sensibles (CSD, e.firma) van directo al PAC y se dice así al usuario.
5. Debe funcionar igual de bien en celular que en escritorio.

## Accessibility & Inclusion
- Pendiente de decidir: no hay un estándar de accesibilidad adoptado (por ejemplo, WCAG 2.2 AA). Mientras no se decida, no se afirma conformidad con ninguno.
