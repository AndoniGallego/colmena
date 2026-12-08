//! Lectura de la página para la sesión: texto visible y elementos manejables numerados, a partir del
//! árbol de accesibilidad. Nunca devuelve lo que hay en un campo de contraseña.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::Value;

pub const TEXTO_MAX: usize = 20_000;
pub const ELEMENTOS_MAX: usize = 300;
pub const NOMBRE_MAX: usize = 200;

const ROLES: &[&str] = &[
    "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "menuitem", "tab", "switch", "slider",
    "option", "listbox", "spinbutton",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Elemento {
    pub n: u32,
    pub rol: String,
    pub nombre: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valor: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Lectura {
    pub texto: String,
    pub elementos: Vec<Elemento>,
    /// `backendDOMNodeId` de cada elemento: `nodos[n - 1]`.
    pub nodos: Vec<i64>,
}

fn recortar(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

fn valor_ax<'a>(nodo: &'a Value, clave: &str) -> Option<&'a str> {
    nodo.get(clave)?.get("value")?.as_str()
}

fn backend(nodo: &Value) -> Option<i64> {
    nodo.get("backendDOMNodeId").and_then(Value::as_i64)
}

/// Nodos del árbol AX en orden (recorrido en profundidad desde el primero), sin los hijos de un
/// campo de contraseña. Devuelve cada nodo con si es un campo de contraseña.
fn en_orden<'a>(ax: &'a Value, passwords: &HashSet<i64>) -> Vec<(&'a Value, bool)> {
    let Some(nodos) = ax.get("nodes").and_then(Value::as_array) else {
        return Vec::new();
    };
    let por_id: HashMap<&str, &Value> =
        nodos.iter().filter_map(|n| Some((n.get("nodeId")?.as_str()?, n))).collect();
    let mut vistos: HashSet<&str> = HashSet::new();
    let mut salida = Vec::new();
    let mut pila: Vec<&Value> = nodos.first().into_iter().collect();
    while let Some(n) = pila.pop() {
        if let Some(id) = n.get("nodeId").and_then(Value::as_str) {
            if !vistos.insert(id) {
                continue;
            }
        }
        let es_pw = backend(n).is_some_and(|b| passwords.contains(&b));
        salida.push((n, es_pw));
        if es_pw {
            continue;
        }
        if let Some(hijos) = n.get("childIds").and_then(Value::as_array) {
            for h in hijos.iter().rev().filter_map(Value::as_str) {
                if let Some(&hijo) = por_id.get(h) {
                    pila.push(hijo);
                }
            }
        }
    }
    salida
}

pub fn armar_lectura(ax: &Value, doc: &Value) -> Lectura {
    let passwords = ids_password(doc);
    let mut l = Lectura::default();
    let mut largo = 0usize;
    let mut anterior = String::new();
    for (n, es_pw) in en_orden(ax, &passwords) {
        if n.get("ignored").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        let rol = valor_ax(n, "role").unwrap_or("");
        let nombre = valor_ax(n, "name").unwrap_or("").trim();
        if rol == "StaticText" && !es_pw {
            if nombre.is_empty() || nombre == anterior || largo >= TEXTO_MAX {
                continue;
            }
            let sep = usize::from(!l.texto.is_empty());
            let cabe = TEXTO_MAX.saturating_sub(largo + sep);
            if cabe == 0 {
                largo = TEXTO_MAX;
                continue;
            }
            if sep == 1 {
                l.texto.push('\n');
            }
            let trozo = recortar(nombre, cabe);
            largo += sep + trozo.chars().count();
            l.texto.push_str(&trozo);
            anterior = nombre.to_string();
            continue;
        }
        if !ROLES.contains(&rol) || l.elementos.len() >= ELEMENTOS_MAX {
            continue;
        }
        let Some(b) = backend(n) else { continue };
        let valor = if es_pw { None } else { valor_ax(n, "value").filter(|v| !v.is_empty()).map(|v| recortar(v, NOMBRE_MAX)) };
        l.elementos.push(Elemento {
            n: l.elementos.len() as u32 + 1,
            rol: rol.to_string(),
            nombre: recortar(nombre, NOMBRE_MAX),
            valor,
        });
        l.nodos.push(b);
    }
    l
}

/// `INPUT` con `type=password` (sin importar mayúsculas ni espacios).
pub fn es_password(nodo: &Value) -> bool {
    let es_input = nodo.get("nodeName").and_then(Value::as_str).is_some_and(|n| n.eq_ignore_ascii_case("input"));
    if !es_input {
        return false;
    }
    let Some(attrs) = nodo.get("attributes").and_then(Value::as_array) else {
        return false;
    };
    attrs.chunks(2).any(|par| {
        let (Some(k), Some(v)) = (par.first().and_then(Value::as_str), par.get(1).and_then(Value::as_str)) else {
            return false;
        };
        k.eq_ignore_ascii_case("type") && v.trim().eq_ignore_ascii_case("password")
    })
}

