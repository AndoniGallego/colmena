// Textos de las pantallas locales (castellano e inglés). El idioma lo tiene la app: comando `idioma_leer`.
// En el HTML: data-i18n="clave" (texto), data-i18n-ph="clave" (placeholder). En JS: colmenaI18n.t('clave', ...valores).
// El test ui-pruebas/i18n.test.mjs verifica que es y en tengan las mismas claves y marcadores.
(function () {
  var CATALOGO = {
    'comun.guardar': ['Guardar', 'Save'],
    'origen.label': ['Dirección del servidor', 'Server address'],
    'origen.hint': ['HTTPS, sin ruta extra. Ejemplo: puerto 8444 de tu PC Linux.', 'HTTPS, no extra path. Example: port 8444 of your Linux PC.'],
    'nb.host': ['Dirección de la notebook', 'Laptop address'],
    'nb.usuario': ['Usuario', 'User'],
    'nb.usuario_ph': ['usuario', 'user'],
    'nb.hint': ['En la red de casa. Ejemplo: 192.168.1.50 y usuario.', 'On your home network. Example: 192.168.1.50 and user.'],
    'at.titulo': ['Atajos del teclado', 'Keyboard shortcuts'],
    'at.hint': ['Valen en todo Windows. Usá al menos dos entre Ctrl, Alt y Shift, o F1 a F12 con una.', 'They work everywhere in Windows. Use at least two of Ctrl, Alt and Shift, or F1 to F12 with one.'],
    'at.grabando': ['Apretá la combinación…', 'Press the combination…'],
    'at.guardar': ['Guardar', 'Save'],
    'at.cancelar': ['Cancelar', 'Cancel'],
    'at.cambiar': ['Cambiar', 'Change'],
    'at.fabrica': ['Volver al de fábrica', 'Reset to default'],
    'at.ocupado': ['Lo usa otro programa: no está activo', 'Another program uses it: it is not active'],
    'at.windows': ['La tecla Windows no se puede usar: probá con Ctrl, Alt o Shift', "The Windows key can't be used: try Ctrl, Alt or Shift"],
    'dg.titulo': ['Diagnóstico', 'Diagnostics'],
    'dg.revisando': ['Revisando…', 'Checking…'],
    'dg.copiar': ['Copiar diagnóstico', 'Copy diagnostics'],
    'dg.registro': ['Mandar al registro', 'Send to log'],
    'dg.otra': ['Revisar de nuevo', 'Check again'],
    'dg.orden': ['Todo en orden.', 'All good.'],
    'dg.una': ['Hay 1 cosa para mirar.', 'There is 1 thing to look at.'],
    'dg.varias': ['Hay {0} cosas para mirar.', 'There are {0} things to look at.'],
    'dg.error': ['No pude hacer el diagnóstico.', "I couldn't run the diagnostics."],
    'dg.copiado': ['Copiado.', 'Copied.'],
    'dg.no_copio': ['No pude copiar.', "I couldn't copy."],
    'dg.mandado': ['Mandado al registro.', 'Sent to the log.'],
    'dg.no_mando': ['No pude mandarlo.', "I couldn't send it."],
    'dg.solo_colmena': ['Esta página solo anda dentro de Colmena.', 'This page only works inside Colmena.'],
    'dg.e.ok': ['ok', 'ok'],
    'dg.e.aviso': ['aviso', 'warning'],
    'dg.e.falla': ['falla', 'failure'],
    'gl.siguiente': ['Hecho, siguiente', 'Done, next'],
    'gl.listo': ['Listo', 'Done'],
    'nv.manejando': ['Claude está manejando · {0}', 'Claude is driving · {0}'],
    'nv.frenado': ['Claude no puede manejar esta ventana', "Claude can't drive this window"],
    'nv.frenar': ['Frenar', 'Stop'],
    'nv.permitir': ['Permitir', 'Allow'],
    'nv.atras': ['Atrás', 'Back'],
    'nv.adelante': ['Adelante', 'Forward'],
    'nv.recargar': ['Recargar', 'Reload'],
    'nv.direccion': ['Dirección o entorno', 'Address or environment'],
    'nv.entornos': ['Entornos', 'Environments'],
    'nv.sin_entornos': ['Sin entornos abiertos', 'No open environments'],
    'nv.no_abrio': ['No pude abrir esa dirección.', "I couldn't open that address."],
    'gl.salir': ['Salir', 'Quit'],
    'gl.se_ve': ['Se ve al compartir', 'Visible when sharing'],
    'gl.no_se_ve': ['No se ve al compartir', 'Hidden when sharing'],
    'gl.cancelar': ['Cancelar', 'Cancel'],
    'gl.ya_esta': ['¿Ya está?', 'Done?'],
  };

  var idioma = 'es';

  function t(clave) {
    var par = CATALOGO[clave];
    if (!par) return clave;
    var s = par[idioma === 'en' ? 1 : 0];
    for (var i = 1; i < arguments.length; i++) s = s.split('{' + (i - 1) + '}').join(String(arguments[i]));
    return s;
  }

  function aplicar() {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = idioma;
    document.querySelectorAll('[data-i18n]').forEach(function (e) { e.textContent = t(e.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (e) { e.placeholder = t(e.dataset.i18nPh); });
  }

  function fijar(codigo) {
    idioma = codigo === 'en' ? 'en' : 'es';
    aplicar();
  }

  var tauri = typeof window !== 'undefined' && window.__TAURI__;
  var listo = (tauri && tauri.core ? tauri.core.invoke('idioma_leer') : Promise.resolve('es'))
    .then(fijar, function () { fijar('es'); });

  // Si el usuario cambió el idioma mientras la ventana estaba abierta, al volver a ella se actualiza.
  if (tauri && tauri.core && typeof window !== 'undefined') {
    window.addEventListener('focus', function () {
      tauri.core.invoke('idioma_leer').then(function (c) {
        var nuevo = c === 'en' ? 'en' : 'es';
        if (nuevo === idioma) return;
        fijar(nuevo);
        window.dispatchEvent(new CustomEvent('colmena-idioma'));
      }, function () {});
    });
  }

  var api = { t: t, fijar: fijar, listo: listo, catalogo: CATALOGO, idioma: function () { return idioma; } };
  if (typeof window !== 'undefined') window.colmenaI18n = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
