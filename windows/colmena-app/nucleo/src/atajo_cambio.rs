use crate::config::Accion;
use crate::textos::{texto, texto_con, Idioma};

/// Resultado de intentar cambiar el atajo global de una acción.
#[derive(Debug, PartialEq, Eq)]
pub struct CambioAtajo {
    /// Si hay que guardar el atajo nuevo en la config.
    pub guardar: bool,
    /// Atajo que queda activo (y tildado en el menú).
    pub activo: String,
    /// El atajo pedido lo usa otro programa.
    pub ocupado: bool,
}

/// Un atajo nuevo que no se pudo registrar no pisa al anterior.
pub fn decidir_cambio(anterior: &str, nuevo: &str, registro_ok: bool) -> CambioAtajo {
    if registro_ok {
        CambioAtajo { guardar: true, activo: nuevo.to_string(), ocupado: false }
    } else {
        CambioAtajo { guardar: false, activo: anterior.to_string(), ocupado: true }
    }
}

/// Renglón gris de la bandeja: "Piquera: Ctrl+Alt+M".
pub fn linea_bandeja(accion: Accion, atajo: &str) -> String {
    format!("{}: {}", accion.nombre(), atajo)
}

/// Aviso de la bandeja cuando el atajo guardado no se pudo registrar.
pub fn aviso_ocupado(accion: Accion) -> String {
    crate::textos::t_con("atajo.ocupado", &[accion.nombre()])
}

/// Tooltip de la bandeja: aviso de atajo ocupado, sesiones que esperan y reunión, juntos.
pub fn tooltip_bandeja(aviso_atajo: Option<&str>, escuchando: bool, esperan: u32) -> Option<String> {
    tooltip_bandeja_en(aviso_atajo, escuchando, esperan, crate::textos::idioma_actual())
}

pub fn tooltip_bandeja_en(
    aviso_atajo: Option<&str>,
    escuchando: bool,
    esperan: u32,
    idioma: Idioma,
) -> Option<String> {
    let esperan = match esperan {
        0 => None,
        1 => Some(texto("tooltip.espera_1", idioma).to_string()),
        n => Some(texto_con("tooltip.espera_n", idioma, &[&n.to_string()])),
    };
    let lineas: Vec<&str> = [
        aviso_atajo,
        esperan.as_deref(),
        escuchando.then_some(texto("tooltip.reunion", idioma)),
    ]
    .into_iter()
    .flatten()
    .collect();
    (!lineas.is_empty()).then(|| lineas.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tooltip_en_ingles() {
        assert_eq!(
            tooltip_bandeja_en(None, true, 2, Idioma::En).as_deref(),
            Some("2 sessions are waiting for you\nColmena · listening to a meeting")
        );
        assert_eq!(
            tooltip_bandeja_en(None, false, 1, Idioma::En).as_deref(),
            Some("1 session is waiting for you")
        );
    }

    #[test]
    fn tooltip_combina_aviso_y_reunion() {
        assert_eq!(tooltip_bandeja(None, false, 0), None);
        assert_eq!(tooltip_bandeja(Some("A"), false, 0).as_deref(), Some("A"));
        assert_eq!(tooltip_bandeja(None, true, 0).as_deref(), Some("Colmena · escuchando reunión"));
        assert_eq!(
            tooltip_bandeja(Some("A"), true, 0).as_deref(),
            Some("A\nColmena · escuchando reunión")
        );
    }

    #[test]
    fn tooltip_con_sesiones_que_esperan() {
        assert_eq!(tooltip_bandeja(None, false, 1).as_deref(), Some("1 sesión te espera"));
        assert_eq!(tooltip_bandeja(None, false, 3).as_deref(), Some("3 sesiones te esperan"));
        assert_eq!(tooltip_bandeja(None, false, 12).as_deref(), Some("12 sesiones te esperan"));
        assert_eq!(
            tooltip_bandeja(Some("A"), false, 2).as_deref(),
            Some("A\n2 sesiones te esperan")
        );
    }

    #[test]
    fn textos_de_la_bandeja() {
        assert_eq!(linea_bandeja(Accion::Notch, "Ctrl+Alt+M"), "Piquera: Ctrl+Alt+M");
        assert_eq!(linea_bandeja(Accion::Colmena, "Ctrl+Alt+C"), "Colmena: Ctrl+Alt+C");
        assert_eq!(linea_bandeja(Accion::Escribir, "Ctrl+Alt+B"), "Escribir: Ctrl+Alt+B");
        assert_eq!(aviso_ocupado(Accion::Notch), "El atajo de Piquera lo usa otro programa");
    }

    #[test]
    fn indice_sigue_el_orden_de_todas() {
        for (i, a) in Accion::TODAS.into_iter().enumerate() {
            assert_eq!(a.indice(), i);
        }
    }

    #[test]
    fn registro_ok_guarda_y_activa_el_nuevo() {
        let c = decidir_cambio("Ctrl+Alt+N", "Ctrl+Alt+Space", true);
        assert_eq!(c, CambioAtajo { guardar: true, activo: "Ctrl+Alt+Space".into(), ocupado: false });
    }

    #[test]
    fn registro_fallido_no_guarda_y_deja_el_anterior() {
        let c = decidir_cambio("Ctrl+Alt+N", "Ctrl+Alt+Space", false);
        assert_eq!(c, CambioAtajo { guardar: false, activo: "Ctrl+Alt+N".into(), ocupado: true });
    }
}
