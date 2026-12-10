# Seguridad de Folia: evaluación de riesgos y controles

Revisión hecha al habilitar el timbrado real con el CSD del contribuyente. El activo más sensible es el **certificado de sello digital (CSD)**: con el `.key` y su contraseña cualquiera podría emitir facturas a nombre del contribuyente.

## Cómo resuelven otros sistemas el resguardo del CSD

| Modelo | Quién lo usa | Riesgo |
|---|---|---|
| **Bóveda del PAC**: el CSD se carga una vez al PAC y él sella y timbra | Facturama (API Multiemisor, `api-lite/csds`), Facturapi (organizaciones), Finkok (`sign_stamp` con CSD en su panel) | El sistema no guarda la llave; la responsabilidad recae en el PAC, que es una entidad autorizada y supervisada por el SAT. |
| **Sellado propio**: el sistema guarda la llave y sella el XML; el PAC solo timbra | Finkok `stamp`, SW `stamp`, la mayoría de ERP de escritorio (CONTPAQi, Aspel) | El sistema guarda la llave privada. En escritorio queda en la PC del usuario; en la nube exige cifrado con llaves administradas (KMS), auditoría y controles estrictos. |

La librería `phpcfdi/finkok` decidió **no** implementar `sign_stamp` porque implica enviar la llave privada y la contraseña. Es el mismo dilema: o la guarda el PAC o la guardas tú. **Folia usa la bóveda del PAC.** Así la llave nunca queda en el navegador ni en la base de datos de Folia.

## Riesgos y controles

| # | Riesgo | Control en Folia | Estado |
|---|---|---|---|
| 1 | **Robo o uso indebido del CSD** | El `.cer`, el `.key` y la contraseña viajan una sola vez por HTTPS a la función `pac`, que los entrega a la bóveda del PAC. No se guardan en el navegador, en el borrador automático, en la base ni en los registros. Los campos se vacían al terminar. | Hecho |
| 2 | **Un usuario timbra con el CSD de otro** (todos los CSD están en la misma cuenta del PAC) | La función solo timbra con un RFC cuyo CSD cargó ese mismo usuario (tabla `folia_csd`, que solo escribe la función). Solo se puede cancelar lo que el mismo usuario timbró (`folia_timbres`). | Hecho |
| 3 | **Credenciales del PAC expuestas** | Viven solo como secretos de la función en Supabase y nunca llegan al navegador. La clave `anon` es pública por diseño; la `service_role` solo la usa la función. Con Facturapi, la llave Live de cada organización se guarda cifrada (AES-GCM, secreto `FOLIA_CIFRADO`) en `folia_pac_orgs`, una tabla sin acceso desde el navegador; la de pruebas no se guarda. | Hecho |
| 4 | **XSS** (código inyectado que robe la sesión o la contraseña del CSD) | Todo texto se escapa al pintarse y no hay manejadores en línea ni `eval`. La **CSP** solo permite el script de la página (por su huella SHA-256) y archivos propios, y las conexiones quedan limitadas a Supabase y OpenStreetMap. | Hecho |
| 5 | **Cadena de suministro** (una CDN comprometida que sirva código malicioso) | supabase-js, pdf.js y qrcode-generator van incluidos en `vendor/`, con versión fija. La página ya no carga código de terceros. | Hecho |
| 6 | **Clickjacking** (incrustar la página en un marco oculto) | Protección en el script; GitHub Pages no permite la cabecera `frame-ancestors`. | Hecho (parcial, ver recomendaciones) |
| 7 | **Ver datos de otra cuenta** | RLS en `folia_docs` (`owner = auth.uid()`). `folia_csd` y `folia_timbres` solo se pueden leer por su dueño y no se pueden escribir desde el navegador. | Hecho |
| 8 | **Fallo silencioso al almacenamiento local** (la nube no conecta y los datos se guardan solo en el navegador) | La entrada queda bloqueada si la nube está configurada y no conecta. También se avisa si `folia.config.js` tiene un error. | Hecho |
| 9 | **Sesión abierta en un equipo compartido** | Cierre de sesión tras 30 minutos sin actividad. Al salir se borra la copia local del borrador. | Hecho |
| 10 | **CORS abierto o abuso de la función** | Solo responde al origen de la aplicación (`FOLIA_ORIGINS`), exige sesión y valida tamaño y formato de cada solicitud. | Hecho |
| 11 | **Comprobante distinto a lo capturado** (error de mapeo hacia el PAC) | Tras timbrar se comparan el UUID y el total del XML. Si no coinciden, se registra en la bitácora para cancelar con motivo 01. Primero se prueba todo en el sandbox. | Hecho |
| 12 | **Mezclar comprobantes reales con de demostración** | Con CSD cargado, todo se timbra con el PAC (también la carga masiva). Lo que el PAC configurado no soporta (con Facturama: pagos, retenciones, Carta Porte e impuestos locales) queda bloqueado en lugar de emitirse en modo demostración. No se puede registrar un pago de una factura de demostración. | Hecho |
| 13 | **Contraseñas débiles o fuerza bruta** | Supabase Auth aplica límites de intentos. Ver recomendaciones. | Configurar en Supabase |
| 14 | **Datos personales** (RFC, nombres, domicilios fiscales; LFPDPPP) | Cada cuenta ve solo lo suyo. Aviso de privacidad en `privacidad.html`, todavía sin enlazar (uso interno), con los encargados: Supabase, el PAC, Anthropic, mapas y GitHub. | Hecho (falta completar los datos del responsable y revisión legal) |
| 15 | **Sesión robada que agota los timbres** | Límite de timbres por usuario, ambiente y día (secreto `FOLIA_LIMITE_TIMBRES_DIA`, 200 por omisión; `0` lo desactiva). Se revisa antes de llamar al PAC; si la base no responde, no se timbra. La carga masiva se detiene al llegar al tope. | Hecho |

