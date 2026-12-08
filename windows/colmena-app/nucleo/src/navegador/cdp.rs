//! Llamadas al protocolo de DevTools que el Navegador puede hacer sobre la página. Solo una lista
//! cerrada: nada que lea cookies o storage ni que corra código arbitrario en la página.

use serde_json::{json, Value};

use super::url::validar_url;
use super::ERR_INVALIDO;

pub const METODOS_PERMITIDOS: &[&str] = &[
    "Page.navigate",
    "Page.getNavigationHistory",
    "Page.navigateToHistoryEntry",
    "Page.getLayoutMetrics",
    "Page.captureScreenshot",
    "Accessibility.getFullAXTree",
    "DOM.getDocument",
    "DOM.describeNode",
    "DOM.getBoxModel",
    "DOM.scrollIntoViewIfNeeded",
    "Input.dispatchMouseEvent",
    "Input.dispatchKeyEvent",
    "Input.insertText",
    "Runtime.enable",
];

pub const MAX_COORD: f64 = 20000.0;
pub const MAX_TEXTO: usize = 4096;

/// key/code, windowsVirtualKeyCode y el texto que escribe (solo Enter).
const TECLAS_CDP: &[(&str, i64, Option<&str>)] = &[
    ("Enter", 13, Some("\r")),
    ("Backspace", 8, None),
    ("Tab", 9, None),
    ("Escape", 27, None),
    ("Delete", 46, None),
    ("ArrowUp", 38, None),
    ("ArrowDown", 40, None),
    ("ArrowLeft", 37, None),
    ("ArrowRight", 39, None),
    ("Home", 36, None),
    ("End", 35, None),
    ("PageUp", 33, None),
    ("PageDown", 34, None),
];

pub const TECLAS: &[&str] = &[
    "Enter", "Backspace", "Tab", "Escape", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End",
    "PageUp", "PageDown",
];

#[derive(Debug, Clone, PartialEq)]
pub struct Llamada {
    pub metodo: &'static str,
    pub params: Value,
}

fn llamada(metodo: &'static str, params: Value) -> Llamada {
    debug_assert!(METODOS_PERMITIDOS.contains(&metodo), "{metodo} fuera de la lista");
    Llamada { metodo, params }
}

pub fn navegar(url: &str) -> Result<Llamada, &'static str> {
    let url = validar_url(url)?;
    Ok(llamada("Page.navigate", json!({ "url": url })))
}

pub fn historial() -> Llamada {
    llamada("Page.getNavigationHistory", json!({}))
}

pub fn ir_a_entrada(id: i64) -> Llamada {
    llamada("Page.navigateToHistoryEntry", json!({ "entryId": id }))
}

pub fn metricas() -> Llamada {
    llamada("Page.getLayoutMetrics", json!({}))
}

/// Lo que se ve: `x`/`y` son `pageX`/`pageY` y `ancho`/`alto` los `clientWidth`/`clientHeight`
/// del `cssVisualViewport` de `Page.getLayoutMetrics` (el clip va en coordenadas del documento).
pub fn captura(x: f64, y: f64, ancho: f64, alto: f64, escala: f64, jpeg: bool) -> Llamada {
    let mut p = json!({
        "format": if jpeg { "jpeg" } else { "png" },
        "clip": { "x": x, "y": y, "width": ancho, "height": alto, "scale": escala },
        "captureBeyondViewport": false,
    });
    if jpeg {
        p["quality"] = json!(80);
    }
    llamada("Page.captureScreenshot", p)
}

pub fn arbol_ax() -> Llamada {
    llamada("Accessibility.getFullAXTree", json!({}))
}

pub fn documento() -> Llamada {
    llamada("DOM.getDocument", json!({ "depth": -1, "pierce": true }))
}

pub fn describir(backend_id: i64) -> Llamada {
    llamada("DOM.describeNode", json!({ "backendNodeId": backend_id }))
}

pub fn caja(backend_id: i64) -> Llamada {
    llamada("DOM.getBoxModel", json!({ "backendNodeId": backend_id }))
}

pub fn asomar(backend_id: i64) -> Llamada {
    llamada("DOM.scrollIntoViewIfNeeded", json!({ "backendNodeId": backend_id }))
}

