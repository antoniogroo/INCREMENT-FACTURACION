# Empezar a facturar con validez ante el SAT

Folia arma y valida el comprobante; un **PAC** (Proveedor Autorizado de Certificación) lo sella con el CSD del contribuyente y lo timbra. Folia usa **Facturama, API Multiemisor**: guarda el CSD de cada RFC en su bóveda y sirve para contadores con varios clientes.

```
Navegador (Folia) ──HTTPS──▶ Supabase Edge Function "pac" ──HTTPS──▶ Facturama (bóveda de CSD, sello y timbre)
                      sesión del usuario          credenciales del PAC (secretas)
```

## Qué PAC contratar (corto plazo)

| Opción | Costo de referencia (verifícalo antes de contratar) | Por qué |
|---|---|---|
| **Facturama API Multiemisor** · *recomendada e integrada* | Módulo API $1,650 MXN al año + folios de $0.50 (hasta 10 mil) a $0.40 MXN | Varios RFC en una sola cuenta, bóveda de CSD, sandbox gratuito con CSD de prueba, cancelación por API. Es la opción más barata a bajo volumen. |
| Facturapi | $299 MXN al mes + $0.60 MXN por timbre | Muy buena documentación y webhooks; conviene si prefieres pago mensual. Requiere otro adaptador en la función. |
| SW sapien | Paquetes por volumen (por ejemplo, 1,200 timbres por unos $2,266 MXN + IVA) | Buen precio a alto volumen. Para sellar exige que Folia maneje la llave privada o un servicio adicional. |
| Finkok | Por volumen | Barato; `sign_stamp` sella con CSD cargado en su panel (SOAP). |

## Pasos

1. **Cuenta de pruebas en Facturama.** Regístrate en `apisandbox.facturama.mx` y anota el usuario y la contraseña de la API.
2. **Tablas nuevas en Supabase.** En *SQL Editor*, vuelve a ejecutar todo `backend/supabase/schema.sql`. Es seguro repetirlo: crea `folia_csd` y `folia_timbres` con sus reglas.
3. **Desplegar la función `pac`** con la [CLI de Supabase](https://supabase.com/docs/guides/cli):
   ```bash
   supabase login
   ```
   ```bash
   supabase link --project-ref hcfvcuwqbjpjbbtrdhde
   ```
   ```bash
   supabase secrets set FACTURAMA_USUARIO=tu_usuario FACTURAMA_PASSWORD=tu_contraseña FACTURAMA_AMBIENTE=pruebas FOLIA_ORIGINS=https://antoniogroo.github.io
   ```
   ```bash
   supabase functions deploy pac
   ```
   `FOLIA_ORIGINS` es el origen exacto de tu página (sin la ruta). Si publicas en otro dominio, agrégalo separado por coma.
4. **Probar en el sandbox.**
   1. En Folia agrega un emisor con el RFC de pruebas del SAT `EKU9003173C9`.
   2. Ve a *Perfil fiscal → Cargar CSD* y usa los archivos de `tests/fixtures/` (contraseña `12345678a`).
   3. Emite facturas de cada tipo que vayas a usar y revísalas en el portal sandbox de Facturama.

   Cubre al menos estos casos:
   - ingreso PUE y PPD;
   - egreso relacionado;
   - IVA 0 % y exento;
   - honorarios con retenciones;
   - factura global;
   - cliente extranjero;
   - moneda extranjera;
   - cancelación.
5. **Producción.**
   1. Compra el módulo API y los folios en tu cuenta productiva de Facturama.
   2. Cambia los secretos a las credenciales de producción con `FACTURAMA_AMBIENTE=produccion`.
   3. Cada usuario vuelve a cargar su CSD real: los CSD se registran por ambiente.

## Qué se timbra hoy con el PAC

- **Sí:** ingreso, egreso y traslado CFDI 4.0, con IVA (16 %, 8 %, 0 %, exento), IEPS, retenciones de ISR e IVA, factura global, CFDI relacionados, cliente extranjero y moneda extranjera. También la cancelación con motivos 01 a 04.
- **Todavía no:** complemento de pagos 2.0, Carta Porte 3.1, CFDI de retenciones e impuestos locales. Con un CSD cargado, Folia los bloquea para no mezclar comprobantes reales con de demostración. Mientras tanto, emítelos en el portal del PAC.

## Notas técnicas

- El formato que se envía a Facturama (`aFacturama` en `src/timbrado.js`) sigue su SDK oficial (`api-lite/3/cfdis`, `api-lite/csds`, `cfdi/xml/issuedLite/{id}` y `DELETE api-lite/cfdis/{id}`).
- La ruta de emisión se puede cambiar con el secreto `FACTURAMA_RUTA_CFDI`; la documentación menciona también `api-lite/4/cfdis`.
- **Valídalo en el sandbox antes de producción:** algunos nombres de campos (`IVA Exento`, `ExchangeRate`, `GlobalInformation`, `TaxResidence`) se tomaron de ejemplos y deben confirmarse con respuestas reales.
- Seguridad y riesgos: [docs/seguridad.md](seguridad.md).
