# Folia · INCREMENT FACTURACION

Sistema de facturación CFDI 4.0: ingreso, egreso, traslado, Carta Porte 3.1, complemento de pagos 2.0 y retenciones 2.0.
Página estática: no necesita compilación para publicarse.

## Estructura

| Ruta | Qué es |
|---|---|
| `index.html` | La aplicación completa (lo que se publica) |
| `privacidad.html` | Aviso de privacidad, sin enlazar. Complétalo y enlázalo antes de abrir Folia o el portal de autofacturación a terceros |
| `folia.config.js` | Configuración: almacenamiento, Supabase, API propia |
| `data/` | Catálogos del SAT que se cargan bajo demanda (c_CodigoPostal, c_ClaveProdServ, c_ClaveProdServCP, c_MaterialPeligroso) |
| `src/` | Código fuente por módulos. `sh src/build.sh` regenera `index.html` |
| `backend/supabase/schema.sql` | Tabla y políticas para guardar en Supabase |
| `supabase/functions/pac/` | Función de timbrado: CSD en la bóveda del PAC, timbrar y cancelar |
| `vendor/` | supabase-js, pdf.js y qrcode-generator incluidos (sin CDN) |
| `tests/` | Pruebas de seguridad de la función de timbrado |
| `backend/fastapi/` | API de ejemplo en FastAPI (incluye el endpoint del asistente con IA) |
| `docs/investigacion.md` | Comparativa con otros programas de facturación y siguientes mejoras |

## Publicar

**GitHub Pages:** Settings → Pages → Source: *Deploy from a branch* → rama `main`, carpeta `/ (root)`.
Queda en `https://TU-USUARIO.github.io/NOMBRE-DEL-REPO/`.

**Vercel / Netlify:** importa el repositorio, sin comando de build y con `.` como carpeta de salida.

**Local:** `python3 -m http.server 8000` y abre `http://localhost:8000`. (Abrir el archivo con doble clic no carga los catálogos de `data/`.)

## Dónde se guardan los datos

`src/storage.js` elige el almacenamiento automáticamente:

1. Dentro de claude.ai → base privada de la cuenta de Claude.
2. Con `supabase` en `folia.config.js` → Supabase.
3. Con `api` en `folia.config.js` → tu API (FastAPI).
4. Sin nada configurado → IndexedDB del navegador (y localStorage como respaldo).

Sin configurar un backend, cada navegador guarda sus propios datos: no se comparten entre equipos.
La cuenta de "Explorar con datos de ejemplo" siempre se guarda solo en el navegador.

### Uso interno (sin registro público)
Con `registro: false` en `folia.config.js` (valor actual) la página no muestra «Crear cuenta». Crea las cuentas en Supabase → *Authentication → Users → Add user → Create new user* (con *Auto Confirm User*) y desactiva *Allow new users to sign up* en *Authentication → Sign In / Providers*: ocultar el botón no impide registrarse por la API. Para abrir el registro, cambia a `registro: true`.

### Conectar Supabase
1. Ejecuta `backend/supabase/schema.sql` en el SQL Editor de tu proyecto.
2. En `folia.config.js` descomenta la **Opción A** y pon tu URL y tu *anon key*.
3. Con Supabase activo, la contraseña la valida Supabase Auth (no el navegador).

### Conectar FastAPI
1. `cd backend/fastapi && pip install -r requirements.txt`
2. `ANTHROPIC_API_KEY=sk-ant-... FOLIA_ORIGINS="https://TU-USUARIO.github.io" uvicorn main:app --port 8080` (en producción, detrás de HTTPS y con PostgreSQL).
3. Publica la página (por ejemplo en GitHub Pages).
4. En `folia.config.js` descomenta la **Opción B** y pon la URL de tu API.

## Asistente de ayuda (chat con IA)

El botón **Ayuda** (abajo a la derecha) abre un chat para resolver dudas de facturación y de uso del programa.
En el editor también aparece el enlace "¿No entiendes un aviso? Pregúntale al asistente", que explica los datos por corregir.

El motor se elige solo:
1. **Tu servidor FastAPI** (`POST /ia/chat`): se activa con la Opción B de `folia.config.js`. La clave `ANTHROPIC_API_KEY` vive solo en el servidor y solo responde a usuarios con sesión. El modelo se cambia con `FOLIA_IA_MODEL`.
2. **Dentro de claude.ai**: usa la cuenta de Claude de quien abre la página (se le pide permiso la primera vez).
3. **Sin IA configurada**: responde con una ayuda sin conexión (preguntas frecuentes de `src/ayuda.js`).

Al asistente solo se le envía la pantalla actual, el régimen del emisor y los avisos de validación; nunca RFC, nombres ni importes de clientes.

## Datos por empresa

