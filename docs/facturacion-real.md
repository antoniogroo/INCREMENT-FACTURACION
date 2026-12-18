# Empezar a facturar con validez ante el SAT

Folia arma y valida el comprobante; un **PAC** (Proveedor Autorizado de Certificación) lo sella con el CSD del contribuyente y lo timbra. La función `pac` de Supabase funciona con **Facturapi** o con **Facturama**: eliges uno con el secreto `PAC_PROVEEDOR`. En los dos, el CSD de cada RFC queda en la bóveda del PAC, no en Folia.

```
Navegador (Folia) ──HTTPS──▶ Supabase Edge Function "pac" ──HTTPS──▶ Facturapi o Facturama (bóveda de CSD, sello y timbre)
                      sesión del usuario          llaves del PAC (secretas)
```

## Qué PAC contratar (corto plazo)

| Opción | Costo de referencia (verifícalo antes de contratar) | Por qué |
|---|---|---|
| **Facturapi** · *integrada, pago mensual* | $299 MXN al mes + $0.60 MXN por timbre | Pago mensual, ambiente de pruebas en la misma cuenta (no consume timbres) y varios RFC como "organizaciones". |
| **Facturama API Multiemisor** · *integrada* | Módulo API $1,650 MXN al año + folios de $0.50 a $0.40 MXN | Más barata a bajo volumen si pagas el año completo. |
| SW sapien | Paquetes por volumen | Para sellar exige que Folia maneje la llave privada o un servicio adicional. No integrado. |
| Finkok | Por volumen | `sign_stamp` sella con CSD cargado en su panel (SOAP). No integrado. |

## Opción A: Facturapi

### 1. Consigue tu **User Secret Key**

En el panel de Facturapi entra a **Integraciones → API Keys** (Centro de Integración) y copia la llave de **usuario**, la que empieza con `sk_user_`.

- **No** uses la *Test Secret Key* (`sk_test_…`) ni la *Live Secret Key* (`sk_live_…`): esas son de una sola organización. Folia usa la llave de usuario para crear una organización por cada RFC, subirle su CSD y obtener sus llaves de prueba y Live por su cuenta.
- Ninguna llave `sk_…` va en `folia.config.js` ni en capturas de pantalla. Si alguna se expone, usa **Renovar** en el panel.

### 2. Tablas nuevas en Supabase

En *SQL Editor*, vuelve a ejecutar todo `backend/supabase/schema.sql`. Es seguro repetirlo: crea `folia_csd`, `folia_timbres` y `folia_pac_orgs` con sus reglas.

### 3. Despliega la función `pac`

