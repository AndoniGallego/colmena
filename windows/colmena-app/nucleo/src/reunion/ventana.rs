//! Posición y tamaño de la ventana "Reunión" que se recuerdan entre aperturas.

use serde::{Deserialize, Serialize};

use crate::posicion::Rect;

/// Tamaño inicial lógico de la ventana la primera vez.
pub const TAMANO_INICIAL: (f64, f64) = (420.0, 640.0);
pub const ANCHO_MIN: u32 = 280;
pub const ALTO_MIN: u32 = 240;
const MAXIMO: u32 = 10_000;
/// Cuánto de la barra de título tiene que caer dentro de un monitor para poder agarrar la ventana.
const VISIBLE_MIN: i64 = 80;

/// Posición y tamaño en píxeles físicos.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct VentanaGuardada {
    pub x: i32,
    pub y: i32,
    pub ancho: u32,
    pub alto: u32,
}

/// Lo guardado, si sirve: tamaño razonable y la barra de título a la vista en algún monitor.
/// `None` deja la ventana en su tamaño inicial y donde el sistema la ponga.
pub fn recordada(guardada: Option<VentanaGuardada>, monitores: &[Rect]) -> Option<VentanaGuardada> {
    let v = guardada?;
    if !(ANCHO_MIN..=MAXIMO).contains(&v.ancho) || !(ALTO_MIN..=MAXIMO).contains(&v.alto) {
        return None;
    }
    let (x1, x2) = (i64::from(v.x), i64::from(v.x) + i64::from(v.ancho));
    let y = i64::from(v.y);
    let a_la_vista = monitores.iter().any(|m| {
        let (mx, my) = (i64::from(m.x), i64::from(m.y));
        let ancho_visible = x2.min(mx + i64::from(m.ancho)) - x1.max(mx);
        y >= my && y < my + i64::from(m.alto) - VISIBLE_MIN && ancho_visible >= VISIBLE_MIN
    });
    a_la_vista.then_some(v)
}

/// Alto lógico mínimo que acepta la ventana achicada (la barra sola).
pub const ALTO_ACHICADO_MIN: f64 = 40.0;
const ESCALA_MAX: f64 = 8.0;

/// Alto achicado que pide la página (px lógicos) en píxeles físicos según la escala del monitor.
/// Solo entre `ALTO_ACHICADO_MIN` y `ALTO_MIN`: achicada nunca es más alta que la ventana abierta más chica.
pub fn alto_achicado(logico: f64, escala: f64) -> Result<u32, String> {
    if !logico.is_finite() || !(ALTO_ACHICADO_MIN..=f64::from(ALTO_MIN)).contains(&logico) {
        return Err("alto inválido".into());
    }
    if !escala.is_finite() || escala <= 0.0 || escala > ESCALA_MAX {
        return Err("escala inválida".into());
    }
    Ok((logico * escala).ceil() as u32)
}

/// Lo que se recuerda: achicada (`alto_abierto` con valor) vale el alto que tenía abierta.
pub fn a_guardar(actual: VentanaGuardada, alto_abierto: Option<u32>) -> VentanaGuardada {
    match alto_abierto {
        Some(alto) => VentanaGuardada { alto, ..actual },
        None => actual,
    }
}

/// Alto físico al volver a abrirla; `None` si no estaba achicada (no hay nada que hacer).
pub fn alto_al_abrir(abierto: Option<u32>, min_fisico: u32) -> Option<u32> {
    abierto.map(|a| a.max(min_fisico))
}

/// Alto abierto a recordar al achicar: el que ya había (achicada dos veces) o el actual.
pub fn abierto_al_achicar(previo: Option<u32>, alto_actual: u32) -> Option<u32> {
    previo.or(Some(alto_actual))
}

/// Lo que queda recordado después de intentar achicar: si la ventana falló, el valor de antes.
pub fn abierto_tras_achicar(previo: Option<u32>, nuevo: Option<u32>, ok: bool) -> Option<u32> {
    if ok {
        nuevo
    } else {
        previo
    }
}

/// Lo que queda recordado después de intentar agrandar: solo se olvida si la ventana volvió bien.
pub fn abierto_tras_agrandar(guardado: Option<u32>, ok: bool) -> Option<u32> {
    if ok {
        None
    } else {
        guardado
    }
}

/// Achicar solo con la ventana en su lugar (no volando ni en el notch); volver a abrirla siempre se puede
/// (la página lo pide al montarse).
pub fn puede_achicar(lugar: super::vuelo::Lugar, achicada: bool) -> bool {
    !achicada || lugar == super::vuelo::Lugar::Normal
}

#[cfg(test)]
mod tests {
    use super::*;