pub fn coord_valida(v: f64) -> bool {
    v.is_finite() && (0.0..=MAX_COORD).contains(&v)
}

pub fn clic(x: f64, y: f64) -> Result<[Llamada; 3], &'static str> {
    if !coord_valida(x) || !coord_valida(y) {
        return Err(ERR_INVALIDO);
    }
    let m = |tipo: &str, boton: &str, clics: u8| {
        llamada("Input.dispatchMouseEvent", json!({ "type": tipo, "x": x, "y": y, "button": boton, "clickCount": clics }))
    };
    Ok([m("mouseMoved", "none", 0), m("mousePressed", "left", 1), m("mouseReleased", "left", 1)])
}

pub fn tecla(nombre: &str) -> Option<[Llamada; 2]> {
    let &(key, vk, texto) = TECLAS_CDP.iter().find(|(k, _, _)| *k == nombre)?;
    let base = json!({ "key": key, "code": key, "windowsVirtualKeyCode": vk });
    let mut abajo = base.clone();
    abajo["type"] = json!(if texto.is_some() { "keyDown" } else { "rawKeyDown" });
    if let Some(t) = texto {
        abajo["text"] = json!(t);
    }
    let mut arriba = base;
    arriba["type"] = json!("keyUp");
    Some([llamada("Input.dispatchKeyEvent", abajo), llamada("Input.dispatchKeyEvent", arriba)])
}

pub fn texto_valido(texto: &str) -> bool {
    !texto.is_empty() && texto.chars().count() <= MAX_TEXTO && !texto.chars().any(char::is_control)
}

pub fn escribir(texto: &str) -> Result<Llamada, &'static str> {
    if !texto_valido(texto) {
        return Err(ERR_INVALIDO);
    }
    Ok(llamada("Input.insertText", json!({ "text": texto })))
}

pub fn consola_on() -> Llamada {
    llamada("Runtime.enable", json!({}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solo_metodos_de_la_lista() {
        for prohibido in ["Runtime.evaluate", "Runtime.callFunctionOn", "Network.getCookies", "Storage.getCookies", "Target.createTarget", "Browser.close", "Emulation.setUserAgentOverride"] {
            assert!(!METODOS_PERMITIDOS.contains(&prohibido));
        }
        for ll in [historial(), metricas(), arbol_ax(), documento(), consola_on(), captura(0.0, 0.0, 800.0, 600.0, 1.0, false)] {
            assert!(METODOS_PERMITIDOS.contains(&ll.metodo));
        }
    }

    #[test]
    fn navegar_valida_la_url() {
        assert!(navegar("javascript:alert(1)").is_err());
        assert_eq!(navegar("http://localhost:1/").unwrap().params["url"], "http://localhost:1/");
    }

    #[test]
    fn clic_mueve_aprieta_y_suelta() {
        let [m, p, r] = clic(10.0, 20.0).unwrap();
        assert_eq!(
            (m.params["type"].as_str(), p.params["type"].as_str(), r.params["type"].as_str()),
            (Some("mouseMoved"), Some("mousePressed"), Some("mouseReleased"))
        );
        assert_eq!(p.params["clickCount"], 1);
        assert!(clic(-1.0, 0.0).is_err());
        assert!(clic(f64::NAN, 0.0).is_err());
    }

    #[test]
    fn tecla_enter_escribe_retorno() {
        let [a, b] = tecla("Enter").unwrap();
        assert_eq!(a.params["text"], "\r");
        assert_eq!(b.params["type"], "keyUp");
        assert!(tecla("F12").is_none());
    }

    #[test]
    fn escribir_sin_control_y_con_tope() {
        assert!(escribir("hola\u{1b}").is_err());
        assert!(escribir(&"a".repeat(4097)).is_err());
        assert!(escribir("").is_err());
    }

    #[test]
    fn captura_de_lo_que_se_ve_aunque_este_scrolleada() {
        let ll = captura(0.0, 300.0, 800.0, 600.0, 1.0, false);
        assert_eq!((ll.params["clip"]["x"].as_f64(), ll.params["clip"]["y"].as_f64()), (Some(0.0), Some(300.0)));
    }
}
