//! Órdenes que manda una sesión de Claude al Navegador, validadas antes de tocar la página.

use serde_json::Value;

use super::cdp::{coord_valida, texto_valido, TECLAS};
use super::url::validar_url;
use super::ERR_INVALIDO;

pub const LECTURA_ID_MAX: usize = 64;

#[derive(Debug, Clone, PartialEq)]
pub enum Objetivo {
    /// Elemento `n` de la lectura `lectura` (el id que devolvió `leer`).
    Indice { n: u32, lectura: String },
    Punto { x: f64, y: f64 },
}

#[derive(Debug, Clone, PartialEq)]
pub enum OrdenNavegador {
    Estado,
    Ir { url: String },
    Leer,
    Captura,
    Clic(Objetivo),
    Escribir { texto: String },
    Tecla { nombre: String },
    Atras,
    Consola,
}

fn texto_arg<'a>(args: &'a Value, clave: &str) -> Result<&'a str, &'static str> {
    args.get(clave).and_then(Value::as_str).ok_or(ERR_INVALIDO)
}

impl OrdenNavegador {
    pub fn desde(op: &str, args: &Value) -> Result<OrdenNavegador, &'static str> {
        Ok(match op {
            "estado" => Self::Estado,
            "leer" => Self::Leer,
            "captura" => Self::Captura,
            "atras" => Self::Atras,
            "consola" => Self::Consola,
            "ir" => Self::Ir { url: validar_url(texto_arg(args, "url")?)? },
            "escribir" => {
                let texto = texto_arg(args, "texto")?;
                if !texto_valido(texto) {
                    return Err(ERR_INVALIDO);
                }
                Self::Escribir { texto: texto.to_string() }
            }
            "tecla" => {
                let nombre = texto_arg(args, "nombre")?;
                if !TECLAS.contains(&nombre) {
                    return Err(ERR_INVALIDO);
                }
                Self::Tecla { nombre: nombre.to_string() }
            }
            "clic" => Self::Clic(objetivo(args)?),
            _ => return Err(ERR_INVALIDO),
        })
    }

    /// Las que cambian la página: solo en páginas locales y no con Frenar.
    pub fn es_manejo(&self) -> bool {
        matches!(self, Self::Ir { .. } | Self::Clic(_) | Self::Escribir { .. } | Self::Tecla { .. } | Self::Atras)
    }
}

fn objetivo(args: &Value) -> Result<Objetivo, &'static str> {
    if let Some(n) = args.get("n") {
        let n = n.as_u64().filter(|n| (1..=u32::MAX as u64).contains(n)).ok_or(ERR_INVALIDO)? as u32;
        let lectura = texto_arg(args, "lectura")?;
        if lectura.is_empty() || lectura.len() > LECTURA_ID_MAX || !lectura.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return Err(ERR_INVALIDO);
        }
        return Ok(Objetivo::Indice { n, lectura: lectura.to_string() });
    }
    let (Some(x), Some(y)) = (args.get("x").and_then(Value::as_f64), args.get("y").and_then(Value::as_f64)) else {
        return Err(ERR_INVALIDO);
    };
    if !coord_valida(x) || !coord_valida(y) {
        return Err(ERR_INVALIDO);
    }
    Ok(Objetivo::Punto { x, y })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn orden_desde_args() {
        assert!(matches!(OrdenNavegador::desde("clic", &json!({"n": 3, "lectura": "abc"})), Ok(OrdenNavegador::Clic(Objetivo::Indice { n: 3, .. }))));
        assert!(matches!(OrdenNavegador::desde("clic", &json!({"x": 5, "y": 6})), Ok(OrdenNavegador::Clic(Objetivo::Punto { .. }))));
        assert_eq!(OrdenNavegador::desde("borrar", &json!({})).err(), Some(ERR_INVALIDO));
        assert_eq!(OrdenNavegador::desde("tecla", &json!({"nombre": "F12"})).err(), Some(ERR_INVALIDO));
        assert!(OrdenNavegador::desde("ir", &json!({"url": "http://localhost/"})).unwrap().es_manejo());
        assert!(!OrdenNavegador::Leer.es_manejo());
    }
}
