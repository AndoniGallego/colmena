//! Medición de consumo de la app: cada minuto una muestra (CPU y RAM de Colmena y de sus WebView2),
//! cada diez minutos una línea al registro y un evento de telemetría. Win32 directo, sin crates nuevos.

use std::sync::Mutex;
use std::time::Duration;

use colmena_nucleo::consumo::{linea_consumo, resumir, Resumen};
#[cfg(windows)]
use colmena_nucleo::consumo::{cpu_pm, descendientes, Muestra, Proc};
use colmena_nucleo::registro::{Nivel, Origen};
use tauri::AppHandle;

use crate::registro;

#[cfg(windows)]
const CADA: Duration = Duration::from_secs(60);
#[cfg(windows)]
const MUESTRAS_POR_VENTANA: usize = 10;

static ULTIMO: Mutex<Option<Resumen>> = Mutex::new(None);

/// Última ventana reportada (para el diagnóstico).
pub fn ultima_linea() -> Option<String> {
    ULTIMO.lock().ok().and_then(|u| u.as_ref().map(linea_consumo))
}

#[cfg(windows)]
mod win {
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows::Win32::System::SystemInformation::{GetSystemInfo, SYSTEM_INFO};
    use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    fn u64_de(f: FILETIME) -> u64 {
        (u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime)
    }

    /// (creación, CPU de usuario + kernel en 100 ns, RAM en bytes) del proceso, si se deja abrir.
    pub fn medir(pid: u32) -> Option<(u64, u64, u64)> {
        unsafe {
            let h: HANDLE = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
            let tiempos = GetProcessTimes(h, &mut c, &mut e, &mut k, &mut u).is_ok();
            let mut mem = PROCESS_MEMORY_COUNTERS::default();
            let tam = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            let ram = K32GetProcessMemoryInfo(h, &mut mem, tam).as_bool();
            let _ = CloseHandle(h);
            if !tiempos {
                return None;
            }
            Some((u64_de(c), u64_de(k) + u64_de(u), if ram { mem.WorkingSetSize as u64 } else { 0 }))
        }
    }

    /// (pid, ppid, nombre) de todos los procesos.
    pub fn listar() -> Vec<(u32, u32, String)> {
        let mut out = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return out;
            };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut ok = Process32FirstW(snap, &mut e).is_ok();
            while ok {
                let largo = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                out.push((e.th32ProcessID, e.th32ParentProcessID, String::from_utf16_lossy(&e.szExeFile[..largo])));
                ok = Process32NextW(snap, &mut e).is_ok();
            }
            let _ = CloseHandle(snap);
        }
        out
    }

    pub fn nucleos() -> u32 {
        let mut si = SYSTEM_INFO::default();
        unsafe { GetSystemInfo(&mut si) };
        si.dwNumberOfProcessors.max(1)
    }
}

/// Una muestra: RAM de Colmena y de sus descendientes, y CPU total acumulada (100 ns).
#[cfg(windows)]
fn tomar() -> Option<(Muestra, u64)> {
    let yo = std::process::id();
    let lista = win::listar();
    // Primero el árbol por parentesco (sin abrir nada); solo a esos procesos se les lee la hora de creación.
    let sin_hora: Vec<Proc> = lista
        .iter()
        .map(|(pid, ppid, nombre)| Proc { pid: *pid, ppid: *ppid, nombre: nombre.clone(), creado: 0 })
        .collect();
    let candidatos: std::collections::HashSet<u32> =
        descendientes(&sin_hora, yo).into_iter().chain(std::iter::once(yo)).collect();
    let procs: Vec<Proc> = sin_hora
        .into_iter()
        .filter(|p| candidatos.contains(&p.pid))
        .map(|p| Proc { creado: win::medir(p.pid).map(|m| m.0).unwrap_or(0), ..p })
        .collect();
    let hijos = descendientes(&procs, yo);
    let (_, cpu_yo, ram_yo) = win::medir(yo)?;
    let (mut cpu, mut ram_web, mut n_web) = (cpu_yo, 0u64, 0u32);
    for pid in hijos {
        let Some((_, c, r)) = win::medir(pid) else { continue };
        cpu += c;
        let es_web = procs
            .iter()
            .find(|p| p.pid == pid)
            .is_some_and(|p| p.nombre.to_ascii_lowercase().contains("webview2"));
        if es_web {
            ram_web += r;
            n_web += 1;
        }
    }
    let mb = |b: u64| (b / (1024 * 1024)) as u32;
    Some((Muestra { cpu_pm: 0, ram_mb: mb(ram_yo + ram_web), webview_mb: mb(ram_web), procesos: n_web }, cpu))
}

#[cfg(windows)]
pub fn arrancar(_app: &AppHandle) {
    let _ = std::thread::Builder::new().name("consumo".into()).spawn(|| {
        let nucleos = win::nucleos();
        let mut ventana: Vec<Muestra> = Vec::new();
        let mut previo: Option<(u64, std::time::Instant)> = None;
        loop {
            std::thread::sleep(CADA);
            let ahora = std::time::Instant::now();
            let Some((mut m, cpu)) = tomar() else { continue };
            if let Some((cpu_antes, t_antes)) = previo {
                let ms = ahora.duration_since(t_antes).as_millis() as u64;
                m.cpu_pm = cpu_pm(cpu.saturating_sub(cpu_antes), ms, nucleos);
                ventana.push(m);
            }
            previo = Some((cpu, ahora));
            if ventana.len() >= MUESTRAS_POR_VENTANA {
                if let Some(r) = resumir(&ventana) {
                    reportar(&r);
                }
                ventana.clear();
            }
        }
    });
}

#[cfg(not(windows))]
pub fn arrancar(_app: &AppHandle) {
    let _ = (resumir(&[]), Duration::ZERO);
}

#[cfg(windows)]
fn reportar(r: &Resumen) {
    registro::anotar(Nivel::Info, Origen::App, &linea_consumo(r));
    registro::anotar_consumo(r);
    if let Ok(mut u) = ULTIMO.lock() {
        *u = Some(*r);
    }
}

#[cfg(not(windows))]
#[allow(dead_code)]
fn reportar(r: &Resumen) {
    registro::anotar(Nivel::Info, Origen::App, &linea_consumo(r));
}
