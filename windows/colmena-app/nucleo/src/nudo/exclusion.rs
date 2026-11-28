//! Captura con la cajita y el globo a la vista: antes de capturar, las ventanas propias se excluyen
//! de la captura (`WDA_EXCLUDEFROMCAPTURE`, Windows 10 2004 en adelante). Si alguna no quedó excluida,
//! se vuelve a lo de antes: se esconde el globo y la capa del nudo.

/// `WDA_EXCLUDEFROMCAPTURE`: lo que devuelve `GetWindowDisplayAffinity` si la exclusión quedó puesta.
pub const AFINIDAD_EXCLUIDA: u32 = 0x11;
/// Lo que se espera tras excluir, para que el compositor ya haya armado un cuadro sin las ventanas.
pub const ESPERA_EXCLUSION_MS: u64 = 50;
pub const VENTANAS_CAPTURA: [&str; 4] = ["notch", "reunion", "nudo", "nudo-globo"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlanCaptura {
    /// Todas quedaron fuera de la captura: el globo sigue en "Mirando la pantalla…".
    ConTodoALaVista,
    /// Alguna no (Windows viejo o falló): se esconden el globo y la capa antes de capturar.
    EsconderNudo,
}

/// `leidas`: la afinidad que quedó en cada ventana (None si la ventana no existe).
pub fn plan_captura(leidas: &[Option<u32>]) -> PlanCaptura {
    if leidas.iter().flatten().all(|&a| a == AFINIDAD_EXCLUIDA) {
        PlanCaptura::ConTodoALaVista
    } else {
        PlanCaptura::EsconderNudo
    }
}

/// Corre `f` al soltarse, también si la captura entra en pánico: la visibilidad siempre se restaura.
pub struct AlSoltar<F: FnOnce()>(Option<F>);

impl<F: FnOnce()> AlSoltar<F> {
    pub fn new(f: F) -> Self {
        Self(Some(f))
    }
}

impl<F: FnOnce()> Drop for AlSoltar<F> {
    fn drop(&mut self) {
        if let Some(f) = self.0.take() {
            f();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn al_soltar_corre_una_vez_al_salir() {
        let veces = Cell::new(0);
        {
            let _g = AlSoltar::new(|| veces.set(veces.get() + 1));
            assert_eq!(veces.get(), 0);
        }
        assert_eq!(veces.get(), 1);
    }

    #[test]
    fn al_soltar_corre_aunque_haya_panico() {
        let veces = std::sync::atomic::AtomicUsize::new(0);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _g = AlSoltar::new(|| {
                veces.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            });
            panic!("captura");
        }));
        assert!(r.is_err());
        assert_eq!(veces.load(std::sync::atomic::Ordering::SeqCst), 1);
    }

    #[test]
    fn todas_excluidas_captura_con_todo_a_la_vista() {
        assert_eq!(plan_captura(&[Some(0x11), Some(0x11), None, Some(0x11)]), PlanCaptura::ConTodoALaVista);
    }

    #[test]
    fn una_sin_excluir_esconde_el_nudo() {
        assert_eq!(plan_captura(&[Some(0x11), Some(1), Some(0x11), Some(0x11)]), PlanCaptura::EsconderNudo);
        assert_eq!(plan_captura(&[Some(0), None]), PlanCaptura::EsconderNudo);
    }

    #[test]
    fn sin_ventanas_no_hay_nada_que_esconder() {
        assert_eq!(plan_captura(&[None, None]), PlanCaptura::ConTodoALaVista);
    }

    #[test]
    fn excluye_las_cuatro_ventanas_propias_y_espera_un_par_de_cuadros() {
        assert_eq!(VENTANAS_CAPTURA, ["notch", "reunion", "nudo", "nudo-globo"]);
        assert_eq!(AFINIDAD_EXCLUIDA, 0x11);
        assert!(ESPERA_EXCLUSION_MS >= 33 && ESPERA_EXCLUSION_MS <= 100);
    }
}
