//! Catálogo de textos visibles de la app (castellano original e inglés) e idioma activo.
//! Los textos con datos usan marcadores `{0}`, `{1}`…; `rellenar` los reemplaza.

use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Idioma {
    Es,
    En,
}

impl Idioma {
    pub fn codigo(self) -> &'static str {
        match self {
            Idioma::Es => "es",
            Idioma::En => "en",
        }
    }

    /// `es`/`en` exactos (lo que manda la Piquera). Cualquier otra cosa no vale.
    pub fn desde_codigo(c: &str) -> Option<Idioma> {
        match c {
            "es" => Some(Idioma::Es),
            "en" => Some(Idioma::En),
            _ => None,
        }
    }

    /// Un locale del sistema (`en-US`, `es_AR.UTF-8`…): inglés si empieza con "en"; el resto queda en castellano.
    pub fn desde_locale(locale: &str) -> Idioma {
        let l = locale.trim().to_ascii_lowercase();
        let base = l.split(['-', '_', '.']).next().unwrap_or("");
        if base == "en" {
            Idioma::En
        } else {
            Idioma::Es
        }
    }
}

/// Lo que pide el notch (`es`, `en` o `auto`): el idioma que queda activo y lo que se guarda en la config. `auto`
/// no guarda nada (`None`) y vuelve al idioma del sistema; así un idioma viejo guardado no queda fijo para siempre.
pub fn aplicar_preferencia(pedido: &str, sistema: Idioma) -> Option<(Idioma, Option<&'static str>)> {
    if pedido == "auto" {
        return Some((sistema, None));
    }
    Idioma::desde_codigo(pedido).map(|i| (i, Some(i.codigo())))
}

static ACTUAL: AtomicU8 = AtomicU8::new(0);

pub fn idioma_actual() -> Idioma {
    if ACTUAL.load(Ordering::Relaxed) == 1 {
        Idioma::En
    } else {
        Idioma::Es
    }
}

pub fn fijar_idioma(i: Idioma) {
    ACTUAL.store(if i == Idioma::En { 1 } else { 0 }, Ordering::Relaxed);
}

