/* Lector mínimo de certificados X.509 del SAT (.cer en DER). Sin dependencias.
   Devuelve el número de certificado (NoCertificado), el RFC del titular, la vigencia y si parece CSD o e.firma.
   La misma lógica vive en src/certsat.js para el navegador; tests/certsat.test.mjs comprueba que coinciden. */

function tlv(b, o) {
  const tag = b[o]; let len = b[o + 1], p = o + 2;
  if (len & 0x80) { const n = len & 0x7f; if (n < 1 || n > 4) throw new Error('Longitud DER no válida'); len = 0; for (let i = 0; i < n; i++) len = len * 256 + b[p + i]; p += n; }
  if (p + len > b.length) throw new Error('Certificado incompleto o dañado');
  return {tag, start: p, end: p + len};
}
function hijos(b, n) { const out = []; let o = n.start; while (o < n.end) { const c = tlv(b, o); out.push(c); o = c.end; } return out; }
function oid(b, n) {
  const v = b.subarray(n.start, n.end), out = [Math.floor(v[0] / 40), v[0] % 40]; let x = 0;
  for (let i = 1; i < v.length; i++) { x = x * 128 + (v[i] & 0x7f); if (!(v[i] & 0x80)) { out.push(x); x = 0; } }
  return out.join('.');
}
function texto(b, n) {
  const v = b.subarray(n.start, n.end);
  if (n.tag === 0x1e) { let s = ''; for (let i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode(v[i] << 8 | v[i + 1]); return s; }
  return new TextDecoder(n.tag === 0x0c ? 'utf-8' : 'latin1').decode(v);
}
function fecha(b, n) {
  let s = texto(b, n);
  if (n.tag === 0x17) s = (parseInt(s.slice(0, 2), 10) < 50 ? '20' : '19') + s;
  return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14) || 0));
}
function nombre(b, n) {
  const r = {};
  hijos(b, n).forEach(set => hijos(b, set).forEach(atv => { const [o, v] = hijos(b, atv); r[oid(b, o)] = texto(b, v); }));
  return r;
}

export function leerCertificado(bytes) {
  try { return leer(bytes); }
  catch (e) { throw new Error(/no es un certificado/.test(e.message) ? e.message : 'El archivo no parece un certificado .cer válido del SAT'); }
}
function leer(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0x30) throw new Error('El archivo no es un certificado .cer (DER)');
  const cert = tlv(b, 0), [tbs] = hijos(b, cert); let campos = hijos(b, tbs);
  if (campos[0].tag === 0xa0) campos = campos.slice(1);              // versión explícita
  const [serial, , emisor, vigencia, titular] = campos;
  let sb = b.subarray(serial.start, serial.end); while (sb.length > 1 && sb[0] === 0) sb = sb.subarray(1);
  const esAscii = [...sb].every(x => x >= 0x30 && x <= 0x39);
  const noCertificado = esAscii ? new TextDecoder('latin1').decode(sb) : [...sb].map(x => x.toString(16).padStart(2, '0')).join('');
  const [nb, na] = hijos(b, vigencia), sub = nombre(b, titular), iss = nombre(b, emisor);
  const uid = (sub['2.5.4.45'] || '').split('/').map(x => x.trim()).filter(Boolean);
  return {
    noCertificado, rfc: (uid[0] || '').toUpperCase(), rfcRepresentante: (uid[1] || '').toUpperCase(),
    nombre: sub['2.5.4.3'] || sub['2.5.4.10'] || '', sucursal: sub['2.5.4.11'] || '',
    // El CSD trae el nombre de la sucursal o unidad (OU); la e.firma (FIEL) no.
    tipo: sub['2.5.4.11'] ? 'CSD' : 'FIEL', emisorSAT: /SAT|SERVICIO DE ADMINISTRACION TRIBUTARIA/i.test(iss['2.5.4.10'] || iss['2.5.4.3'] || ''),
    desde: nb && fecha(b, nb).toISOString(), hasta: na && fecha(b, na).toISOString()
  };
}
