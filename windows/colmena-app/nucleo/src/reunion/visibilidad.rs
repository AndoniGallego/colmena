//! Qué ventanas se ocultan al compartir pantalla mientras se escucha una reunión.

/// Etiqueta de ventana y si se ve al compartir, en orden `notch`, `reunion`, `nudo`, `nudo-globo`.
pub fn afinidades(escuchando: bool, se_ve_al_compartir: bool) -> [(&'static str, bool); 4] {
    let nudo = se_ve_al_compartir;
    let reunion_o_notch = !escuchando || se_ve_al_compartir;
    [("notch", reunion_o_notch), ("reunion", reunion_o_notch), ("nudo", nudo), ("nudo-globo", nudo)]
}

/// Aplica `f` a todas las ventanas aunque alguna falle (una que falla no deja a las demás a medias)
/// y devuelve el primer error.
pub fn aplicar_todas<T, E>(items: impl IntoIterator<Item = T>, mut f: impl FnMut(T) -> Result<(), E>) -> Result<(), E> {
    let mut primero = None;
    for item in items {
        if let Err(e) = f(item) {
            primero.get_or_insert(e);
        }
    }
    primero.map_or(Ok(()), Err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aplicar_todas_sigue_tras_un_error_y_devuelve_el_primero() {
        let mut tocadas = Vec::new();
        let r = aplicar_todas(afinidades(true, false), |(label, _)| {
            tocadas.push(label);
            if label == "notch" || label == "nudo" { Err(label) } else { Ok(()) }
        });
        assert_eq!(r, Err("notch"));
        assert_eq!(tocadas, ["notch", "reunion", "nudo", "nudo-globo"]);
        assert_eq!(aplicar_todas([1, 2], |_| Ok::<(), ()>(())), Ok(()));
    }

    fn de(a: &[(&'static str, bool)], label: &str) -> Option<bool> {
        a.iter().find(|(l, _)| *l == label).map(|(_, v)| *v)
    }

    #[test]
    fn la_ventana_reunion_sigue_la_regla_del_notch() {
        for (escuchando, se_ve) in [(true, false), (true, true), (false, false), (false, true)] {
            let a = afinidades(escuchando, se_ve);
            assert_eq!(de(&a, "reunion"), de(&a, "notch"), "escuchando={escuchando} se_ve={se_ve}");
            assert!(de(&a, "reunion").is_some());
        }
    }

    #[test]
    fn afinidades_mientras_escucha_siguen_el_interruptor() {
        assert_eq!(afinidades(true, false), [("notch", false), ("reunion", false), ("nudo", false), ("nudo-globo", false)]);
        assert_eq!(afinidades(true, true), [("notch", true), ("reunion", true), ("nudo", true), ("nudo-globo", true)]);
    }

    #[test]
    fn afinidades_sin_reunion_dejan_el_notch_como_hoy() {
        assert_eq!(afinidades(false, false), [("notch", true), ("reunion", true), ("nudo", false), ("nudo-globo", false)]);
    }

    #[test]
    fn afinidades_sin_reunion_el_nudo_sigue_el_interruptor() {
        assert_eq!(afinidades(false, true), [("notch", true), ("reunion", true), ("nudo", true), ("nudo-globo", true)]);
    }
}
