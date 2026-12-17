//! La ventana "Reunión" se guarda en el notch con la abejita: tiempos, decisión, puntos y lugar de la ventana.
//! La ventana no viaja: se oculta y se muestra en su lugar.

use crate::posicion::Rect;
use crate::forma::RegionFisica;
use crate::reunion::ventana::VentanaGuardada;

/// La tarjeta se cierra hacia su centro hasta quedar en un punto de miel (página Reunión).
pub const CIERRE_MS: u64 = 240;
/// La abejita vuela del punto al notch (o de vuelta) (sin uso: la animación de la ventana Reunión ya no vuela).
pub const VUELO_MS: u64 = 600;
/// La puerta giratoria del notch (rotateY) entre el botón REUNIÓN y la pastilla.
pub const PUERTA_MS: u64 = 320;
/// La tarjeta se abre desde el punto de miel.
pub const APERTURA_MS: u64 = 300;
/// Cuánto se pisan los tramos de dos ventanas: cubre los ms que tarda cada aviso en llegar.
pub const SOLAPE_MS: u64 = 40;
/// La tarjeta empieza a cerrarse cuando la página recibe la respuesta, no al pedirlo: la ventana se oculta
/// con este margen después del cierre, así una respuesta lenta no corta la tarjeta a medio cerrar.
pub const MARGEN_RESPUESTA_MS: u64 = 160;
/// Alto lógico de la cara del notch cerrado (2 × RADIO_CERRADO del front).
pub const CARA_ALTO: f64 = 44.0;
/// Del borde derecho de la pastilla del notch al centro de la pastilla REUNIÓN que está por aparecer.
pub const ANTES_DEL_BORDE: f64 = 8.0;
/// Media pastilla REUNIÓN: con la pastilla ya puesta, su centro queda más adentro.
pub const MEDIA_PASTILLA: f64 = 44.0;

/// Instantes (ms desde el toque) de la ida: abeja = aparece en el punto, ocultar = Rust oculta la ventana,
/// estirar = el notch muestra el botón, llega = la abeja entra y la puerta gira.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ida {
    pub abeja: u64,
    pub ocultar: u64,
    pub estirar: u64,
    pub llega: u64,
}

/// Instantes de la vuelta: abeja = sale del botón, mostrar = Rust muestra la ventana y la tarjeta se abre.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Vuelta {
    pub abeja: u64,
    pub mostrar: u64,
}

pub fn ida() -> Ida {
    let abeja = CIERRE_MS - SOLAPE_MS;
    Ida { abeja, ocultar: CIERRE_MS + MARGEN_RESPUESTA_MS, estirar: abeja + VUELO_MS / 4, llega: abeja + VUELO_MS }
}

pub fn total_ida() -> u64 {
    ida().llega + PUERTA_MS
}

pub fn vuelta() -> Vuelta {
    let abeja = PUERTA_MS / 2;
    Vuelta { abeja, mostrar: abeja + VUELO_MS - SOLAPE_MS }
}

pub fn total_vuelta() -> u64 {
    vuelta().mostrar + APERTURA_MS
}

/// Hay abeja solo si se pidió animar, la capa está libre y la ventana y el notch están en el mismo monitor.
pub fn con_abeja(animar: bool, monitor_ventana: Option<usize>, monitor_notch: Option<usize>, capa_libre: bool) -> bool {
    animar && capa_libre && monitor_ventana.is_some() && monitor_ventana == monitor_notch
}

fn escala_valida(escala: f64) -> f64 {
    if escala.is_finite() && escala > 0.0 {
        escala
    } else {
        1.0
    }
}

fn a_i32(v: f64) -> i32 {
    v.round().clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32
}

/// Centro de la ventana en píxeles físicos: de ahí sale el punto de miel.
pub fn centro(v: VentanaGuardada) -> (i32, i32) {
    let eje = |a: i32, largo: u32| a_i32(f64::from(a) + f64::from(largo / 2));
    (eje(v.x, v.ancho), eje(v.y, v.alto))
}