/// `backendNodeId` de todos los campos de contraseña del documento, con iframes y shadow DOM
/// (`DOM.getDocument` con `depth: -1, pierce: true`).
pub fn ids_password(doc: &Value) -> HashSet<i64> {
    let mut ids = HashSet::new();
    let mut pila: Vec<&Value> = doc.get("root").into_iter().collect();
    while let Some(n) = pila.pop() {
        if es_password(n) {
            if let Some(b) = n.get("backendNodeId").and_then(Value::as_i64) {
                ids.insert(b);
            }
        }
        for clave in ["children", "shadowRoots", "pseudoElements"] {
            if let Some(hijos) = n.get(clave).and_then(Value::as_array) {
                pila.extend(hijos.iter());
            }
        }
        for clave in ["contentDocument", "templateContent"] {
            if let Some(d) = n.get(clave) {
                pila.push(d);
            }
        }
    }
    ids
}

/// Nodo con el foco en el árbol AX (`focused: true`).
pub fn foco(ax: &Value) -> Option<i64> {
    ax.get("nodes")?.as_array()?.iter().find_map(|n| {
        let enfocado = n.get("properties")?.as_array()?.iter().any(|p| {
            p.get("name").and_then(Value::as_str) == Some("focused")
                && p.get("value").and_then(|v| v.get("value")).and_then(Value::as_bool) == Some(true)
        });
        if enfocado {
            backend(n)
        } else {
            None
        }
    })
}

/// Lista blanca para `escribir`: INPUT de texto (no contraseña), TEXTAREA o contenteditable. Un IFRAME,
/// el documento o cualquier otra cosa no, porque el foco real puede estar adentro (en un campo de contraseña).
pub fn admite_texto(nodo: &Value) -> bool {
    let nombre = nodo.get("nodeName").and_then(Value::as_str).unwrap_or("");
    let attr = |clave: &str| {
        nodo.get("attributes").and_then(Value::as_array).and_then(|a| {
            a.chunks(2).find_map(|par| {
                let k = par.first().and_then(Value::as_str)?;
                k.eq_ignore_ascii_case(clave).then(|| par.get(1).and_then(Value::as_str).unwrap_or("").trim().to_ascii_lowercase())
            })
        })
    };
    if nombre.eq_ignore_ascii_case("textarea") {
        return true;
    }
    if nombre.eq_ignore_ascii_case("input") {
        let tipo = attr("type").unwrap_or_default();
        return matches!(tipo.as_str(), "" | "text" | "search" | "email" | "url" | "tel" | "number");
    }
    attr("contenteditable").is_some_and(|v| matches!(v.as_str(), "" | "true" | "plaintext-only"))
}