Cada empresa (emisor) tiene sus propios clientes, productos, vehículos, operadores, ubicaciones (rutas) y mapeos de Excel; al cambiar de emisor en el menú solo se ven los suyos. Los comprobantes, cobros, series y facturas recurrentes ya estaban separados por emisor.
- Cada registro guarda `emisorId` (`src/app1.js`, `POR_EMPRESA`). Para que dos empresas compartan un cliente o un vehículo, usa **Copiar a otra empresa** en la lista.
- El portal de autofacturación también es por empresa: cada una tiene su enlace y recibe solo sus solicitudes. El enlace creado antes se le asigna a una empresa desde *Autofacturación* («Sí, usarlo para…») y conserva su dirección. Requiere ejecutar de nuevo `backend/supabase/schema.sql` y desplegar la función `servicios`.
- Los registros guardados antes de este cambio se asignan solos (`src/empresas.js`): con una sola empresa, a ella; con varias, a la empresa que los usó en sus comprobantes (si los usaron varias, cada una recibe su copia). Los que no aparecen en ningún comprobante se quedan pendientes y Folia muestra un aviso para elegir su empresa.

## Captura de impuestos

1. **Conceptos:** clave SAT, descripción, cantidad y precio (sin impuestos).
2. **Impuestos:** el sistema sugiere ObjetoImp, IVA y retenciones de cada concepto según la clave SAT, el régimen del emisor y el contexto (cliente, exportación, global, región fronteriza), con el artículo de ley. Se acepta, o se capturan a mano.
   Las reglas están en `src/impuestos.js` (`IVA_CLAVE` y `sugerirConcepto`). Son una ayuda: confírmalas con tu contador en casos especiales.

## Uso sencillo

- El menú muestra solo lo diario: Inicio, Nueva factura, Cobros, Comprobantes, Clientes y Productos. Lo demás (Carta Porte, retenciones, series, facturación masiva, flota, guía, perfil fiscal) está en **Más opciones**.
- En Inicio se ven cuatro accesos directos en lenguaje simple ("Vendí y ya me pagaron"…); el resto, con "Ver más tipos de comprobante".
- Formato contable: tema claro de alto contraste (IBM Plex Sans), tablas compactas, fechas dd/mm/aaaa y estados discretos. Los estilos están en `src/head.html`.

## Funciones para cobrar y facturar más rápido

- **Crear una factura escribiéndola** (Inicio): "Factura a Xenon 3 horas de consultoría a 1,200, transferencia" arma un borrador con tus clientes y productos guardados. Con IA si está configurada (`POST /ia/borrador`); si no, con un lector simple.
- **Facturas recurrentes**: en un comprobante, *Hacer recurrente*. Aparecen en Inicio cuando toca emitirlas y la siguiente fecha se programa sola al emitir.
- **Cobros vencidos** (Inicio): facturas PPD que pasaron los días de crédito del cliente (30 si no tiene).
- **Enviar al cliente / Recordar cobro**: mensaje listo para WhatsApp o correo desde cada comprobante.
- **Validación del RFC**: avisa si el dígito verificador no coincide (error de captura). Para consultar al SAT o a tu PAC define `FOLIA_CONFIG.validarRFC = async (rfc, nombre, cp) => ({ok, mensaje})`.
- **Portal de autofacturación** (`autofactura.html`): tus clientes capturan ticket y datos fiscales; tú emites desde *Más opciones → Autofacturación*. Requiere el servidor FastAPI.

## Timbrado real y seguridad

- **IA, portal de autofacturación y mapas:** función de Supabase `supabase/functions/servicios`. Paso a paso: [docs/servicios-supabase.md](docs/servicios-supabase.md).
- **Facturar con validez:** carga el CSD en *Perfil fiscal → Timbrado ante el SAT*. Se guarda en la bóveda del PAC (Facturapi o Facturama, según la configuración) a través de la función de Supabase `supabase/functions/pac`. Guía completa y elección de PAC: [docs/facturacion-real.md](docs/facturacion-real.md).
- **Seguridad:** el CSD nunca se guarda en el navegador ni en la base; CSP con huella del script; sin código de terceros (`vendor/`); falla cerrada si la nube no conecta; cierre de sesión por inactividad. Evaluación de riesgos: [docs/seguridad.md](docs/seguridad.md).
- Pruebas: `node tests/seguridad.test.mjs`.
- Si conectas tu propia API (Opción B), agrega su dominio a la CSP: `FOLIA_CONNECT_EXTRA="https://api.tu-dominio.com" sh src/build.sh`.

## Vista previa y borrador automático

- **Vista previa** (panel del editor): el PDF tal como saldrá, con la marca de agua *VISTA PREVIA · SIN VALIDEZ FISCAL* y sin folio fiscal; se puede descargar. Funciona aunque falten datos.
- **Borrador automático** (`src/borrador.js`): la factura o Carta Porte en edición, el pago y la constancia de retenciones se guardan al escribir, al instante en el navegador y a los pocos segundos en la base de la cuenta (IndexedDB, Supabase o la API), así que también se recuperan desde otro equipo con backend. Al volver aparece el aviso en Inicio y *Nueva factura* recupera el borrador; se puede descartar. Al emitir, se borra.

## Cobros: búsqueda por columna