Usa la [CLI de Supabase](https://supabase.com/docs/guides/cli) desde la carpeta del repositorio. Con Node instalado puedes anteponer `npx` a cada comando en lugar de instalarla.

```bash
supabase login
```
```bash
supabase link --project-ref hcfvcuwqbjpjbbtrdhde
```

Genera un secreto aleatorio para cifrar las llaves Live (guárdalo; si lo cambias, Folia vuelve a pedir llaves Live a Facturapi):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Carga los secretos (pega tu `sk_user_…` y el texto que generaste; `FOLIA_CIFRADO` debe tener al menos 24 caracteres, no escribas el texto de ejemplo):

```bash
supabase secrets set PAC_PROVEEDOR=facturapi PAC_AMBIENTE=pruebas FACTURAPI_USER_KEY=sk_user_xxx FOLIA_CIFRADO=PEGA_AQUI_EL_TEXTO_GENERADO FOLIA_ORIGINS=https://antoniogroo.github.io
```
```bash
supabase functions deploy pac
```

`FOLIA_ORIGINS` es el origen exacto de tu página (sin la ruta). Si publicas en otro dominio, agrégalo separado por coma.

**Límite diario:** cada usuario puede timbrar hasta 200 comprobantes por día y ambiente (día de la Ciudad de México). Para cambiarlo: `supabase secrets set FOLIA_LIMITE_TIMBRES_DIA=500` (`0` lo desactiva). Acota el gasto de timbres si alguien roba una sesión.

### 4. Prueba (sin costo y sin validez fiscal)

1. En Folia, revisa que tu emisor tenga **RFC, razón social sin régimen societario, régimen fiscal y código postal**: con esos datos se registra la organización en Facturapi.
2. Ve a *Perfil fiscal → Timbrado ante el SAT → Cargar CSD* y sube tu **CSD real** (`.cer`, `.key` y contraseña). En pruebas de Facturapi puedes usar tu CSD real: nada se envía al SAT y no se consumen timbres.
3. Emite facturas de cada tipo que vayas a usar y revísalas en el panel de Facturapi (selector en **Test**). Cubre al menos: ingreso PUE y PPD, egreso relacionado, IVA 0 % y exento, honorarios con retenciones, factura global, cliente extranjero, moneda extranjera y cancelación.

Folia crea en tu cuenta de Facturapi una organización por RFC (con el nombre del emisor). Si ya tenías una organización con ese RFC **y su CSD cargado**, la reutiliza. Si registraste una organización sin CSD, quedará una vacía que puedes borrar desde el panel.

### 5. Producción

1. En Facturapi, **activa tu suscripción** y firma la **Carta Manifiesto** de la organización (panel → Configuración → Manifiesto). Sin eso Facturapi no entrega la llave Live.
   Cada RFC puede firmarla **dentro de Folia**: Perfil fiscal → aviso del emisor → **Firmar aquí en Folia**. Abre el módulo de firma de Facturapi (`https://www.facturapi.io/embedded/manifiesto`, permitido en `frame-src` de la CSP); la e.firma (.cer, .key y contraseña) se captura en ese módulo y va directo a Facturapi, Folia no la recibe. Al pulsar «Ya la firmé», Folia vuelve a consultar el estado de la organización.
2. Cambia el ambiente (no hace falta volver a desplegar la función):
   ```bash
   supabase secrets set PAC_AMBIENTE=produccion
   ```
3. En Folia, cada usuario vuelve a pulsar **Cargar CSD** con su CSD vigente: Folia registra los CSD por ambiente.
4. La primera factura en producción crea la llave Live de la organización y la guarda cifrada. Desde ahí las facturas tienen validez ante el SAT y consumen timbres.

## Opción B: Facturama

1. **Cuenta de pruebas.** Regístrate en `apisandbox.facturama.mx` y anota el usuario y la contraseña de la API.
2. **Tablas:** igual que en la opción A, paso 2.
3. **Secretos y despliegue:**
   ```bash
   supabase secrets set PAC_PROVEEDOR=facturama PAC_AMBIENTE=pruebas FACTURAMA_USUARIO=tu_usuario FACTURAMA_PASSWORD=tu_contraseña FOLIA_ORIGINS=https://antoniogroo.github.io
   ```
   ```bash
   supabase functions deploy pac
   ```
4. **Prueba** con el RFC de pruebas del SAT `EKU9003173C9` y los archivos de `tests/fixtures/` (contraseña `12345678a`). El sandbox de Facturama solo acepta CSD de prueba.
5. **Producción:** compra el módulo API y folios, cambia los secretos a las credenciales productivas con `PAC_AMBIENTE=produccion` y vuelve a cargar cada CSD real.

## Qué se timbra hoy con el PAC

| Comprobante | Facturapi | Facturama |
|---|---|---|
| Ingreso, egreso y traslado CFDI 4.0 (IVA 16/8/0 %, exento, IEPS, retenciones ISR/IVA, global, relacionados, extranjero, moneda extranjera) | Sí | Sí |
| Carga masiva de facturas y viajes | Sí | Sí |
| Cancelación (motivos 01 a 04) | Sí | Sí |
| Carta Porte 3.1 (traslado propio e ingreso por flete) | Sí | Bloqueada |
| Complemento de pagos 2.0 | Sí | Bloqueado |
| Impuestos locales (implocal), calculados con su tasa | Sí | Bloqueados |
| CFDI de retenciones 2.0 y su cancelación | Sí | Bloqueado |

- **Bloqueado** significa que Folia no lo emite para no mezclar comprobantes de demostración con reales: emítelo en el portal del PAC.
- Un **pago** solo se puede registrar sobre facturas timbradas en el mismo ambiente (o importadas de otro sistema). Las de demostración no existen ante el SAT.
- Los **impuestos locales** se reparten por concepto; si capturaste a mano su base o su importe, Folia pide quitarlos para que el PAC los calcule con la tasa.
- Después de timbrar, Folia compara el UUID, el total, la Carta Porte (IdCCP) y el monto del pago con lo capturado. Si algo no coincide, lo registra en la **Bitácora**.

## Descarga masiva del SAT (Bóveda de XML)

En **Más opciones → Bóveda de XML** se reúnen CFDI emitidos y recibidos para guardarlos y sacar reportes.

| Fuente | Costo | Qué necesita |
|---|---|---|
| Comprobantes timbrados en Folia | Gratis | Nada |
| Archivos .xml, .zip del SAT o una carpeta de tu equipo | Gratis | Bajarlos antes del portal del SAT u otro sistema |
| El SAT, por medio de Facturapi | Servicio *Descarga masiva CFDI* de Facturapi (de referencia: $999 MXN al mes por organización + $0.20 por documento importado) | e.firma (FIEL) cargada en Folia y el servicio activado en el panel de Facturapi, con suscripción activa |

- **e.firma:** igual que el CSD, Folia la envía una sola vez a Facturapi y solo guarda metadatos (tabla `folia_fiel`). Es más sensible que el CSD: sirve para trámites ante el SAT. Revócala en el SAT si se compromete.
- **Cómo consulta Folia:** `GET /v2/invoices` con `issuer_type` (`issuing` o `receiving`), `sat_imported=true` para recibidos, rango de fechas y páginas de 100; luego baja cada XML. Siempre con la llave **Live** de la organización (los CFDI del SAT son reales). Facturapi entrega hasta 3,000 resultados por consulta, así que Folia divide el periodo por mes.
- **Dónde quedan los XML:** en la memoria de la pestaña. No se suben a Folia. Se guardan en la **carpeta que elija el usuario** (Chrome y Edge permiten elegirla; en otros navegadores se descarga un ZIP con la misma estructura) sin sobrescribir archivos existentes.
- **Reportes:** listado con columnas elegibles, conceptos, IVA por mes con criterio de flujo (PUE por emisión, PPD por complemento de pago), por RFC (base para la DIOT), PPD pendientes y complementos de pago. Excel o CSV, con hoja de filtros y plantillas guardadas en la cuenta.
- **Para activarlo:** vuelve a ejecutar `backend/supabase/schema.sql` (crea `folia_fiel`) y vuelve a desplegar la función `pac`.

## Estatus real en el SAT (Vigente, Cancelado, En proceso)

«Verificar en SAT», «Volver a consultar» y «Sincronizar estatus SAT» consultan el servicio público del SAT
(`ConsultaCFDIService`, el mismo del verificador en línea) a través de la función `pac`, acción `sat_estatus`
(`supabase/functions/pac/consultasat.js`). No usa credenciales ni consume timbres.

- Se consultan en el SAT los CFDI timbrados en **producción** y los **importados de XML**. Los de demostración, los del
  ambiente de pruebas del PAC (no existen en el SAT) y las constancias de retenciones siguen con el simulador local.
- Lo que responde el SAT se aplica en Folia: si dice **Cancelado**, el CFDI se cancela (libera saldos y bloquea pagos);
  si dice **En proceso** o **Solicitud rechazada**, se actualiza la solicitud. Una cancelación que el SAT todavía reporta
  vigente no se revierte (el SAT tarda en reflejarla): queda un aviso en la bitácora.
- Al cancelar con el PAC, el estado inicial lo da la respuesta del PAC (cancelado o pendiente de aceptación) y enseguida
  se confirma en el SAT.
- Después de actualizar el código hay que volver a desplegar la función: `supabase functions deploy pac`.

## Notas técnicas

- La página arma un solo formato (`aFacturama` en `src/timbrado.js`). Con Facturapi, la función lo traduce en `supabase/functions/pac/facturapi.js` (`aFacturapi`), siguiendo la especificación OpenAPI oficial de Facturapi: organizaciones (`POST /v2/organizations`, `PUT …/legal`, `PUT …/certificate`, `GET …/apikeys/test`, `PUT …/apikeys/live`), facturas (`POST /v2/invoices`, `GET /v2/invoices/{id}/xml`) y cancelación (`DELETE /v2/invoices/{id}?motive=&substitution=`).
- Con Facturapi los precios se envían **sin** impuestos (`tax_included: false`) y los impuestos de cada concepto siempre explícitos; Facturapi calcula los importes y Folia compara el total timbrado con el capturado.
- Con Facturama se usa su SDK oficial (`api-lite/3/cfdis`, `api-lite/csds`, `cfdi/xml/issuedLite/{id}` y `DELETE api-lite/cfdis/{id}`).
- Con Facturama, la ruta de emisión se puede cambiar con el secreto `FACTURAMA_RUTA_CFDI`. `FACTURAMA_AMBIENTE` se sigue aceptando en lugar de `PAC_AMBIENTE`.
- **Valídalo en pruebas antes de producción:** la conexión se probó con respuestas simuladas (`node tests/facturapi.test.mjs` y `node tests/seguridad.test.mjs`), no contra los servidores reales.
- Seguridad y riesgos: [docs/seguridad.md](seguridad.md).