    const M: Rect = Rect { x: 0, y: 0, ancho: 1920, alto: 1080 };
    const V: VentanaGuardada = VentanaGuardada { x: 100, y: 80, ancho: 500, alto: 700 };

    #[test]
    fn devuelve_lo_guardado_si_esta_a_la_vista() {
        assert_eq!(recordada(Some(V), &[M]), Some(V));
    }

    #[test]
    fn sin_nada_guardado_no_hay_nada_que_recordar() {
        assert_eq!(recordada(None, &[M]), None);
    }

    #[test]
    fn un_monitor_que_ya_no_esta_descarta_la_posicion() {
        let v = VentanaGuardada { x: 2500, ..V };
        assert_eq!(recordada(Some(v), &[M]), None);
    }

    #[test]
    fn en_un_segundo_monitor_sigue_valida() {
        let m2 = Rect { x: 1920, y: 0, ancho: 1280, alto: 1024 };
        let v = VentanaGuardada { x: 2500, ..V };
        assert_eq!(recordada(Some(v), &[M, m2]), Some(v));
    }

    #[test]
    fn con_la_barra_de_titulo_fuera_de_pantalla_se_descarta() {
        let v = VentanaGuardada { y: -400, ..V };
        assert_eq!(recordada(Some(v), &[M]), None);
    }

    #[test]
    fn un_tamano_absurdo_se_descarta() {
        assert_eq!(recordada(Some(VentanaGuardada { ancho: 10, ..V }), &[M]), None);
        assert_eq!(recordada(Some(VentanaGuardada { alto: 20_000, ..V }), &[M]), None);
    }

    #[test]
    fn el_alto_achicado_pasa_a_fisicos_segun_la_escala() {
        assert_eq!(alto_achicado(80.0, 1.0), Ok(80));
        assert_eq!(alto_achicado(80.0, 1.5), Ok(120));
        assert_eq!(alto_achicado(80.0, 1.25), Ok(100));
        assert_eq!(alto_achicado(80.5, 1.25), Ok(101));
    }

    #[test]
    fn un_alto_achicado_fuera_de_rango_se_rechaza() {
        assert!(alto_achicado(10.0, 1.0).is_err());
        assert!(alto_achicado(f64::from(ALTO_MIN) + 1.0, 1.0).is_err());
        assert!(alto_achicado(f64::NAN, 1.0).is_err());
        assert!(alto_achicado(80.0, 0.0).is_err());
        assert!(alto_achicado(80.0, f64::INFINITY).is_err());
    }

    #[test]
    fn achicada_se_guarda_con_el_alto_abierto() {
        let achicada = VentanaGuardada { alto: 120, ancho: 520, ..V };
        assert_eq!(a_guardar(achicada, Some(700)), VentanaGuardada { alto: 700, ..achicada });
        assert_eq!(a_guardar(V, None), V);
    }

    #[test]
    fn al_abrir_vuelve_al_alto_guardado_sin_bajar_del_minimo() {
        assert_eq!(alto_al_abrir(Some(700), 360), Some(700));
        assert_eq!(alto_al_abrir(Some(100), 360), Some(360));
        assert_eq!(alto_al_abrir(None, 360), None);
    }

    #[test]
    fn achicar_recuerda_el_alto_actual_o_el_que_ya_habia() {
        assert_eq!(abierto_al_achicar(None, 700), Some(700));
        assert_eq!(abierto_al_achicar(Some(650), 80), Some(650));
    }

    #[test]
    fn si_achicar_falla_vuelve_el_alto_recordado_de_antes() {
        assert_eq!(abierto_tras_achicar(None, Some(700), true), Some(700));
        assert_eq!(abierto_tras_achicar(None, Some(700), false), None);
        assert_eq!(abierto_tras_achicar(Some(650), Some(650), false), Some(650));
    }

    #[test]
    fn si_agrandar_falla_no_se_pierde_el_alto_abierto() {
        assert_eq!(abierto_tras_agrandar(Some(700), true), None);
        assert_eq!(abierto_tras_agrandar(Some(700), false), Some(700));
        assert_eq!(abierto_tras_agrandar(None, false), None);
    }

    #[test]
    fn no_se_achica_volando_ni_en_el_notch_pero_volver_a_abrir_siempre_vale() {
        use super::super::vuelo::Lugar;
        assert!(puede_achicar(Lugar::Normal, true));
        assert!(!puede_achicar(Lugar::Volando, true));
        assert!(!puede_achicar(Lugar::EnNotch, true));
        assert!(puede_achicar(Lugar::Volando, false));
        assert!(puede_achicar(Lugar::Normal, false));
    }
}
