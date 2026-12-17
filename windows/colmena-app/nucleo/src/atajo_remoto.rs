//! Cambio de atajos pedido desde Ajustes: validación previa, informe y respuesta.

use crate::atajo_cambio::CambioAtajo;
use crate::atajo_teclas::{atajo_valido, duplicado_de};
use crate::config::{Accion, Atajos};
use crate::textos::{t, t_con};
use serde::Serialize;

/// Por qué no se pudo cambiar un atajo.
#[derive(Debug, PartialEq, Eq)]
pub enum FalloCambio {
    Invalido,
    Duplicado(Accion),
    Guardar(String),
}

impl FalloCambio {
    pub fn texto(&self) -> String {
        match self {
            FalloCambio::Invalido => t("atajo.invalido").to_string(),
            FalloCambio::Duplicado(a) => t_con("atajo.duplicado", &[a.nombre()]),
            FalloCambio::Guardar(e) => e.clone(),
        }
    }
}

/// Mismo orden que el cambio desde la bandeja: forma y después duplicado.
pub fn prevalidar(actuales: &Atajos, accion: Accion, nuevo: &str) -> Result<(), FalloCambio> {
    if !atajo_valido(nuevo) {
        return Err(FalloCambio::Invalido);
    }
    match duplicado_de(actuales, accion, nuevo) {
        Some(otra) => Err(FalloCambio::Duplicado(otra)),
        None => Ok(()),
    }
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct FilaInforme {
    pub accion: &'static str,
    pub atajo: String,
    pub defecto: &'static str,
    pub ocupado: bool,
}

pub fn informe(activo: &[String; Accion::TODAS.len()], ocupado: &[bool; Accion::TODAS.len()]) -> Vec<FilaInforme> {
    (0..Accion::TODAS.len())
        .map(|i| {
            let a = Accion::TODAS[i];
            FilaInforme { accion: a.clave(), atajo: activo[i].clone(), defecto: a.default_atajo(), ocupado: ocupado[i] }
        })
        .collect()
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct RespuestaCambio {
    pub codigo: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub activo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub otra: Option<&'static str>,
    pub atajos: Vec<FilaInforme>,
}

pub fn respuesta_cambio(r: &Result<CambioAtajo, FalloCambio>, atajos: Vec<FilaInforme>) -> RespuestaCambio {
    let (codigo, activo, otra) = match r {
        Ok(c) => (if c.ocupado { "ocupado" } else { "ok" }, Some(c.activo.clone()), None),
        Err(FalloCambio::Invalido) => ("invalido", None, None),
        Err(FalloCambio::Duplicado(a)) => ("duplicado", None, Some(a.clave())),
        Err(FalloCambio::Guardar(_)) => ("fallo_pc", None, None),
    };
    RespuestaCambio { codigo, activo, otra, atajos }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::atajo_cambio::decidir_cambio;

    #[test]
    fn prevalidar_rechaza_invalido_y_duplicado() {
        let a = Atajos::default();
        assert_eq!(prevalidar(&a, Accion::Colmena, "Win+K"), Err(FalloCambio::Invalido));
        assert_eq!(prevalidar(&a, Accion::Colmena, "ctrl+alt+k"), Err(FalloCambio::Invalido));
        assert_eq!(prevalidar(&a, Accion::Colmena, "Ctrl+Alt+M"), Err(FalloCambio::Duplicado(Accion::Notch)));
        assert_eq!(prevalidar(&a, Accion::Colmena, "Ctrl+Alt+N"), Ok(()));
        assert_eq!(prevalidar(&a, Accion::Colmena, "Ctrl+Shift+F12"), Ok(()));
    }

    #[test]
    fn informe_en_orden_con_defectos() {
        let activo = ["Ctrl+Alt+K".to_string(), "Ctrl+Alt+C".into(), "Ctrl+Alt+B".into()];
        let filas = informe(&activo, &[true, false, false]);
        assert_eq!(filas.iter().map(|f| f.accion).collect::<Vec<_>>(), ["notch", "colmena", "escribir"]);
        assert_eq!(filas[0], FilaInforme { accion: "notch", atajo: "Ctrl+Alt+K".into(), defecto: "Ctrl+Alt+M", ocupado: true });
        assert!(!filas[1].ocupado);
    }

    #[test]
    fn respuesta_por_caso() {
        let ok = respuesta_cambio(&Ok(decidir_cambio("Ctrl+Alt+N", "Ctrl+Alt+K", true)), vec![]);
        assert_eq!((ok.codigo, ok.activo.as_deref(), ok.otra), ("ok", Some("Ctrl+Alt+K"), None));
        let ocu = respuesta_cambio(&Ok(decidir_cambio("Ctrl+Alt+N", "Ctrl+Alt+K", false)), vec![]);
        assert_eq!((ocu.codigo, ocu.activo.as_deref()), ("ocupado", Some("Ctrl+Alt+N")));
        let dup = respuesta_cambio(&Err(FalloCambio::Duplicado(Accion::Escribir)), vec![]);
        assert_eq!((dup.codigo, dup.activo, dup.otra), ("duplicado", None, Some("escribir")));
        assert_eq!(respuesta_cambio(&Err(FalloCambio::Invalido), vec![]).codigo, "invalido");
        assert_eq!(respuesta_cambio(&Err(FalloCambio::Guardar("x".into())), vec![]).codigo, "fallo_pc");
    }

    #[test]
    fn respuesta_serializa_sin_campos_vacios() {
        let v = serde_json::to_value(respuesta_cambio(&Err(FalloCambio::Invalido), vec![])).unwrap();
        assert_eq!(v, serde_json::json!({"codigo": "invalido", "atajos": []}));
    }

    #[test]
    fn textos_de_fallo() {
        assert_eq!(FalloCambio::Invalido.texto(), "Esa combinación no sirve");
        assert_eq!(FalloCambio::Duplicado(Accion::Notch).texto(), "Ya lo usa Piquera");
    }
}
