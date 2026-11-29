//! Medición de consumo de la app: árbol de procesos, CPU, ventanas de muestras y regresión entre versiones. Sin Win32.

use std::collections::HashSet;

/// Mínimo de muestras de la versión nueva para compararla con la anterior.
pub const MIN_MUESTRAS: usize = 6;

#[derive(Clone, Debug, PartialEq)]
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    pub nombre: String,
    /// Momento de creación (100 ns desde cualquier origen fijo): distingue un hijo de un pid reciclado.
    pub creado: u64,
}

/// Pids que cuelgan de `raiz` (sin incluirla). Tolera ciclos y descarta hijos más viejos que su padre (pid reciclado).
pub fn descendientes(lista: &[Proc], raiz: u32) -> Vec<u32> {
    let mut vistos: HashSet<u32> = HashSet::new();
    vistos.insert(raiz);
    let mut resultado = Vec::new();
    let mut frente: Vec<&Proc> = lista.iter().filter(|p| p.pid == raiz).collect();
    while let Some(padre) = frente.pop() {
        for hijo in lista {
            if hijo.ppid == padre.pid && hijo.creado >= padre.creado && !vistos.contains(&hijo.pid) {
                vistos.insert(hijo.pid);
                resultado.push(hijo.pid);
                frente.push(hijo);
            }
        }
    }
    resultado.sort_unstable();
    resultado
}

/// CPU en por mil (10 = 1 %) a partir del tiempo de CPU gastado (100 ns) en `delta_ms` de reloj y `nucleos`.
pub fn cpu_pm(delta_100ns: u64, delta_ms: u64, nucleos: u32) -> u32 {
    let base = delta_ms.saturating_mul(10).saturating_mul(u64::from(nucleos.max(1)));
    if base == 0 {
        return 0;
    }
    (delta_100ns / base).min(u64::from(u32::MAX)) as u32
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Muestra {
    pub cpu_pm: u32,
    pub ram_mb: u32,
    pub webview_mb: u32,
    pub procesos: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Resumen {
    pub n: usize,
    pub cpu_pm: u32,
    pub cpu_pm_max: u32,
    pub ram_mb: u32,
    pub ram_mb_max: u32,
    pub webview_mb: u32,
    pub procesos: u32,
}

fn mediana(mut v: Vec<u32>) -> u32 {
    if v.is_empty() {
        return 0;
    }
    v.sort_unstable();
    let m = v.len() / 2;
    if v.len() % 2 == 1 {
        v[m]
    } else {
        ((u64::from(v[m - 1]) + u64::from(v[m])) / 2) as u32
    }
}

/// Mediana y máximo de una ventana de muestras (`None` si está vacía).
pub fn resumir(muestras: &[Muestra]) -> Option<Resumen> {
    if muestras.is_empty() {
        return None;
    }
    let col = |f: fn(&Muestra) -> u32| muestras.iter().map(f).collect::<Vec<_>>();
    Some(Resumen {
        n: muestras.len(),
        cpu_pm: mediana(col(|m| m.cpu_pm)),
        cpu_pm_max: muestras.iter().map(|m| m.cpu_pm).max().unwrap_or(0),
        ram_mb: mediana(col(|m| m.ram_mb)),
        ram_mb_max: muestras.iter().map(|m| m.ram_mb).max().unwrap_or(0),
        webview_mb: mediana(col(|m| m.webview_mb)),
        procesos: mediana(col(|m| m.procesos)),
    })
}

fn porcentaje(pm: u32) -> String {
    format!("{}.{}%", pm / 10, pm % 10)
}

/// `consumo cpu=0.8% ram=92MB webviews=4/310MB`: el mensaje de la línea del registro (origen app).
pub fn linea_consumo(r: &Resumen) -> String {
    format!("consumo cpu={} ram={}MB webviews={}/{}MB", porcentaje(r.cpu_pm), r.ram_mb, r.procesos, r.webview_mb)
}

/// La versión nueva gasta más de 1,5 veces lo de la anterior (con muestras suficientes y una base mayor que cero).
pub fn es_regresion(anterior: u32, nueva: u32, muestras_nueva: usize) -> bool {
    muestras_nueva >= MIN_MUESTRAS && anterior > 0 && u64::from(nueva) * 2 > u64::from(anterior) * 3
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, ppid: u32, creado: u64) -> Proc {
        Proc { pid, ppid, nombre: format!("p{pid}"), creado }
    }

    #[test]
    fn descendientes_recorre_el_arbol_sin_la_raiz() {
        let l = [p(1, 0, 1), p(10, 1, 2), p(11, 10, 3), p(12, 10, 3), p(20, 2, 2), p(21, 20, 3)];
        assert_eq!(descendientes(&l, 1), vec![10, 11, 12]);
        assert_eq!(descendientes(&l, 2), Vec::<u32>::new());
    }

    #[test]
    fn descendientes_tolera_ciclos() {
        let l = [p(1, 2, 5), p(2, 1, 5)];
        assert_eq!(descendientes(&l, 1), vec![2]);
    }

    #[test]
    fn descendientes_ignora_pid_reciclado() {
        // el "hijo" 30 nació antes que su supuesto padre 10: su ppid es un pid reciclado
        let l = [p(1, 0, 100), p(10, 1, 200), p(30, 10, 50)];
        assert_eq!(descendientes(&l, 1), vec![10]);
    }

    #[test]
    fn cpu_en_por_mil() {
        // 1 s de CPU en 10 s de reloj en 4 núcleos = 2,5 % = 25 pm
        assert_eq!(cpu_pm(10_000_000, 10_000, 4), 25);
        assert_eq!(cpu_pm(0, 10_000, 4), 0);
        assert_eq!(cpu_pm(5, 0, 4), 0);
        assert_eq!(cpu_pm(10_000_000, 10_000, 0), 100);
    }

    #[test]
    fn resumen_con_mediana_y_maximo() {
        let m = |c, r, w, n| Muestra { cpu_pm: c, ram_mb: r, webview_mb: w, procesos: n };
        let r = resumir(&[m(5, 90, 300, 4), m(100, 95, 310, 4), m(7, 92, 305, 5)]).unwrap();
        assert_eq!((r.n, r.cpu_pm, r.cpu_pm_max), (3, 7, 100));
        assert_eq!((r.ram_mb, r.ram_mb_max, r.webview_mb, r.procesos), (92, 95, 305, 4));
        assert_eq!(resumir(&[]), None);
        let par = resumir(&[m(4, 0, 0, 0), m(8, 0, 0, 0)]).unwrap();
        assert_eq!(par.cpu_pm, 6);
    }

    #[test]
    fn linea_del_registro() {
        let r = Resumen { n: 10, cpu_pm: 8, cpu_pm_max: 30, ram_mb: 92, ram_mb_max: 100, webview_mb: 310, procesos: 4 };
        assert_eq!(linea_consumo(&r), "consumo cpu=0.8% ram=92MB webviews=4/310MB");
        let r = Resumen { cpu_pm: 125, ..r };
        assert_eq!(linea_consumo(&r), "consumo cpu=12.5% ram=92MB webviews=4/310MB");
    }

    #[test]
    fn regresion_a_uno_coma_cinco_veces() {
        assert!(es_regresion(100, 151, 6));
        assert!(!es_regresion(100, 150, 6));
        assert!(!es_regresion(100, 400, 5), "pocas muestras");
        assert!(!es_regresion(0, 400, 10), "sin base");
        assert!(!es_regresion(100, 90, 10));
    }
}
