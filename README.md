# Folia · INCREMENT FACTURACION

Sistema de facturación CFDI 4.0: ingreso, egreso, traslado, Carta Porte 3.1, complemento de pagos 2.0 y retenciones 2.0.
Página estática: no necesita compilación para publicarse.

## Estructura

| Ruta | Qué es |
|---|---|
| `index.html` | La aplicación completa (lo que se publica) |
| `folia.config.js` | Configuración: almacenamiento, Supabase, API propia |
| `data/` | Catálogos del SAT que se cargan bajo demanda (c_CodigoPostal, c_ClaveProdServ, c_ClaveProdServCP, c_MaterialPeligroso) |
| `src/` | Código fuente por módulos. `sh src/build.sh` regenera `index.html` |
| `backend/supabase/schema.sql` | Tabla y políticas para guardar en Supabase |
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

## Cobros: búsqueda por columna

En *Cobros* hay un filtro bajo cada encabezado de las facturas PPD y de los complementos emitidos (serie, folio, UUID, fecha, RFC, cliente, conceptos, moneda, total, saldo, forma) y un buscador general. Montos: `1500`, `>1000`, `<500`, `1000-2000`. Fechas: `10/2026`.

## Carta Porte: kilómetros y mercancías

- **Calcular km con mapa** (sección Ruta) llena `DistanciaRecorrida` de cada destino:
  - Con el servidor FastAPI: `POST /mapas/ruta`. Con `GOOGLE_MAPS_API_KEY` usa **Google Routes API** (la clave queda en el servidor); sin ella, OpenStreetMap.
  - Sin servidor: el navegador consulta **Nominatim** (ubicar) y **OSRM** (ruta) de OpenStreetMap. Son servicios públicos de uso limitado; se llaman solo al pulsar el botón, a una consulta por segundo, y las coordenadas se guardan en el navegador. Para uso intensivo, usa tu propio servidor o un proveedor de pago.
  - Es una estimación para auto; Google y OSRM no calculan rutas para camión de carga. Siempre se puede corregir a mano.
- **Cargar factura de la mercancía**: el XML (CFDI) se lee en el navegador; el PDF lo lee la IA del servidor (`POST /ia/mercancias`). **Estimar pesos con IA** calcula `PesoEnKg` cuando la unidad no es de peso, con su supuesto; los pesos estimados generan un aviso antes de emitir.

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
