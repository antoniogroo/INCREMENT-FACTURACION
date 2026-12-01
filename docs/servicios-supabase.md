# IA, portal de autofacturación y mapas con Supabase

La función `servicios` (`supabase/functions/servicios`) da a Folia, con tu misma cuenta de Supabase, lo que antes requería el servidor FastAPI:

| Función | Qué necesita |
|---|---|
| Asistente con IA (botón **Ayuda**) | Clave de API de Anthropic |
| Crear una factura escribiéndola | Clave de API de Anthropic |
| Carta Porte: leer la factura de la mercancía y estimar pesos | Clave de API de Anthropic |
| Portal de autofacturación para tus clientes (`autofactura.html`) | Nada más |
| Kilómetros de la Carta Porte | Nada (OpenStreetMap). Con `GOOGLE_MAPS_API_KEY`, usa Google Maps |

Mientras no la despliegues, Folia sigue funcionando: la ayuda responde sin conexión y los kilómetros se calculan desde el navegador.

## Paso a paso

1. **Tablas.** En Supabase → *SQL Editor*, vuelve a ejecutar todo `backend/supabase/schema.sql` (crea `folia_portales`, `folia_solicitudes` y `folia_ia_uso`).
2. **Clave de Anthropic.** En [console.anthropic.com](https://console.anthropic.com) entra a *API Keys*, crea una clave y agrega saldo en *Billing*. La clave empieza con `sk-ant-`. Nunca la pongas en `folia.config.js`.
3. **Secretos** (desde la carpeta del proyecto, en el Símbolo del sistema):
   ```bash
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-xxx FOLIA_IA_DIARIO=100
   ```
   `FOLIA_IA_DIARIO` es el máximo de consultas de IA por usuario al día (para cuidar el gasto). Opcional: `GOOGLE_MAPS_API_KEY=...` para usar Google Maps. `FOLIA_ORIGINS` ya lo configuraste para la función `pac` y se comparte.
4. **Desplegar:**
   ```bash
   npx supabase functions deploy servicios --no-verify-jwt --use-api
   ```
   `--no-verify-jwt` es necesario porque el portal de autofacturación lo usan tus clientes sin cuenta. Las demás rutas comprueban la sesión dentro de la función.
5. En Folia presiona **Ctrl + F5**.

## Cómo funciona

- **Modelo:** Claude Opus 5.5 (`claude-opus-5-5`; se puede cambiar con el secreto `FOLIA_IA_MODEL`). Si Claude declina una solicitud por política, la API la reintenta en otro modelo (`fallbacks: "default"`).
- **Costo:** Anthropic cobra por uso (tokens). El asistente usa esfuerzo bajo; la lectura de facturas, medio. El límite diario por usuario evita sorpresas.
- **Seguridad:** las claves viven solo como secretos de la función. Solo responde al origen de tu página (`FOLIA_ORIGINS`). Las tablas del portal no son accesibles desde el navegador. Las solicitudes públicas se validan (RFC, régimen, CP, uso, total), no se aceptan tickets repetidos y hay un tope de 500 pendientes por negocio.
- **Pruebas:** `node tests/servicios.test.mjs`.