## Recomendaciones (por prioridad)

1. **Supabase → Authentication**
   - Contraseña mínima de 10 caracteres.
   - **MFA (TOTP)** para quien cargue CSD.
   - **CAPTCHA** (Turnstile o hCaptcha) en el registro.
   - SMTP propio y **Confirm email** activo.
   - En plan de pago, protección contra contraseñas filtradas.
2. **Hosting con cabeceras.** Para tener `Content-Security-Policy` y `frame-ancestors 'none'` como cabeceras HTTP, publica en Cloudflare Pages, Netlify o Vercel. GitHub Pages no permite cabeceras propias.
3. **Cuenta del PAC (Facturapi o Facturama)**
   - Activa alertas de consumo de folios.
   - Usa una contraseña única y fuerte para la cuenta API.
   - Cambia las credenciales de la función si alguien deja el equipo.
   - Nunca pongas una llave `sk_…` de Facturapi en `folia.config.js` ni la compartas en capturas: si se expone, usa **Renovar** en el panel.
4. **Límite de timbrado por usuario y día:** ya está en la función. Ajusta `FOLIA_LIMITE_TIMBRES_DIA` a tu volumen real (por ejemplo, el doble de tu día más alto).
5. **Aviso de privacidad:** completa en `privacidad.html` los textos marcados (nombre, domicilio y correo del responsable, y el PAC contratado) que lo revise un abogado y enlázalo en la página de acceso y en `autofactura.html` antes de abrir Folia o el portal a terceros.
6. **Respaldo:** activa los respaldos de Supabase y descarga periódicamente el respaldo JSON de cada cuenta.
7. **Al eliminar un emisor** Folia retira su CSD del PAC (si ningún otro usuario de Folia lo usa) y exige respaldo, el RFC y la contraseña de la cuenta. No permite eliminar emisores con comprobantes con validez fiscal (CFF art. 30).
8. **Si se compromete un CSD**, revócalo de inmediato en el portal del SAT y elimínalo del PAC (Facturama: `DELETE api-lite/csds/{rfc}`; Facturapi: `DELETE organizations/{id}/certificate`).

## Pruebas

`node tests/seguridad.test.mjs` y `node tests/facturapi.test.mjs` revisan los controles 1, 2, 3, 7 y 10 de la función de timbrado con el CSD de pruebas del SAT, con Facturama y con Facturapi.

## Fuentes

- [Facturama: carga de CSD a la API Multiemisor](https://facturama.elevio.help/es/articles/100-carga-de-csd-a-la-api-multiemisor) · [SDK oficial de JavaScript](https://github.com/Facturama/facturama-javascript-sdk)
- [Finkok: preguntas frecuentes (CSD en el panel para sign_stamp)](https://support.finkok.com/support/solutions/articles/31000156766-preguntas-de-uso-frecuente-faq-) · [phpcfdi/finkok: por qué no implementa sign_stamp](https://github.com/phpcfdi/finkok/blob/main/docs/ListadoDeServicios.md)
- [SW sapien: integración y servicios de timbrado](https://developers.sw.com.mx/knowledge-base/soluciones-para-todos-integra-tu-servicio-web-con-sw-sapien-aun-si-estas-fuera-de-mexico/)
- [Alegra: qué es el CSD](https://blog.alegra.com/mexico/que-es-csd-y-como-tramitarlo/) · [Facturama: sellos digitales](https://facturama.mx/blog/que-significa/sellos-digitales-csd/)