/// Dónde entra la abejita en el notch (píxeles físicos de pantalla), según la última forma de la pastilla.
/// La pastilla está centrada y crece hacia los dos lados: la pastilla REUNIÓN que aparece queda pegada a su
/// borde derecho. Con el panel abierto se mira solo la cara (el alto del notch cerrado).
pub fn punto_puerta(notch: Rect, pastilla: Option<&RegionFisica>, con_pastilla: bool, escala: f64) -> (i32, i32) {
    let e = escala_valida(escala);
    let cara = CARA_ALTO * e;
    match pastilla {
        Some(r) => {
            let adentro = (ANTES_DEL_BORDE + if con_pastilla { MEDIA_PASTILLA } else { 0.0 }) * e;
            let derecha = f64::from(notch.x) + f64::from(r.derecha);
            let izquierda = f64::from(notch.x) + f64::from(r.izquierda);
            let alto = f64::from(r.abajo - r.arriba + 1).min(cara);
            (a_i32((derecha - adentro).max(izquierda)), a_i32(f64::from(notch.y) + f64::from(r.arriba) + alto / 2.0))
        }
        None => (a_i32(f64::from(notch.x) + f64::from(notch.ancho) / 2.0), a_i32(f64::from(notch.y) + cara / 2.0)),
    }
}

/// Punto que manda la página del notch (px CSS de su ventana) a físicos de pantalla; None si no es válido.
pub fn punto_desde_pagina(notch: Rect, punto: (f64, f64), escala: f64) -> Option<(i32, i32)> {
    if !(escala.is_finite() && escala > 0.0 && punto.0.is_finite() && punto.1.is_finite()) {
        return None;
    }
    let (x, y) = (punto.0 * escala, punto.1 * escala);
    if x < 0.0 || y < 0.0 || x > f64::from(notch.ancho) || y > f64::from(notch.alto) {
        return None;
    }
    Some((a_i32(f64::from(notch.x) + x), a_i32(f64::from(notch.y) + y)))
}

