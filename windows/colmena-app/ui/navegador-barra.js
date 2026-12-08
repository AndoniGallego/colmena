// Qué muestra la barra del Navegador según su estado. Lo usa navegador-barra.html y lo prueba
// ui-pruebas/navegador-barra.test.mjs; los textos salen de i18n.js.
(function (raiz) {
  var I = typeof module === 'object' && module.exports ? require('./i18n.js') : raiz.colmenaI18n;

  function vistaBarra(estado) {
    var e = estado || {};
    var manejando = typeof e.manejando === 'string' && e.manejando ? e.manejando : null;
    return {
      url: typeof e.url === 'string' ? e.url : '',
      titulo: typeof e.titulo === 'string' ? e.titulo : '',
      aviso: e.frenado ? I.t('nv.frenado') : manejando ? I.t('nv.manejando', manejando) : '',
      frenar: !e.frenado,
      permitir: !!e.frenado,
    };
  }

  var B = { vistaBarra: vistaBarra };
  if (typeof module === 'object' && module.exports) module.exports = B;
  else raiz.colmenaBarra = B;
})(typeof window !== 'undefined' ? window : globalThis);