En *Cobros* hay un filtro bajo cada encabezado de las facturas PPD y de los complementos emitidos (serie, folio, UUID, fecha, RFC, cliente, conceptos, moneda, total, saldo, forma) y un buscador general. Montos: `1500`, `>1000`, `<500`, `1000-2000`. Fechas: `10/2026`.

## Carta Porte: kilómetros y mercancías

- **Calcular km con mapa** (sección Ruta) llena `DistanciaRecorrida` de cada destino:
  - Con el servidor FastAPI: `POST /mapas/ruta`. Con `GOOGLE_MAPS_API_KEY` usa **Google Routes API** (la clave queda en el servidor); sin ella, OpenStreetMap.
  - Sin servidor: el navegador consulta **Nominatim** (ubicar) y **OSRM** (ruta) de OpenStreetMap. Son servicios públicos de uso limitado; se llaman solo al pulsar el botón, a una consulta por segundo, y las coordenadas se guardan en el navegador. Para uso intensivo, usa tu propio servidor o un proveedor de pago.
  - Es una estimación para auto; Google y OSRM no calculan rutas para camión de carga. Siempre se puede corregir a mano.
- **Cargar factura de la mercancía** (XML o PDF), todo en el navegador y sin IA:
  - **XML:** lectura exacta del CFDI.
  - **PDF con texto:** se lee con **pdf.js** (Mozilla, Apache-2.0, incluido en `vendor/pdfjs`). Se ubica la tabla por su encabezado y se asigna cada texto a su columna; sin encabezado, se usan los renglones con clave SAT y se busca la combinación cantidad × precio = importe. Siempre se muestra una vista previa para confirmar; las filas dudosas se marcan.
  - **PDF escaneado o dañado:** se usa la IA del servidor (`POST /ia/mercancias`) si está configurada; si no, se pide el XML.
- **Estimar pesos** (`PesoEnKg`) sin IA, en este orden (`src/pesos.js`): unidad de peso → volumen × densidad (gasolina 0.74, diésel 0.84, bebidas 1.0 kg/L…) → peso o volumen en la descripción ("50 kg", "24 x 600 ml") → peso por unidad de tus **Productos** → lo aprendido de tus **Carta Portes emitidas** → peso total impreso en el PDF, repartido por valor. La IA solo para lo que falte. Los pesos estimados generan un aviso antes de emitir.

## Catálogos

Los catálogos del SAT son de **solo lectura**: se consultan y se descargan en CSV desde *Productos*, pero no se pueden cargar ni modificar. Los usuarios administran solo sus productos frecuentes.


- `data/prodserv.json`: c_ClaveProdServ (52,513 claves, revisión del 31/12/2025). Para actualizarlo, convierte el Excel del SAT con la primera hoja `c_ClaveProdServ` al formato `[clave, descripción, IVA, IEPS, palabras similares]`.
- `data/prodservcp.json`: c_ClaveProdServCP de Carta Porte 3.1 (48,757 claves, publicación del 03/09/2025), formato `[clave, descripción, material peligroso "0"/"1"/"0,1", palabras similares]`.
- `data/ccp_mp.json`: c_MaterialPeligroso (coincide con el Excel de Carta Porte 3.1 publicado en enero de 2026).
- `data/geo/NN.json`: c_CodigoPostal y c_Colonia por prefijo de 2 dígitos (96 archivos, 95,748 códigos postales y 145,366 colonias; revisión 8 del 22/01/2026). Formato `{"cp": {cp: [estado, municipio, localidad, franja]}, "col": {cp: [[clave, colonia], ...]}}`. En `franja`, 1 es región fronteriza norte y 2 sur.

## Seguridad
- Sin backend, la contraseña se guarda con sal y SHA-256 en el propio navegador: protege contra miradas casuales, no contra alguien con acceso al equipo.
- Con un backend compartido, usa siempre la autenticación del servidor (`FOLIA_CONFIG.auth`), como en las opciones A y B.
- La *anon key* de Supabase es pública por diseño; la protección real son las políticas RLS de `schema.sql`. Nunca pongas la *service_role key* en `folia.config.js`.

## Configuración y cuenta

**Configuración** (menú lateral) reúne Mi cuenta, Perfil fiscal (emisores y Constancia de Situación Fiscal), Certificados y timbrado, Logo y diseño del PDF, Preferencias y Datos y respaldo.

- **Cambio de correo (Supabase Auth):** Folia llama a `auth.updateUser({email})` y Supabase envía el enlace de verificación. Supabase no permite dos usuarios con el mismo correo. Con *Authentication → Providers → Email → Secure email change* activo (predeterminado) se pide confirmar en el correo anterior y en el nuevo. La dirección de la página debe estar en *Authentication → URL Configuration → Redirect URLs* (la misma que ya usa la confirmación de registro).
- **Los datos no dependen del correo:** cada cuenta guarda su identificador (`folia_acct`) en los datos del usuario de Supabase, así que al cambiar el correo se abren las mismas facturas.
- **Constancia de Situación Fiscal:** se lee en el navegador con pdf.js; solo se guardan los datos leídos en el emisor, no el PDF.
