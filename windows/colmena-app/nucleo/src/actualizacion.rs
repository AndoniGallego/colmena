//! Ítem "Buscar actualización" de la bandeja: textos y transiciones, sin Tauri.

use crate::textos::{idioma_actual, texto, texto_con, Idioma};

#[derive(Clone, Debug, PartialEq)]
pub enum EstadoItem {
    Inicial,
    Buscando,
    AlDia,
    Hay(String),
    /// Ya bajada y con la firma verificada: espera un momento tranquilo o el Salir.
    Lista(String),
    Instalando,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Paso {
    Buscar,
    Instalar,
    Nada,
}

pub fn texto_item(estado: &EstadoItem) -> String {
    texto_item_en(estado, idioma_actual())
}

pub fn texto_item_en(estado: &EstadoItem, i: Idioma) -> String {
    match estado {
        EstadoItem::Inicial => texto("act.inicial", i).into(),
        EstadoItem::Buscando => texto("act.buscando", i).into(),
        EstadoItem::AlDia => texto("act.al_dia", i).into(),
        EstadoItem::Instalando => texto("act.instalando", i).into(),
        EstadoItem::Lista(v) => match fecha_de_version(v) {
            Some(f) => texto_con("act.lista_fecha", i, &[&f]),
            None => texto_con("act.lista_ver", i, &[v]),
        },
        EstadoItem::Hay(v) => match fecha_de_version(v) {
            Some(f) => texto_con("act.hay_fecha", i, &[&f]),
            None => texto_con("act.hay_ver", i, &[v]),
        },
    }
}

pub fn item_habilitado(estado: &EstadoItem) -> bool {
    !matches!(estado, EstadoItem::Buscando | EstadoItem::Instalando)
}

pub fn al_tocar(estado: &EstadoItem) -> Paso {
    match estado {
        EstadoItem::Inicial | EstadoItem::AlDia => Paso::Buscar,
        EstadoItem::Hay(_) | EstadoItem::Lista(_) => Paso::Instalar,
        EstadoItem::Buscando | EstadoItem::Instalando => Paso::Nada,
    }
}

/// El chequeo silencioso del arranque no muestra "Ya está al día".
pub fn tras_buscar(nueva: Option<String>, silencioso: bool) -> EstadoItem {
    match nueva {
        Some(v) => EstadoItem::Hay(v),
        None if silencioso => EstadoItem::Inicial,
        None => EstadoItem::AlDia,
    }
}

fn numero(texto: &str, largo: std::ops::RangeInclusive<usize>) -> Option<u32> {
    if !largo.contains(&texto.len()) || !texto.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    texto.parse().ok()
}

/// `0.<AAAAMMDD>.<HHMM como entero>` (lo que arma scripts/armar-instalador.sh) → `DD/MM HH:MM`.
pub fn fecha_de_version(version: &str) -> Option<String> {
    let mut partes = version.split('.');
    let (Some("0"), Some(dia), Some(hora), None) = (partes.next(), partes.next(), partes.next(), partes.next()) else {
        return None;
    };
    numero(dia, 8..=8)?;
    let mes = numero(&dia[4..6], 2..=2)?;
    let d = numero(&dia[6..8], 2..=2)?;
    let hhmm = numero(hora, 1..=4)?;
    let (h, m) = (hhmm / 100, hhmm % 100);
    if !(1..=12).contains(&mes) || !(1..=31).contains(&d) || h > 23 || m > 59 {
        return None;
    }
    Some(format!("{d:02}/{mes:02} {h:02}:{m:02}"))
}

pub const SEGUNDOS_QUIETO: u64 = 600;
pub const BUSQUEDA_CADA_S: u64 = 6 * 3600;

/// Lo que se sabe de la PC en este momento, para decidir si instalar sin molestar.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Senales {
    /// Segundos sin teclado ni mouse.
    pub quieto_s: u64,
    pub reunion: bool,
    /// Presentación, pantalla completa o juego (SHQueryUserNotificationState).
    pub pantalla_ocupada: bool,
    /// Vuelo o grabación del nudo en curso.
    pub nudo_activo: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Motivo {
    Reunion,
    PantallaOcupada,
    Nudo,
    Usando,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Decision {
    Ahora,
    Esperar(Motivo),
}

/// Instala solo con la PC quieta 10 minutos y sin reunión, pantalla completa ni nudo en uso.
pub fn momento_tranquilo(s: &Senales) -> Decision {
    if s.reunion {
        Decision::Esperar(Motivo::Reunion)
    } else if s.pantalla_ocupada {
        Decision::Esperar(Motivo::PantallaOcupada)
    } else if s.nudo_activo {
        Decision::Esperar(Motivo::Nudo)
    } else if s.quieto_s < SEGUNDOS_QUIETO {
        Decision::Esperar(Motivo::Usando)
    } else {
        Decision::Ahora
    }
}

/// `ficha` es estrictamente más nueva que `actual` (comparación numérica por partes; lo que no es número nunca gana).
pub fn es_mas_nueva(actual: &str, ficha: &str) -> bool {
    fn partes(v: &str) -> Option<Vec<u64>> {
        v.split('.')
            .map(|p| (!p.is_empty() && p.len() <= 12 && p.bytes().all(|b| b.is_ascii_digit())).then(|| p.parse().ok()).flatten())
            .collect()
    }
    match (partes(actual), partes(ficha)) {
        (Some(mut a), Some(mut f)) => {
            let largo = a.len().max(f.len());
            a.resize(largo, 0);
            f.resize(largo, 0);
            f > a
        }
        _ => false,
    }
}

/// Segundos hasta la próxima búsqueda periódica (0: ya toca).
pub fn segundos_hasta_busqueda(ultima: Option<u64>, ahora: u64) -> u64 {
    match ultima {
        None => 0,
        Some(u) => (u.saturating_add(BUSQUEDA_CADA_S).saturating_sub(ahora)).min(BUSQUEDA_CADA_S),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Resultado {
    Aplicada(String),
    NoAplicada(String),
}

/// Al arrancar: si había una instalación en curso, ¿se aplicó la versión esperada?
pub fn resultado_tras_arranque(instalando: Option<&str>, actual: &str) -> Option<Resultado> {
    match instalando {
        None => None,
        Some(v) if v == actual => Some(Resultado::Aplicada(v.to_string())),
        Some(v) => Some(Resultado::NoAplicada(v.to_string())),
    }
}

/// `QUERY_USER_NOTIFICATION_STATE` de Windows: ocupado (2), juego a pantalla completa (3) o presentación (4).
pub fn pantalla_ocupada(estado: i32) -> bool {
    matches!(estado, 2..=4)
}

pub fn texto_actualizada(version: &str) -> String {
    texto_actualizada_en(version, idioma_actual())
}

pub fn texto_actualizada_en(version: &str, i: Idioma) -> String {
    match fecha_de_version(version) {
        Some(f) => texto_con("act.hecha_fecha", i, &[&f]),
        None => texto_con("act.hecha_ver", i, &[version]),
    }
}

pub fn endpoint_actualizacion(origen: &str) -> String {
    format!("{}/api/app/actualizacion", origen.trim_end_matches('/'))
}

pub fn url_instalador(origen: &str) -> String {
    format!("{}/api/app/actualizacion/instalador", origen.trim_end_matches('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fecha_legible_desde_la_version_del_armador() {
        assert_eq!(fecha_de_version("0.20261125.1430").as_deref(), Some("25/11 14:30"));
        assert_eq!(fecha_de_version("0.20260103.5").as_deref(), Some("03/01 00:05"));
        assert_eq!(fecha_de_version("0.20261231.2359").as_deref(), Some("31/12 23:59"));
    }

    #[test]
    fn fecha_none_si_no_es_version_del_armador() {
        for v in ["0.1.0", "", "1.20261125.1430", "0.2026112.1430", "0.20261325.1430", "0.20261100.1430",
                  "0.20261125.2400", "0.20261125.1460", "0.20261125.x", "0.20261125.1430.1", "0.2026112a.1430"] {
            assert_eq!(fecha_de_version(v), None, "{v}");
        }
    }

    #[test]
    fn textos_del_item() {
        assert_eq!(texto_item(&EstadoItem::Inicial), "Buscar actualización");
        assert_eq!(texto_item(&EstadoItem::Buscando), "Buscando…");
        assert_eq!(texto_item(&EstadoItem::AlDia), "Ya está al día");
        assert_eq!(texto_item(&EstadoItem::Instalando), "Instalando…");
        assert_eq!(
            texto_item(&EstadoItem::Hay("0.20261125.1430".into())),
            "Actualizar a la versión del 25/11 14:30"
        );
        assert_eq!(texto_item(&EstadoItem::Hay("0.2.0".into())), "Actualizar a la versión 0.2.0");
    }

    #[test]
    fn textos_del_item_en_ingles() {
        assert_eq!(texto_item_en(&EstadoItem::Inicial, Idioma::En), "Check for updates");
        assert_eq!(texto_item_en(&EstadoItem::Hay("0.2.0".into()), Idioma::En), "Update to version 0.2.0");
        assert_eq!(
            texto_item_en(&EstadoItem::Lista("0.20261125.1430".into()), Idioma::En),
            "Ready: version from 25/11 14:30 (installs itself)"
        );
        assert_eq!(texto_actualizada_en("0.2.0", Idioma::En), "Updated to version 0.2.0");
    }

    #[test]
    fn solo_se_toca_cuando_no_esta_trabajando() {
        assert!(item_habilitado(&EstadoItem::Inicial));
        assert!(item_habilitado(&EstadoItem::AlDia));
        assert!(item_habilitado(&EstadoItem::Hay("0.2.0".into())));
        assert!(!item_habilitado(&EstadoItem::Buscando));
        assert!(!item_habilitado(&EstadoItem::Instalando));
    }

    #[test]
    fn que_hace_al_tocar() {
        assert_eq!(al_tocar(&EstadoItem::Inicial), Paso::Buscar);
        assert_eq!(al_tocar(&EstadoItem::AlDia), Paso::Buscar);
        assert_eq!(al_tocar(&EstadoItem::Hay("0.2.0".into())), Paso::Instalar);
        assert_eq!(al_tocar(&EstadoItem::Buscando), Paso::Nada);
        assert_eq!(al_tocar(&EstadoItem::Instalando), Paso::Nada);
    }

    #[test]
    fn resultado_de_buscar() {
        assert_eq!(tras_buscar(Some("0.2.0".into()), true), EstadoItem::Hay("0.2.0".into()));
        assert_eq!(tras_buscar(Some("0.2.0".into()), false), EstadoItem::Hay("0.2.0".into()));
        assert_eq!(tras_buscar(None, false), EstadoItem::AlDia);
        assert_eq!(tras_buscar(None, true), EstadoItem::Inicial);
    }

    #[test]
    fn urls_desde_el_origen() {
        assert_eq!(
            endpoint_actualizacion("https://m.red.ts.net:8444"),
            "https://m.red.ts.net:8444/api/app/actualizacion"
        );
        assert_eq!(
            url_instalador("https://m.red.ts.net:8444"),
            "https://m.red.ts.net:8444/api/app/actualizacion/instalador"
        );
    }

    fn quieta() -> Senales {
        Senales { quieto_s: 600, ..Senales::default() }
    }

    #[test]
    fn momento_tranquilo_solo_con_la_pc_quieta_y_libre() {
        assert_eq!(momento_tranquilo(&quieta()), Decision::Ahora);
        assert_eq!(
            momento_tranquilo(&Senales { quieto_s: 599, ..quieta() }),
            Decision::Esperar(Motivo::Usando)
        );
        assert_eq!(
            momento_tranquilo(&Senales { reunion: true, ..quieta() }),
            Decision::Esperar(Motivo::Reunion)
        );
        assert_eq!(
            momento_tranquilo(&Senales { pantalla_ocupada: true, ..quieta() }),
            Decision::Esperar(Motivo::PantallaOcupada)
        );
        assert_eq!(
            momento_tranquilo(&Senales { nudo_activo: true, ..quieta() }),
            Decision::Esperar(Motivo::Nudo)
        );
    }

    #[test]
    fn la_reunion_gana_aunque_este_quieto() {
        let s = Senales { quieto_s: 5, reunion: true, pantalla_ocupada: true, nudo_activo: true };
        assert_eq!(momento_tranquilo(&s), Decision::Esperar(Motivo::Reunion));
    }

    #[test]
    fn nunca_baja_deversion() {
        assert!(es_mas_nueva("0.20261125.1430", "0.20261128.900"));
        assert!(es_mas_nueva("0.20261128.900", "0.20261128.1430"));
        assert!(!es_mas_nueva("0.20261128.1430", "0.20261128.1430"));
        assert!(!es_mas_nueva("0.20261128.1430", "0.20261125.1430"));
        assert!(!es_mas_nueva("0.20261128.1430", "0.20261128.900"));
        assert!(es_mas_nueva("0.1.0", "0.1.1"));
        assert!(es_mas_nueva("0.9.0", "0.10.0"));
        assert!(es_mas_nueva("0.1", "0.1.1"));
    }

    #[test]
    fn version_ilegible_nunca_es_mas_nueva() {
        for ficha in ["", "abc", "0.x.1", "1..2", "0.1.0-beta"] {
            assert!(!es_mas_nueva("0.1.0", ficha), "{ficha}");
        }
        assert!(!es_mas_nueva("raro", "9.9.9"));
    }

    #[test]
    fn busqueda_cada_seis_horas() {
        assert_eq!(segundos_hasta_busqueda(None, 1000), 0);
        assert_eq!(segundos_hasta_busqueda(Some(1000), 1000), BUSQUEDA_CADA_S);
        assert_eq!(segundos_hasta_busqueda(Some(1000), 1000 + BUSQUEDA_CADA_S - 5), 5);
        assert_eq!(segundos_hasta_busqueda(Some(1000), 1000 + BUSQUEDA_CADA_S + 9), 0);
        assert_eq!(segundos_hasta_busqueda(Some(5000), 1000), BUSQUEDA_CADA_S, "reloj atrasado: no más de 6 h");
    }

    #[test]
    fn resultado_de_la_instalacion_al_arrancar() {
        assert_eq!(resultado_tras_arranque(None, "0.2.0"), None);
        assert_eq!(
            resultado_tras_arranque(Some("0.2.0"), "0.2.0"),
            Some(Resultado::Aplicada("0.2.0".into()))
        );
        assert_eq!(
            resultado_tras_arranque(Some("0.3.0"), "0.2.0"),
            Some(Resultado::NoAplicada("0.3.0".into()))
        );
    }

    #[test]
    fn textos_de_lista_y_deactualizada() {
        assert_eq!(
            texto_item(&EstadoItem::Lista("0.20261128.1430".into())),
            "Lista: versión del 28/11 14:30 (se instala sola)"
        );
        assert_eq!(texto_item(&EstadoItem::Lista("0.2.0".into())), "Lista: versión 0.2.0 (se instala sola)");
        assert!(item_habilitado(&EstadoItem::Lista("0.2.0".into())));
        assert_eq!(al_tocar(&EstadoItem::Lista("0.2.0".into())), Paso::Instalar);
        assert_eq!(texto_actualizada("0.20261128.1430"), "Se actualizó a la versión del 28/11 14:30");
        assert_eq!(texto_actualizada("0.2.0"), "Se actualizó a la versión 0.2.0");
    }

    #[test]
    fn pantalla_ocupada_segun_windows() {
        for e in [2, 3, 4] {
            assert!(pantalla_ocupada(e), "{e}");
        }
        for e in [0, 1, 5, 6, 7] {
            assert!(!pantalla_ocupada(e), "{e}");
        }
    }
}