/// Punto físico de pantalla a coordenadas lógicas de la capa que cubre `monitor`.
pub fn a_capa(p: (i32, i32), monitor: Rect, escala: f64) -> (f64, f64) {
    let e = escala_valida(escala);
    let eje = |v: i32, origen: i32, largo: u32| ((f64::from(v) - f64::from(origen)) / e).clamp(0.0, f64::from(largo) / e);
    (eje(p.0, monitor.x, monitor.ancho), eje(p.1, monitor.y, monitor.alto))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Lugar {
    #[default]
    Normal,
    Volando,
    EnNotch,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AlMostrar {
    Traer,
    SalirDelNotch,
    Nada,
}

/// Moverla o agrandarla se recuerda solo en su lugar normal.
pub fn guarda_posicion(l: Lugar) -> bool {
    l == Lugar::Normal
}

/// Mandarla al notch solo desde su lugar normal.
pub fn puede_ir_al_notch(l: Lugar) -> bool {
    l == Lugar::Normal
}

/// Qué hace `reunion_mostrar_ventana` según el lugar.
pub fn al_mostrar(l: Lugar) -> AlMostrar {
    match l {
        Lugar::Normal => AlMostrar::Traer,
        Lugar::EnNotch => AlMostrar::SalirDelNotch,
        Lugar::Volando => AlMostrar::Nada,
    }
}

/// Pasa a `Volando` solo si la ventana está en `desde`. Se llama con el lugar bajo un único lock,
/// así dos pedidos a la vez (pastilla y panel) no lanzan dos vuelos.
pub fn despegar(l: &mut Lugar, desde: Lugar) -> bool {
    if *l != desde {
        return false;
    }
    *l = Lugar::Volando;
    true
}

/// Un despegue que falló vuelve a `desde`, salvo que mientras tanto la reunión se haya cerrado.
pub fn abortar(l: &mut Lugar, desde: Lugar) {
    if *l == Lugar::Volando {
        *l = desde;
    }
}

/// Cierra un vuelo solo si sigue vigente (nadie lo canceló) y la ventana sigue volando.
/// Devuelve si hay que avisar al notch.
pub fn aterrizar(l: &mut Lugar, en_notch: bool, vigente: bool) -> bool {
    if !vigente || *l != Lugar::Volando {
        return false;
    }
    *l = if en_notch { Lugar::EnNotch } else { Lugar::Normal };
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x: i32, y: i32, ancho: u32, alto: u32) -> Rect {
        Rect { x, y, ancho, alto }
    }

    fn region(izquierda: i32, arriba: i32, derecha: i32, abajo: i32) -> RegionFisica {
        RegionFisica { izquierda, arriba, derecha, abajo, diametro_esquina: 44 }
    }

    #[test]
    fn la_ida_dura_algo_mas_de_un_segundo_y_sus_pasos_van_en_orden() {
        let i = ida();
        assert!(total_ida() > 1000 && total_ida() <= 1300, "ida {}", total_ida());
        assert!(i.abeja < CIERRE_MS, "la abeja aparece antes de que la tarjeta termine de cerrarse");
        assert!(i.ocultar > CIERRE_MS, "la ventana se oculta recién cerrada la tarjeta");
        assert!(i.abeja < i.estirar && i.estirar < i.llega);
        assert_eq!(i.llega - i.abeja, VUELO_MS);
        assert_eq!(total_ida(), i.llega + PUERTA_MS);
    }

    #[test]
    fn la_ventana_se_oculta_con_margen_para_que_la_pagina_responda_y_termine_de_cerrar() {
        // El reloj arranca al pedirlo; la tarjeta empieza a cerrarse cuando le llega la respuesta.
        let i = ida();
        assert!(i.ocultar >= CIERRE_MS + 120, "ocultar {} deja poco margen", i.ocultar);
        assert!(i.ocultar < i.llega, "la ventana se oculta antes de que la abeja llegue");
    }

    #[test]
    fn la_vuelta_dura_algo_mas_de_un_segundo_y_la_ventana_aparece_al_llegar_la_abeja() {
        let v = vuelta();
        assert!(total_vuelta() > 1000 && total_vuelta() <= 1300, "vuelta {}", total_vuelta());
        assert!(v.abeja > 0 && v.abeja < PUERTA_MS, "la abeja sale mientras gira la puerta");
        assert!(v.mostrar < v.abeja + VUELO_MS && v.mostrar + SOLAPE_MS >= v.abeja + VUELO_MS);
        assert_eq!(total_vuelta(), v.mostrar + APERTURA_MS);
    }

    #[test]
    fn hay_abeja_solo_animando_con_la_capa_libre_en_el_mismo_monitor() {
        assert!(con_abeja(true, Some(0), Some(0), true));
        assert!(!con_abeja(false, Some(0), Some(0), true));
        assert!(!con_abeja(true, Some(0), Some(1), true));
        assert!(!con_abeja(true, None, Some(0), true));
        assert!(!con_abeja(true, None, None, true));
        assert!(!con_abeja(true, Some(0), Some(0), false));
    }

    #[test]
    fn centro_de_la_ventana() {
        assert_eq!(centro(VentanaGuardada { x: 800, y: 400, ancho: 420, alto: 640 }), (1010, 720));
        assert_eq!(centro(VentanaGuardada { x: -1900, y: 10, ancho: 501, alto: 3 }), (-1650, 11));
    }

    #[test]
    fn la_puerta_queda_junto_al_borde_derecho_de_la_pastilla() {
        let notch = r(740, 5, 600, 400);
        let p = region(200, 0, 399, 43);
        assert_eq!(punto_puerta(notch, Some(&p), false, 1.0), (740 + 399 - 8, 5 + 22));
        // Con la pastilla REUNIÓN ya puesta, su centro queda media pastilla más adentro.
        assert_eq!(punto_puerta(notch, Some(&p), true, 1.0), (740 + 399 - 52, 5 + 22));
    }

    #[test]
    fn la_puerta_escala_y_mira_solo_la_cara_con_el_panel_abierto() {
        let notch = r(0, 0, 1200, 800);
        let abierto = region(100, 0, 1099, 599);
        assert_eq!(punto_puerta(notch, Some(&abierto), false, 1.5), (1099 - 12, 33));
    }

    #[test]
    fn sin_forma_la_puerta_es_el_centro_de_la_cara() {
        assert_eq!(punto_puerta(r(740, 5, 600, 400), None, false, 1.25), (1040, 5 + 28));
        assert_eq!(punto_puerta(r(740, 5, 600, 400), None, true, f64::NAN), (1040, 5 + 22));
    }

    #[test]
    fn el_punto_de_la_pagina_se_valida_y_se_pasa_a_fisicos() {
        let notch = r(740, 5, 600, 100);
        assert_eq!(punto_desde_pagina(notch, (300.0, 22.0), 1.25), Some((740 + 375, 5 + 28)));
        assert_eq!(punto_desde_pagina(notch, (-1.0, 22.0), 1.0), None);
        assert_eq!(punto_desde_pagina(notch, (601.0, 22.0), 1.0), None);
        assert_eq!(punto_desde_pagina(notch, (10.0, 101.0), 1.0), None);
        assert_eq!(punto_desde_pagina(notch, (f64::NAN, 1.0), 1.0), None);
        assert_eq!(punto_desde_pagina(notch, (1.0, f64::INFINITY), 1.0), None);
        assert_eq!(punto_desde_pagina(notch, (1.0, 1.0), 0.0), None);
    }

    #[test]
    fn a_capa_pasa_a_logicos_del_monitor_y_se_queda_adentro() {
        let m = r(1920, 0, 2560, 1440);
        assert_eq!(a_capa((2020, 100), m, 1.25), (80.0, 80.0));
        assert_eq!(a_capa((1000, -50), m, 1.25), (0.0, 0.0));
        assert_eq!(a_capa((9000, 9000), m, 1.25), (2048.0, 1152.0));
        assert_eq!(a_capa((2020, 100), m, 0.0), (100.0, 100.0));
    }

    #[test]
    fn lugar_decide_guardado_ida_y_vuelta() {
        assert!(guarda_posicion(Lugar::Normal));
        assert!(!guarda_posicion(Lugar::Volando));
        assert!(!guarda_posicion(Lugar::EnNotch));
        assert!(puede_ir_al_notch(Lugar::Normal));
        assert!(!puede_ir_al_notch(Lugar::Volando));
        assert!(!puede_ir_al_notch(Lugar::EnNotch));
        assert_eq!(al_mostrar(Lugar::Normal), AlMostrar::Traer);
        assert_eq!(al_mostrar(Lugar::EnNotch), AlMostrar::SalirDelNotch);
        assert_eq!(al_mostrar(Lugar::Volando), AlMostrar::Nada);
    }

    #[test]
    fn despegar_solo_desde_el_lugar_esperado() {
        let mut l = Lugar::Normal;
        assert!(despegar(&mut l, Lugar::Normal));
        assert_eq!(l, Lugar::Volando);
        assert!(!despegar(&mut l, Lugar::Normal));
        assert_eq!(l, Lugar::Volando);
        let mut l = Lugar::EnNotch;
        assert!(!despegar(&mut l, Lugar::Normal));
        assert_eq!(l, Lugar::EnNotch);
        assert!(despegar(&mut l, Lugar::EnNotch));
        assert_eq!(l, Lugar::Volando);
    }

    #[test]
    fn abortar_vuelve_al_origen_sin_pisar_un_cierre() {
        let mut l = Lugar::Volando;
        abortar(&mut l, Lugar::EnNotch);
        assert_eq!(l, Lugar::EnNotch);
        let mut l = Lugar::Normal;
        abortar(&mut l, Lugar::EnNotch);
        assert_eq!(l, Lugar::Normal);
    }

    #[test]
    fn aterrizar_solo_un_vuelo_vigente() {
        let mut l = Lugar::Volando;
        assert!(aterrizar(&mut l, true, true));
        assert_eq!(l, Lugar::EnNotch);
        let mut l = Lugar::Volando;
        assert!(aterrizar(&mut l, false, true));
        assert_eq!(l, Lugar::Normal);
        let mut l = Lugar::Volando;
        assert!(!aterrizar(&mut l, true, false));
        assert_eq!(l, Lugar::Volando);
        let mut l = Lugar::Normal;
        assert!(!aterrizar(&mut l, true, true));
        assert_eq!(l, Lugar::Normal);
    }
}
