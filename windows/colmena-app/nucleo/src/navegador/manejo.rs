//! Quién maneja el Navegador y si Ando lo frenó, más los últimos mensajes de la consola.
//! Vive en la app de la PC: reiniciar la app vuelve a permitir.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use super::ERR_FRENADO;

/// Sin pedidos de manejo por este tiempo, la barra deja de decir «Claude está manejando».
pub const INACTIVIDAD: Duration = Duration::from_secs(120);
pub const CONSOLA_MAX: usize = 50;
pub const CONSOLA_TEXTO_MAX: usize = 500;

#[derive(Debug, Default)]
pub struct EstadoManejo {
    frenado: bool,
    dueno: Option<(String, Instant)>,
}

impl EstadoManejo {
    /// Con Frenar, las órdenes que cambian la página se rechazan; las de mirar siguen.
    pub fn puede(&self, manejo: bool) -> Result<(), &'static str> {
        if manejo && self.frenado {
            Err(ERR_FRENADO)
        } else {
            Ok(())
        }
    }

    pub fn al_manejar(&mut self, sesion: &str, ahora: Instant) {
        self.dueno = Some((sesion.to_string(), ahora));
    }

    pub fn frenar(&mut self) {
        self.frenado = true;
        self.dueno = None;
    }

    pub fn permitir(&mut self) {
        self.frenado = false;
    }

    pub fn frenado(&self) -> bool {
        self.frenado
    }

    /// Sesión que se muestra en la barra mientras maneja.
    pub fn aviso(&self, ahora: Instant) -> Option<String> {
        let (sesion, desde) = self.dueno.as_ref()?;
        (ahora.saturating_duration_since(*desde) <= INACTIVIDAD).then(|| sesion.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MensajeConsola {
    pub nivel: String,
    pub texto: String,
}

#[derive(Debug, Default)]
pub struct Consola {
    mensajes: VecDeque<MensajeConsola>,
}

fn texto_arg(a: &Value) -> Option<String> {
    match a.get("value") {
        Some(Value::String(s)) => Some(s.clone()),
        Some(v) if !v.is_null() => Some(v.to_string()),
        _ => a.get("description").and_then(Value::as_str).map(str::to_string),
    }
}

impl Consola {
    /// Eventos `Runtime.consoleAPICalled` y `Runtime.exceptionThrown`; los demás se ignoran.
    pub fn agregar(&mut self, evento: &str, params: &Value) {
        let (nivel, texto) = match evento {
            "Runtime.consoleAPICalled" => {
                let nivel = params.get("type").and_then(Value::as_str).unwrap_or("log");
                let partes: Vec<String> =
                    params.get("args").and_then(Value::as_array).into_iter().flatten().filter_map(texto_arg).collect();
                (nivel.to_string(), partes.join(" "))
            }
            "Runtime.exceptionThrown" => {
                let d = params.get("exceptionDetails");
                let texto = d
                    .and_then(|d| d.get("exception"))
                    .and_then(|e| e.get("description"))
                    .and_then(Value::as_str)
                    .or_else(|| d.and_then(|d| d.get("text")).and_then(Value::as_str))
                    .unwrap_or("");
                ("error".to_string(), texto.to_string())
            }
            _ => return,
        };
        if self.mensajes.len() == CONSOLA_MAX {
            self.mensajes.pop_front();
        }
        let nivel: String = nivel.chars().take(20).collect();
        self.mensajes.push_back(MensajeConsola { nivel, texto: texto.chars().take(CONSOLA_TEXTO_MAX).collect() });
    }

    pub fn ultimos(&self) -> Vec<MensajeConsola> {
        self.mensajes.iter().cloned().collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::navegador::ERR_FRENADO;
    use serde_json::json;

    #[test]
    fn frenado_bloquea_manejo_no_mirar() {
        let mut e = EstadoManejo::default();
        e.frenar();
        assert_eq!(e.puede(true), Err(ERR_FRENADO));
        assert_eq!(e.puede(false), Ok(()));
        assert!(e.frenado());
        e.permitir();
        assert_eq!(e.puede(true), Ok(()));
    }

    #[test]
    fn frenar_saca_el_aviso() {
        let t = Instant::now();
        let mut e = EstadoManejo::default();
        e.al_manejar("w1:p1 · Tienda", t);
        assert_eq!(e.aviso(t).as_deref(), Some("w1:p1 · Tienda"));
        e.frenar();
        assert_eq!(e.aviso(t), None);
    }

    #[test]
    fn aviso_vence_a_los_120_s() {
        let t = Instant::now();
        let mut e = EstadoManejo::default();
        e.al_manejar("s", t);
        assert_eq!(e.aviso(t + INACTIVIDAD + Duration::from_secs(1)), None);
    }

    #[test]
    fn consola_guarda_los_ultimos_50() {
        let mut c = Consola::default();
        for i in 0..60 {
            c.agregar("Runtime.consoleAPICalled", &json!({"type": "log", "args": [{"type": "string", "value": format!("m{i}")}]}));
        }
        let u = c.ultimos();
        assert_eq!(u.len(), 50);
        assert_eq!(u[49].texto, "m59");
        c.agregar("Runtime.exceptionThrown", &json!({"exceptionDetails": {"text": "Uncaught", "exception": {"description": "Error: x"}}}));
        assert_eq!(c.ultimos().last().unwrap().nivel, "error");
        assert_eq!(c.ultimos().last().unwrap().texto, "Error: x");
    }

    #[test]
    fn consola_recorta_y_descarta_otros_eventos() {
        let mut c = Consola::default();
        c.agregar("Page.loadEventFired", &json!({}));
        assert!(c.ultimos().is_empty());
        c.agregar("Runtime.consoleAPICalled", &json!({"type": "warning", "args": [{"type": "string", "value": "z".repeat(900)}, {"type": "number", "value": 3}]}));
        let m = &c.ultimos()[0];
        assert_eq!(m.nivel, "warning");
        assert_eq!(m.texto.chars().count(), 500);
    }
}