/// (clave, castellano, inglés)
pub const CATALOGO: &[(&str, &str, &str)] = &[
    // Menú de la bandeja
    ("menu.toggle_notch", "Mostrar u ocultar la Piquera", "Show or hide the Entrance"),
    ("menu.abrir_colmena", "Abrir Colmena", "Open Colmena"),
    ("menu.entornos", "Entornos", "Environments"),
    ("menu.abrir_registro", "Abrir registro", "Open log"),
    ("menu.arranque", "Arrancar con Windows", "Start with Windows"),
    ("menu.nudo_se_ve", "Que se vea al compartir pantalla", "Show it when sharing my screen"),
    ("menu.toasts", "Avisos de Windows si no atiendo la Piquera", "Windows notifications if I miss the Entrance"),
    ("menu.monitor", "Monitor de la Piquera", "Entrance monitor"),
    ("menu.monitor_rotulo", "Monitor {0} ({1}x{2})", "Monitor {0} ({1}x{2})"),
    ("menu.principal", " · principal", " · primary"),
    ("menu.atajos", "Atajos", "Shortcuts"),
    ("menu.cambiar_atajos", "Cambiar atajos…", "Change shortcuts…"),
    ("menu.notebook", "Dirección de la notebook…", "Laptop address…"),
    ("menu.cambiar_origen", "Cambiar dirección…", "Change address…"),
    ("menu.diagnostico", "Diagnóstico…", "Diagnostics…"),
    ("menu.actualizar_sola", "Actualizar sola", "Update automatically"),
    ("menu.salir", "Salir", "Quit"),
    ("menu.reunion_parar", "Reunión: dejar de escuchar", "Meeting: stop listening"),
    // Acciones con atajo
    ("accion.notch", "Piquera", "Entrance"),
    ("accion.colmena", "Colmena", "Colmena"),
    ("accion.escribir", "Escribir", "Write"),
    ("atajo.ocupado", "El atajo de {0} lo usa otro programa", "The {0} shortcut is used by another program"),
    ("atajo.invalido", "Esa combinación no sirve", "That combination doesn't work"),
    ("atajo.duplicado", "Ya lo usa {0}", "{0} already uses it"),
    ("atajo.otro_programa", "Lo usa otro programa: queda {0}", "Another program uses it: stays {0}"),
    // Tooltip de la bandeja
    ("tooltip.espera_1", "1 sesión te espera", "1 session is waiting for you"),
    ("tooltip.espera_n", "{0} sesiones te esperan", "{0} sessions are waiting for you"),
    ("tooltip.reunion", "Colmena · escuchando reunión", "Colmena · listening to a meeting"),
    // Actualización
    ("act.inicial", "Buscar actualización", "Check for updates"),
    ("act.buscando", "Buscando…", "Checking…"),
    ("act.al_dia", "Ya está al día", "Up to date"),
    ("act.instalando", "Instalando…", "Installing…"),
    ("act.lista_fecha", "Lista: versión del {0} (se instala sola)", "Ready: version from {0} (installs itself)"),
    ("act.lista_ver", "Lista: versión {0} (se instala sola)", "Ready: version {0} (installs itself)"),
    ("act.hay_fecha", "Actualizar a la versión del {0}", "Update to the version from {0}"),
    ("act.hay_ver", "Actualizar a la versión {0}", "Update to version {0}"),
    ("act.hecha_fecha", "Se actualizó a la versión del {0}", "Updated to the version from {0}"),
    ("act.hecha_ver", "Se actualizó a la versión {0}", "Updated to version {0}"),
    // Títulos de ventanas
    ("win.colmena", "Colmena", "Colmena"),
    ("win.notebook", "Dirección de la notebook", "Laptop address"),
    ("win.atajos", "Atajos", "Shortcuts"),
    ("win.diagnostico", "Diagnóstico", "Diagnostics"),
    ("win.reunion", "Reunión — Colmena", "Meeting — Colmena"),
    // Avisos de Windows (toasts propios)
    ("toast.ver", "Ver", "View"),
    ("toast.aprobar", "Aprobar", "Approve"),
    ("toast.responder", "Responder", "Reply"),
    ("toast.placeholder", "Escribí tu respuesta", "Type your reply"),
    ("toast.abrir", "Abrir", "Open"),
    ("toast.no", "No", "No"),
    // Entornos
    ("ent.sin_notebook", "Configurá la notebook primero: tocá \"cambiar\" arriba y guardá su dirección.", "Set up the laptop first: tap \"change\" above and save its address."),
    ("ent.nombre", "nombre inválido", "invalid name"),
    ("ent.cantidad", "hacen falta entre 1 y 30 puertos", "between 1 and 30 ports are needed"),
    ("ent.fuera_rango", "el puerto {0} está fuera de rango", "port {0} is out of range"),
    ("ent.repetido", "el puerto {0} está repetido", "port {0} is repeated"),
    ("ent.sin_origen", "falta la dirección de Colmena en la app", "the Colmena address is missing in the app"),
    ("ent.bloqueado", "el puerto {0} está bloqueado por seguridad", "port {0} is blocked for security"),
    ("ent.principal", "el puerto principal no está en la lista", "the main port is not in the list"),
    ("ent.otro_tunel", "el puerto {0} ya lo usa el túnel de {1}", "port {0} is already used by the {1} tunnel"),
    ("ent.ocupado_1", "el puerto {0} ya está en uso en esta PC", "port {0} is already in use on this PC"),
    ("ent.ocupado_n", "los puertos {0} ya están en uso en esta PC", "ports {0} are already in use on this PC"),
    ("ent.sin_respuesta", "la notebook no respondió a tiempo", "the laptop didn't respond in time"),
    ("ent.sin_ssh", "falta el cliente SSH de Windows", "the Windows SSH client is missing"),
    ("origen.reiniciar", "Reiniciá el programa para que tome la nueva dirección.", "Restart the program for it to use the new address."),
    // Diagnóstico
    ("diag.t.direccion", "Dirección", "Address"),
    ("diag.t.notebook", "Notebook", "Laptop"),
    ("diag.t.version", "Versión", "Version"),
    ("diag.t.tuneles", "Túneles", "Tunnels"),
    ("diag.t.atajos", "Atajos", "Shortcuts"),
    ("diag.t.arranque", "Arranque con Windows", "Start with Windows"),
    ("diag.t.webview2", "WebView2", "WebView2"),
    ("diag.t.config", "Carpeta de configuración", "Settings folder"),
    ("diag.t.consumo", "Consumo", "Usage"),
    ("diag.direccion.falla", "No hay dirección de la notebook guardada", "No laptop address saved"),
    ("diag.direccion.consejo", "Abrí «Cambiar dirección…» en la bandeja y poné la de la notebook.", "Open \"Change address…\" in the tray and enter the laptop's."),
    ("diag.notebook.sin_probar", "Todavía no se probó", "Not tested yet"),
    ("diag.notebook.no_responde", "La notebook no responde", "The laptop is not responding"),
    ("diag.notebook.no_responde_consejo", "Revisá que la notebook esté prendida y que Tailscale esté conectado en esta PC.", "Check that the laptop is on and that Tailscale is connected on this PC."),
    ("diag.notebook.lento", "Responde lento ({0} ms)", "Slow to respond ({0} ms)"),
    ("diag.notebook.lento_consejo", "Puede ser la red o la notebook ocupada; si sigue así, mirá la conexión de Tailscale.", "It could be the network or a busy laptop; if it keeps happening, check the Tailscale connection."),
    ("diag.notebook.ok", "Responde en {0} ms", "Responds in {0} ms"),
    ("diag.version.sin_ficha", "Instalada {0} (no pude ver la de la notebook)", "Installed {0} (couldn't check the laptop's)"),
    ("diag.version.vieja", "Instalada {0}, la notebook tiene {1}", "Installed {0}, the laptop has {1}"),
    ("diag.version.vieja_consejo", "Tocá «Actualizar» en la bandeja, o esperá: se instala sola cuando no estés usando la PC.", "Tap \"Update\" in the tray, or wait: it installs itself when you're not using the PC."),
    ("diag.version.ok", "Instalada {0} (al día)", "Installed {0} (up to date)"),
    ("diag.tuneles.caidos", "{0} abiertos, {1} caídos", "{0} open, {1} down"),
    ("diag.tuneles.caidos_consejo", "Cerrá el entorno desde la ventana Entornos y abrilo de nuevo.", "Close the environment from the Environments window and open it again."),
    ("diag.tuneles.ok", "{0} abiertos", "{0} open"),
    ("diag.atajos.ok", "Todos registrados", "All registered"),
    ("diag.atajos.sin_registrar", "Sin registrar: {0}", "Not registered: {0}"),
    ("diag.atajos.consejo", "Otro programa usa esa combinación: cambiala en «Cambiar atajos…» de la bandeja.", "Another program uses that combination: change it in \"Change shortcuts…\" in the tray."),
    ("diag.arranque.ok", "Prendido", "On"),
    ("diag.arranque.off", "Apagado", "Off"),
    ("diag.arranque.consejo", "Marcá «Arrancar con Windows» en la bandeja para que Colmena esté al prender la PC.", "Check \"Start with Windows\" in the tray so Colmena is ready when the PC turns on."),
    ("diag.webview2.ok", "Versión {0}", "Version {0}"),
    ("diag.webview2.falla", "No se encontró", "Not found"),
    ("diag.webview2.consejo", "Instalá el runtime de WebView2 de Microsoft y reiniciá Colmena.", "Install Microsoft's WebView2 runtime and restart Colmena."),
    ("diag.config.ok", "Se puede escribir", "Writable"),
    ("diag.config.falla", "No se puede escribir", "Not writable"),
    ("diag.config.consejo", "Los cambios no se van a guardar: revisá los permisos de la carpeta de Colmena en AppData.", "Changes won't be saved: check the permissions of the Colmena folder in AppData."),
    ("diag.consumo.sin_medir", "Todavía sin medir", "Not measured yet"),
    ("diag.copia.que_hacer", "Qué hacer", "What to do"),
    ("diag.estado.ok", "ok", "ok"),
    ("diag.estado.aviso", "aviso", "warning"),
    ("diag.estado.falla", "falla", "failure"),
    ("val.origen", "origen inválido", "invalid origin"),
    ("val.direccion", "dirección inválida", "invalid address"),
    ("val.usuario", "usuario inválido", "invalid user"),
    ("nv.titulo", "Navegador de Colmena", "Colmena Browser"),
    ("nv.no_valida", "No es una dirección que se pueda abrir", "That is not an address that can be opened"),
    ("menu.navegador", "Navegador", "Browser"),
    // Pantallas locales (ui/*.html): ver ui/i18n.js, que repite este catálogo del lado del navegador
];

