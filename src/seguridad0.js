/* ============ PROTECCIÓN TEMPRANA ============
   Anti-clickjacking: GitHub Pages no permite enviar la cabecera frame-ancestors, así que si otra página
   intenta mostrar Folia dentro de un marco oculto, se oculta y se abre en su propia ventana.
   (Excepción: el visor de claude.ai, que expone window.claude.) */
(function () {
  let enMarco = false; try { enMarco = window.top !== window.self; } catch (e) { enMarco = true; }
  if (enMarco && !window.claude) {
    document.documentElement.style.display = 'none';
    try { window.top.location.href = window.location.href; } catch (e) { /* el marco lo impide: la página queda oculta */ }
  }
})();
