#!/bin/sh
# Genera ../index.html (sitio independiente). Ejecuta: sh src/build.sh
set -e
cd "$(dirname "$0")"
ALL=$(mktemp)
trap 'rm -f "$ALL"' EXIT
cat seguridad0.js cat.js catsat.js ccpsat.js catapply.js storage.js core.js pdf.js xlsx.js app1.js zf.js app2.js masiva.js bita.js app3.js app4.js app5.js series.js sat.js app6.js geo.js taxes.js catsat2.js ccp.js combo.js xlsread.js unidad.js mejoras.js impuestos.js descripciones.js formal.js cobros.js cxc.js cobranzauuid.js mapas.js pesos.js pdfcfdi.js mercancias.js vistaprevia.js borrador.js confirmacion.js certsat.js timbrado.js satreal.js acusepdf.js orgestado.js manifiesto.js emisorbaja.js boveda.js seguridad.js sencillo.js configuracion.js predeterminados.js clienteregimenes.js csf.js ayuda.js detalle.js editor.js navgrupos.js pasos.js empresas.js comprobantes.js > "$ALL"

# ---- Sitio independiente: documento HTML completo + folia.config.js opcional ----
OUT=..
L=$(grep -n '<div id="app">' head.html | cut -d: -f1)
{
  printf '<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
  # Política de seguridad de contenido: solo el script de esta página (por su huella), archivos propios y los servicios usados.
  # Si conectas tu propia API (Opción B), agrega su dominio con: FOLIA_CONNECT_EXTRA="https://api.tu-dominio.com" sh src/build.sh
  HASH=$({ printf '\n'; cat "$ALL"; } | openssl dgst -sha256 -binary | base64)
  printf '<meta http-equiv="Content-Security-Policy" content="default-src '"'"'self'"'"'; script-src '"'"'self'"'"' '"'"'sha256-%s'"'"'; style-src '"'"'self'"'"' '"'"'unsafe-inline'"'"' https://fonts.googleapis.com; font-src '"'"'self'"'"' https://fonts.gstatic.com; img-src '"'"'self'"'"' data: blob:; connect-src '"'"'self'"'"' https://*.supabase.co https://nominatim.openstreetmap.org https://router.project-osrm.org %s; worker-src '"'"'self'"'"' blob:; frame-src '"'"'self'"'"' blob: https://www.facturapi.io; object-src '"'"'none'"'"'; base-uri '"'"'none'"'"'; form-action '"'"'self'"'"'">\n' "$HASH" "${FOLIA_CONNECT_EXTRA:-}"
  printf '<meta name="referrer" content="strict-origin-when-cross-origin">\n'
  printf '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
  printf '<meta name="description" content="Facturación CFDI 4.0: ingresos, egresos, traslados, Carta Porte 3.1, complemento de pagos 2.0 y retenciones.">\n'
  printf '<link rel="icon" href="data:image/svg+xml,%%3Csvg xmlns=%%27http://www.w3.org/2000/svg%%27 viewBox=%%270 0 32 32%%27%%3E%%3Crect width=%%2732%%27 height=%%2732%%27 rx=%%277%%27 fill=%%27%%230f172a%%27/%%3E%%3Ctext x=%%2716%%27 y=%%2721%%27 font-family=%%27monospace%%27 font-size=%%2712%%27 font-weight=%%27700%%27 fill=%%27white%%27 text-anchor=%%27middle%%27%%3E4.0%%3C/text%%3E%%3C/svg%%3E">\n'
  head -n $((L - 1)) head.html | grep -v 'claude:viewport\|<meta charset'
  printf '</head>\n<body>\n'
  tail -n +"$L" head.html
  printf '<script src="folia.config.js"></script>\n<script>\n'; cat "$ALL"; printf '</script>\n</body>\n</html>\n'
} > "$OUT/index.html"

# ---- autofactura.html: misma política con la huella de su propio script ----
AF=../autofactura.html
if [ -f "$AF" ]; then
  AFH=$(python3 -c "import re,hashlib,base64,sys;h=open(sys.argv[1],encoding='utf-8').read();m=re.findall(r'<script>(.*?)</script>',h,re.S);print(base64.b64encode(hashlib.sha256(m[-1].encode()).digest()).decode())" "$AF")
  python3 - "$AF" "$AFH" "${FOLIA_CONNECT_EXTRA:-}" <<'PY'
import re,sys
p,h,extra=sys.argv[1],sys.argv[2],sys.argv[3]
s=open(p,encoding='utf-8').read()
csp=("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'self' 'sha256-%s'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://*.supabase.co %s; object-src 'none'; base-uri 'none'; form-action 'self'\">" % (h, extra)).replace('  ',' ')
s=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>\n?','',s)
s=s.replace('<meta charset="utf-8">\n','<meta charset="utf-8">\n'+csp+'\n',1)
open(p,'w',encoding='utf-8').write(s)
PY
fi