pub fn buscar(clave: &str, idioma: Idioma) -> Option<&'static str> {
    CATALOGO
        .iter()
        .find(|(k, _, _)| *k == clave)
        .map(|(_, es, en)| if idioma == Idioma::En { *en } else { *es })
}

/// El texto de la clave en ese idioma; una clave que no existe devuelve la clave misma.
pub fn texto(clave: &'static str, idioma: Idioma) -> &'static str {
    buscar(clave, idioma).unwrap_or(clave)
}

pub fn t(clave: &'static str) -> &'static str {
    texto(clave, idioma_actual())
}

pub fn rellenar(plantilla: &str, valores: &[&str]) -> String {
    let mut s = plantilla.to_string();
    for (i, v) in valores.iter().enumerate() {
        s = s.replace(&format!("{{{i}}}"), v);
    }
    s
}

/// `texto` con marcadores reemplazados.
pub fn texto_con(clave: &'static str, idioma: Idioma, valores: &[&str]) -> String {
    rellenar(texto(clave, idioma), valores)
}

pub fn t_con(clave: &'static str, valores: &[&str]) -> String {
    texto_con(clave, idioma_actual(), valores)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn marcadores(s: &str) -> Vec<String> {
        let mut v: Vec<String> = (0..6).map(|i| format!("{{{i}}}")).filter(|m| s.contains(m)).collect();
        v.sort();
        v
    }

    #[test]
    fn la_preferencia_auto_vuelve_al_idioma_del_sistema_y_no_guarda_nada() {
        assert_eq!(aplicar_preferencia("auto", Idioma::Es), Some((Idioma::Es, None)));
        assert_eq!(aplicar_preferencia("auto", Idioma::En), Some((Idioma::En, None)));
        assert_eq!(aplicar_preferencia("en", Idioma::Es), Some((Idioma::En, Some("en"))));
        assert_eq!(aplicar_preferencia("es", Idioma::En), Some((Idioma::Es, Some("es"))));
        assert_eq!(aplicar_preferencia("fr", Idioma::Es), None);
        assert_eq!(aplicar_preferencia("", Idioma::Es), None);
    }

    #[test]
    fn claves_unicas_y_ambos_idiomas_con_texto() {
        let mut vistas = HashSet::new();
        for (k, es, en) in CATALOGO {
            assert!(vistas.insert(*k), "clave repetida: {k}");
            assert!(!es.is_empty() && !en.is_empty(), "{k} sin texto");
        }
    }

    #[test]
    fn es_y_en_usan_los_mismos_marcadores() {
        for (k, es, en) in CATALOGO {
            assert_eq!(marcadores(es), marcadores(en), "{k}");
        }
    }

    #[test]
    fn el_ingles_no_es_el_castellano_copiado() {
        let iguales_a_proposito = [
            "accion.colmena", "win.colmena", "menu.monitor_rotulo", "toast.no", "diag.t.webview2",
            "diag.estado.ok",
        ];
        for (k, es, en) in CATALOGO {
            if es == en {
                assert!(iguales_a_proposito.contains(k), "{k} sin traducir");
            }
        }
    }

    #[test]
    fn busca_por_idioma_y_rellena() {
        assert_eq!(texto("menu.salir", Idioma::Es), "Salir");
        assert_eq!(texto("menu.salir", Idioma::En), "Quit");
        assert_eq!(texto("no.existe", Idioma::En), "no.existe");
        assert_eq!(texto_con("tooltip.espera_n", Idioma::En, &["2"]), "2 sessions are waiting for you");
        assert_eq!(texto_con("tooltip.espera_n", Idioma::Es, &["2"]), "2 sesiones te esperan");
    }

    #[test]
    fn idioma_desde_codigo_y_locale() {
        assert_eq!(Idioma::desde_codigo("en"), Some(Idioma::En));
        assert_eq!(Idioma::desde_codigo("es"), Some(Idioma::Es));
        assert_eq!(Idioma::desde_codigo("EN-us"), None);
        assert_eq!(Idioma::desde_locale("en-US"), Idioma::En);
        assert_eq!(Idioma::desde_locale("en_GB.UTF-8"), Idioma::En);
        assert_eq!(Idioma::desde_locale("es-AR"), Idioma::Es);
        assert_eq!(Idioma::desde_locale("pt-BR"), Idioma::Es);
        assert_eq!(Idioma::desde_locale(""), Idioma::Es);
    }
}