/// Centro de un quad de `DOM.getBoxModel` (`[x1, y1, …, x4, y4]`).
pub fn centro(quad: &[f64]) -> Option<(f64, f64)> {
    if quad.len() != 8 || quad.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let x = (quad[0] + quad[2] + quad[4] + quad[6]) / 4.0;
    let y = (quad[1] + quad[3] + quad[5] + quad[7]) / 4.0;
    Some((x, y))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn nodo(id: &str, rol: &str, nombre: &str, hijos: &[&str], backend: i64) -> Value {
        json!({"nodeId": id, "ignored": false, "role": {"type": "role", "value": rol}, "name": {"type": "computedString", "value": nombre}, "childIds": hijos, "backendDOMNodeId": backend})
    }

    fn ax_con_boton_y_texto() -> Value {
        json!({"nodes": [
            nodo("1", "RootWebArea", "Tienda", &["2", "3"], 1),
            nodo("2", "StaticText", "Ofertas de hoy", &[], 10),
            nodo("3", "button", "Comprar", &["4"], 42),
            nodo("4", "StaticText", "Comprar", &[], 43),
        ]})
    }

    fn ax_con_textbox(backend: i64, valor: &str) -> Value {
        let mut caja = nodo("2", "textbox", "Clave", &["3"], backend);
        caja["value"] = json!({"type": "string", "value": valor});
        json!({"nodes": [nodo("1", "RootWebArea", "Login", &["2"], 1), caja, nodo("3", "StaticText", valor, &[], backend + 1)]})
    }

    fn ax_con_n_botones(n: usize) -> Value {
        let ids: Vec<String> = (0..n).map(|i| format!("b{i}")).collect();
        let hijos: Vec<&str> = ids.iter().map(String::as_str).collect();
        let mut nodos = vec![nodo("1", "RootWebArea", "", &hijos, 1)];
        for (i, id) in ids.iter().enumerate() {
            nodos.push(nodo(id, "button", &format!("Botón {i} {}", "x".repeat(100)), &[], 100 + i as i64));
        }
        nodos.push(nodo("t", "StaticText", &"y".repeat(TEXTO_MAX + 10), &[], 9));
        json!({ "nodes": nodos })
    }

    fn doc_vacio() -> Value {
        json!({"root": {"nodeId": 1, "backendNodeId": 1, "nodeName": "#document", "children": []}})
    }

    fn doc_con_input(tipo: &str, backend: i64) -> Value {
        json!({"root": {"nodeId": 1, "backendNodeId": 1, "nodeName": "#document", "children": [
            {"nodeId": 2, "backendNodeId": 2, "nodeName": "HTML", "children": [
                {"nodeId": 3, "backendNodeId": backend, "nodeName": "INPUT", "attributes": ["type", tipo, "name", "clave"]}
            ]}
        ]}})
    }

    #[test]
    fn arma_texto_y_elementos_numerados() {
        let l = armar_lectura(&ax_con_boton_y_texto(), &doc_vacio());
        assert_eq!(l.elementos[0], Elemento { n: 1, rol: "button".into(), nombre: "Comprar".into(), valor: None });
        assert!(l.texto.contains("Ofertas de hoy"));
        assert_eq!(l.nodos, vec![42]);
    }

    #[test]
    fn password_sin_valor_ni_texto() {
        let doc = doc_con_input("password", 77);
        let l = armar_lectura(&ax_con_textbox(77, "secreto"), &doc);
        assert_eq!(l.elementos[0].valor, None);
        assert!(!l.texto.contains("secreto"));
        assert!(ids_password(&doc).contains(&77));
    }

    #[test]
    fn textbox_comun_muestra_su_valor() {
        let l = armar_lectura(&ax_con_textbox(77, "hola"), &doc_con_input("text", 77));
        assert_eq!(l.elementos[0].valor.as_deref(), Some("hola"));
    }

    #[test]
    fn es_password_ignora_mayusculas() {
        assert!(es_password(&json!({"nodeName": "INPUT", "attributes": ["type", "PassWord"]})));
        assert!(!es_password(&json!({"nodeName": "INPUT", "attributes": ["type", "text"]})));
    }

    #[test]
    fn password_dentro_de_un_iframe() {
        let doc = json!({"root": {"nodeName": "#document", "backendNodeId": 1, "children": [
            {"nodeName": "IFRAME", "backendNodeId": 5, "contentDocument": {"nodeName": "#document", "backendNodeId": 6, "children": [
                {"nodeName": "input", "backendNodeId": 88, "attributes": ["TYPE", " password "]}
            ]}}
        ]}});
        assert!(ids_password(&doc).contains(&88));
    }

    #[test]
    fn foco_sin_nodo_es_sin_foco() {
        assert_eq!(foco(&json!({"nodes": []})), None);
        let mut ax = ax_con_textbox(77, "x");
        ax["nodes"][1]["properties"] = json!([{"name": "focused", "value": {"type": "booleanOrUndefined", "value": true}}]);
        assert_eq!(foco(&ax), Some(77));
    }

    #[test]
    fn recorta_a_los_topes() {
        let l = armar_lectura(&ax_con_n_botones(400), &doc_vacio());
        assert_eq!(l.elementos.len(), ELEMENTOS_MAX);
        assert!(l.texto.chars().count() <= TEXTO_MAX);
        assert!(l.elementos.iter().all(|e| e.nombre.chars().count() <= NOMBRE_MAX));
    }

    #[test]
    fn centro_del_quad() {
        assert_eq!(centro(&[0.0, 0.0, 10.0, 0.0, 10.0, 20.0, 0.0, 20.0]), Some((5.0, 10.0)));
        assert_eq!(centro(&[1.0]), None);
    }

    #[test]
    fn solo_se_escribe_en_campos_de_texto() {
        assert!(admite_texto(&json!({"nodeName": "INPUT", "attributes": ["type", "text"]})));
        assert!(admite_texto(&json!({"nodeName": "INPUT", "attributes": []})));
        assert!(admite_texto(&json!({"nodeName": "TEXTAREA"})));
        assert!(admite_texto(&json!({"nodeName": "DIV", "attributes": ["contenteditable", ""]})));
        assert!(admite_texto(&json!({"nodeName": "DIV", "attributes": ["contentEditable", "true"]})));
        assert!(!admite_texto(&json!({"nodeName": "DIV", "attributes": ["contenteditable", "false"]})));
        for otro in ["IFRAME", "FRAME", "#document", "BODY", "HTML", "BUTTON"] {
            assert!(!admite_texto(&json!({"nodeName": otro})), "{otro}");
        }
        assert!(!admite_texto(&json!({"nodeName": "INPUT", "attributes": ["type", " PASSWORD"]})));
        assert!(!admite_texto(&json!({"nodeName": "INPUT", "attributes": ["type", "checkbox"]})));
    }
}
