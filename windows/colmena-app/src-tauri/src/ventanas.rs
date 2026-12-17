use colmena_nucleo::config::leer_config;
use colmena_nucleo::textos::t;
use colmena_nucleo::forma::RegionFisica;
use colmena_nucleo::foco::{pasos_foco, PasoFoco};
use colmena_nucleo::posicion::{ancla_de, encajar, monitor_de, Rect};
use colmena_nucleo::reunion::ventana::{self as ventana_reunion, recordada, VentanaGuardada, ALTO_MIN, ANCHO_MIN, TAMANO_INICIAL};
use colmena_nucleo::reunion::vuelo::{self, AlMostrar, Lugar};
use colmena_nucleo::validar::{url_colmena, url_notch, url_reunion, x_centrada};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[cfg(not(windows))]
use tauri::{LogicalSize, PhysicalPosition};
use url::Url;

use crate::{programar_guardado_ancla, Estado};

pub const ARGS: &str = "--autoplay-policy=no-user-gesture-required";
const SEPARACION_ARRIBA: f64 = 5.0;
/// Fondo explícito de las ventanas transparentes: sin él, tao deja el borrado del fondo a Windows y en un
/// cambio de tamaño o de región se ve un cuadro blanco un instante. WebView2 lo toma transparente (alfa 0).
const TRANSPARENTE: tauri::window::Color = tauri::window::Color(0, 0, 0, 0);

pub(crate) fn estilo_notch(window: &WebviewWindow, no_activar: bool) -> Result<(), String> {
    estilo_notch_impl(window, no_activar)
}

#[cfg(windows)]
fn estilo_notch_impl(window: &WebviewWindow, no_activar: bool) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0;
    unsafe {
        let mut ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        ex |= WS_EX_TOOLWINDOW as isize;
        if no_activar {
            ex |= WS_EX_NOACTIVATE as isize;
        } else {
            ex &= !(WS_EX_NOACTIVATE as isize);
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex);
    }
    Ok(())
}

#[cfg(not(windows))]
fn estilo_notch_impl(_window: &WebviewWindow, _no_activar: bool) -> Result<(), String> {
    Ok(())
}

fn cfg_desde_app(app: &AppHandle) -> colmena_nucleo::config::Config {
    let estado = app.state::<Estado>();
    std::fs::read_to_string(&estado.ruta_config)
        .map(|t| leer_config(&t))
        .unwrap_or_default()
}

fn monitor_rect(m: &Monitor) -> Rect {
    let p = m.position();
    let s = m.size();
    Rect {
        x: p.x,
        y: p.y,
        ancho: s.width,
        alto: s.height,
    }
}

pub(crate) fn monitors_iguales(a: &Monitor, b: &Monitor) -> bool {
    a.name() == b.name()
        && a.position().x == b.position().x
        && a.position().y == b.position().y
        && a.size().width == b.size().width
        && a.size().height == b.size().height
}

pub fn monitor_notch(app: &AppHandle) -> Result<Monitor, String> {
    let monitors = app
        .available_monitors()
        .map_err(|e| e.to_string())?;
    if monitors.is_empty() {
        return Err("sin monitor".into());
    }

    let cfg = cfg_desde_app(app);
    if let Some(ref wanted) = cfg.monitor {
        if let Some(m) = monitors
            .iter()
            .find(|m| m.name().map(|n| n == wanted).unwrap_or(false))
        {
            return Ok(m.clone());
        }
    }

    if let Ok(Some(primary)) = app.primary_monitor() {
        if let Some(m) = monitors.iter().find(|m| monitors_iguales(m, &primary)) {
            return Ok(m.clone());
        }
    }

    Ok(monitors[0].clone())
}

fn posicion_notch(
    app: &AppHandle,
    ancho_logico: u32,
    alto_logico: u32,
) -> Result<(i32, i32, u32, u32), String> {
    let monitors = app
        .available_monitors()
        .map_err(|e| e.to_string())?;
    let rects: Vec<Rect> = monitors.iter().map(monitor_rect).collect();

    let estado = app.state::<Estado>();
    let ancla_guardada = *estado.ancla.lock().unwrap();

    if let Some(ancla) = ancla_guardada {
        if let Some(idx) = monitor_de(ancla, &rects) {
            let monitor = &monitors[idx];
            let scale = monitor.scale_factor();
            let ancho_fisico = (f64::from(ancho_logico) * scale).round() as u32;
            let alto_fisico = (f64::from(alto_logico) * scale).round() as u32;
            let (x, y) = encajar(ancla, ancho_fisico, alto_fisico, rects[idx]);
            return Ok((x, y, ancho_fisico, alto_fisico));
        }
    }

    let monitor = monitor_notch(app)?;
    let pos = monitor.position();
    let size = monitor.size();
    let scale = monitor.scale_factor();
    let ancho_fisico = (f64::from(ancho_logico) * scale).round() as u32;
    let alto_fisico = (f64::from(alto_logico) * scale).round() as u32;
    let x = x_centrada(pos.x, size.width, ancho_fisico);
    let y = pos.y + (SEPARACION_ARRIBA * scale).round() as i32;
    Ok((x, y, ancho_fisico, alto_fisico))
}

pub fn ubicar_notch(
    app: &AppHandle,
    window: &WebviewWindow,
    ancho_logico: u32,
    alto_logico: u32,
) -> Result<(), String> {
    let (x, y, ancho_fisico, alto_fisico) = posicion_notch(app, ancho_logico, alto_logico)?;

    {
        let estado = app.state::<Estado>();
        *estado.ultima_pos.lock().unwrap() = Some((x, y));
    }

    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};

        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0;
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                ancho_fisico as i32,
                alto_fisico as i32,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        window
            .set_size(LogicalSize::new(ancho_logico, alto_logico))
            .map_err(|e| e.to_string())?;
        window
            .set_position(PhysicalPosition::new(x, y))
            .map_err(|e| e.to_string())
    }
}

fn registrar_movimiento_notch(app: &AppHandle, window: &WebviewWindow) {
    let app_cl = app.clone();
    let window_cl = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Moved(pos) = event {
            let estado = app_cl.state::<Estado>();
            let ultima = *estado.ultima_pos.lock().unwrap();
            if ultima == Some((pos.x, pos.y)) {
                return;
            }
            let Ok(fisico) = window_cl.inner_size() else {
                return;
            };
            let nueva = ancla_de(pos.x, pos.y, fisico.width);
            *estado.ancla.lock().unwrap() = Some(nueva);
            programar_guardado_ancla(&estado, Some(nueva));
        }
    });
}

pub fn reposicionar_notch_actual(app: &AppHandle) -> Result<(), String> {
    let Some(window) = app.get_webview_window("notch") else {
        return Ok(());
    };
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let fisico = window.inner_size().map_err(|e| e.to_string())?;
    let ancho = (f64::from(fisico.width) / scale).round() as u32;
    let alto = (f64::from(fisico.height) / scale).round() as u32;
    ubicar_notch(app, &window, ancho, alto)
}

/// Cambió el idioma: las ventanas que ya están abiertas cambian su título.
pub fn retitular(app: &AppHandle) {
    for (etiqueta, clave) in [
        ("origen", "win.colmena"),
        ("colmena", "win.colmena"),
        ("notebook", "win.notebook"),
        ("atajos", "win.atajos"),
        ("diagnostico", "win.diagnostico"),
        ("reunion", "win.reunion"),
    ] {
        if let Some(w) = app.get_webview_window(etiqueta) {
            let _ = w.set_title(t(clave));
        }
    }
}

pub fn crear_origen(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("origen") {
        w.show().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(w);
    }
    WebviewWindowBuilder::new(app, "origen", WebviewUrl::App("origen.html".into()))
        .title(t("win.colmena"))
        .inner_size(420.0, 260.0)
        .resizable(false)
        .additional_browser_args(ARGS)
        .build()
        .map_err(|e| e.to_string())
}

pub fn crear_notebook(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("notebook") {
        w.show().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(w);
    }
    WebviewWindowBuilder::new(app, "notebook", WebviewUrl::App("notebook.html".into()))
        .title(t("win.notebook"))
        .inner_size(420.0, 300.0)
        .resizable(false)
        .additional_browser_args(ARGS)
        .build()
        .map_err(|e| e.to_string())
}

pub fn crear_atajos(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("atajos") {
        w.show().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(w);
    }
    let window = WebviewWindowBuilder::new(app, "atajos", WebviewUrl::App("atajos.html".into()))
        .title(t("win.atajos"))
        .inner_size(460.0, 340.0)
        .center()
        .resizable(false)
        .additional_browser_args(ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    // Si la ventana se cierra a mitad de una grabación, los atajos vuelven igual.
    let app_cl = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            crate::atajos::reanudar(&app_cl);
        }
    });
    Ok(window)
}

pub fn crear_diagnostico(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("diagnostico") {
        w.show().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(w);
    }
    WebviewWindowBuilder::new(app, "diagnostico", WebviewUrl::App("diagnostico.html".into()))
        .title(t("win.diagnostico"))
        .inner_size(520.0, 640.0)
        .center()
        .additional_browser_args(ARGS)
        .build()
        .map_err(|e| e.to_string())
}

/// Muestra el notch si está oculto y lo oculta si está visible.
pub fn alternar_notch(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("notch") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
        } else {
            let _ = w.show();
            let _ = estilo_notch(&w, true);
        }
    }
}

/// Trae la ventana grande al frente sin recargarla; si no existe, la abre.
pub fn traer_colmena(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("colmena") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    let origen = app.state::<Estado>().origen.lock().unwrap().clone();
    if let Some(o) = origen {
        let _ = abrir_colmena_ventana(app, &o, None);
    }
}

pub fn crear_notch(app: &AppHandle, origen: &str) -> Result<WebviewWindow, String> {
    let url = url_notch(origen);
    let window = WebviewWindowBuilder::new(
        app,
        "notch",
        WebviewUrl::External(url.parse().map_err(|_| "url inválida")?),
    )
    .decorations(false)
    .transparent(true)
    .background_color(TRANSPARENTE)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .resizable(false)
    .shadow(false)
    .inner_size(240.0, 64.0)
    .additional_browser_args(ARGS)
    .build()
    .map_err(|e| e.to_string())?;

    estilo_notch(&window, true)?;
    registrar_movimiento_notch(app, &window);
    ubicar_notch(app, &window, 240, 64)?;
    Ok(window)
}

const ETIQUETA_REUNION: &str = "reunion";

/// Ventana "Reunión": se abre al empezar a escuchar y sigue la reunión, sin marco de Windows
/// (la página la arrastra desde su encabezado y los bordes la redimensionan).
/// Si ya existe la trae al frente; solo se abre con una reunión en curso.
/// `punto`: centro de la pastilla del notch que se tocó (px CSS de la ventana del notch), de donde sale la abejita.
pub fn mostrar_reunion(app: &AppHandle, animar: bool, punto: Option<(f64, f64)>) -> Result<(), String> {
    if !crate::reunion::escuchando(app) {
        return Ok(());
    }
    let ventana = app.get_webview_window(ETIQUETA_REUNION);
    match vuelo::al_mostrar(lugar_reunion(app)) {
        AlMostrar::Nada => return Ok(()),
        AlMostrar::SalirDelNotch if ventana.is_some() => return salir_del_notch(app, animar, punto),
        AlMostrar::SalirDelNotch => poner_lugar(app, Lugar::Normal),
        AlMostrar::Traer => {}
    }
    if let Some(w) = ventana {
        let _ = w.show();
        let _ = w.unminimize();
        return w.set_focus().map_err(|e| e.to_string());
    }
    let origen = app
        .state::<Estado>()
        .origen
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "sin origen".to_string())?;
    crear_reunion(app, &origen)
}

/// Termina con la ventana (no con la X: esa solo la oculta).
/// Primero cancela la animación en curso (bajo el lock del lugar, para que no aterrice después) y recién
/// después destruye la ventana, así ningún paso pendiente toca una ventana que ya no existe.
pub fn cerrar_reunion(app: &AppHandle) {
    let estado = app.state::<Estado>();
    {
        let mut lugar = estado.reunion_lugar.lock().unwrap();
        estado.reunion_vuelo_gen.fetch_add(1, Ordering::SeqCst);
        *lugar = Lugar::Normal;
        *estado.reunion_partida.lock().unwrap() = None;
        *estado.reunion_alto_abierto.lock().unwrap() = None;
        let _ = app.emit_to("notch", "reunion-en-notch", false);
    }
    if let Some(w) = app.get_webview_window(ETIQUETA_REUNION) {
        let _ = w.destroy();
    }
}

fn lugar_reunion(app: &AppHandle) -> Lugar {
    *app.state::<Estado>().reunion_lugar.lock().unwrap()
}

fn poner_lugar(app: &AppHandle, l: Lugar) {
    *app.state::<Estado>().reunion_lugar.lock().unwrap() = l;
}

/// Revisa y pasa a `Volando` bajo un único lock.
fn despegar(app: &AppHandle, desde: Lugar) -> bool {
    vuelo::despegar(&mut app.state::<Estado>().reunion_lugar.lock().unwrap(), desde)
}

fn abortar(app: &AppHandle, desde: Lugar) {
    vuelo::abortar(&mut app.state::<Estado>().reunion_lugar.lock().unwrap(), desde);
}

fn rect_ventana(w: &WebviewWindow) -> Result<VentanaGuardada, String> {
    let pos = w.outer_position().map_err(|e| e.to_string())?;
    let tam = w.inner_size().map_err(|e| e.to_string())?;
    Ok(VentanaGuardada { x: pos.x, y: pos.y, ancho: tam.width, alto: tam.height })
}

#[derive(Clone, Copy)]
enum Fin {
    Ocultar,
    Enfocar,
}

fn nuevo_gen(app: &AppHandle) -> u64 {
    app.state::<Estado>().reunion_vuelo_gen.fetch_add(1, Ordering::SeqCst) + 1
}

/// Guarda la ventana "Reunión" en el notch sin moverla: la ventana se oculta en su lugar. Devuelve "directo" (sin animación).
/// Si no puede ir (ya está en camino o ya está guardada) devuelve error, así la página se restaura.
pub fn reunion_al_notch(app: &AppHandle, animar: bool) -> Result<&'static str, String> {
    if !despegar(app, Lugar::Normal) {
        return Err("la ventana no está en su lugar".to_string());
    }
    let preparar = || -> Result<(WebviewWindow, VentanaGuardada), String> {
        let w = app.get_webview_window(ETIQUETA_REUNION).ok_or_else(|| "sin ventana".to_string())?;
        let partida = rect_ventana(&w)?;
        Ok((w, partida))
    };
    let (w, partida) = preparar().inspect_err(|_| abortar(app, Lugar::Normal))?;
    *app.state::<Estado>().reunion_partida.lock().unwrap() = Some(partida);
    let gen = nuevo_gen(app);
    let _ = animar;
    terminar_vuelo(app, &w, Fin::Ocultar, gen);
    Ok("directo")
}

/// Saca la ventana del notch: se muestra en su lugar y la página abre la tarjeta. Ante un error antes de mostrarla, el lugar
/// vuelve a `EnNotch` (si no, la ventana no volvería nunca).
fn salir_del_notch(app: &AppHandle, animar: bool, punto: Option<(f64, f64)>) -> Result<(), String> {
    if !despegar(app, Lugar::EnNotch) {
        return Ok(());
    }
    let preparar = || -> Result<(WebviewWindow, VentanaGuardada), String> {
        let w = app.get_webview_window(ETIQUETA_REUNION).ok_or_else(|| "sin ventana".to_string())?;
        let guardada = *app.state::<Estado>().reunion_partida.lock().unwrap();
        let partida = match guardada {
            Some(p) => p,
            None => rect_ventana(&w)?,
        };
        Ok((w, partida))
    };
    let (w, partida) = preparar().inspect_err(|_| abortar(app, Lugar::EnNotch))?;
    let gen = nuevo_gen(app);
    let _ = w.unminimize();
    let _ = w.set_position(tauri::PhysicalPosition::new(partida.x, partida.y));
    let _ = (animar, punto);
    let _ = app.emit_to(ETIQUETA_REUNION, "reunion-vuelo", "aparece");
    w.show().map_err(|e| e.to_string()).inspect_err(|_| abortar(app, Lugar::EnNotch))?;
    terminar_vuelo(app, &w, Fin::Enfocar, gen);
    Ok(())
}

/// Aterriza solo si la animación `gen` sigue vigente: la revisión, el cambio de lugar y el aviso van bajo
/// el lock del lugar, el mismo que toma `cerrar_reunion`, así un cierre no queda pisado por un aterrizaje.
fn terminar_vuelo(app: &AppHandle, w: &WebviewWindow, fin: Fin, gen: u64) {
    let estado = app.state::<Estado>();
    if estado.reunion_vuelo_gen.load(Ordering::SeqCst) != gen {
        return;
    }
    let en_notch = matches!(fin, Fin::Ocultar);
    if en_notch {
        let _ = w.hide();
    } else {
        let _ = w.set_focus();
    }
    let mut lugar = estado.reunion_lugar.lock().unwrap();
    let vigente = estado.reunion_vuelo_gen.load(Ordering::SeqCst) == gen;
    if vuelo::aterrizar(&mut lugar, en_notch, vigente) {
        let _ = app.emit_to("notch", "reunion-en-notch", en_notch);
    }
}

fn crear_reunion(app: &AppHandle, origen: &str) -> Result<(), String> {
    *app.state::<Estado>().reunion_alto_abierto.lock().unwrap() = None;
    let url = url_reunion(origen);
    let window = WebviewWindowBuilder::new(
        app,
        ETIQUETA_REUNION,
        WebviewUrl::External(url.parse().map_err(|_| "url inválida")?),
    )
    .title(t("win.reunion"))
    .decorations(false)
    .transparent(true)
    .background_color(TRANSPARENTE)
    .shadow(false)
    .resizable(true)
    .always_on_top(true)
    .visible(false)
    .inner_size(TAMANO_INICIAL.0, TAMANO_INICIAL.1)
    .min_inner_size(f64::from(ANCHO_MIN), f64::from(ALTO_MIN))
    .additional_browser_args(ARGS)
    .build()
    .map_err(|e| e.to_string())?;

    let monitores: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(monitor_rect).collect();
    if let Some(v) = recordada(cfg_desde_app(app).reunion_ventana, &monitores) {
        let _ = window.set_size(tauri::PhysicalSize::new(v.ancho, v.alto));
        let _ = window.set_position(tauri::PhysicalPosition::new(v.x, v.y));
    }
    registrar_eventos_reunion(app, &window);
    // Si se comparte pantalla, la ventana sigue la misma regla que el notch durante la reunión.
    aplicar_visibilidad(app, cfg_desde_app(app).nudo.se_ve_al_compartir, crate::reunion::escuchando(app))?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

/// La X solo oculta la ventana (la reunión sigue); moverla o cambiarle el tamaño se recuerda.
fn registrar_eventos_reunion(app: &AppHandle, window: &WebviewWindow) {
    let app_cl = app.clone();
    let window_cl = window.clone();
    let gen = Arc::new(AtomicU64::new(0));
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window_cl.hide();
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => programar_guardado_reunion(&app_cl, &window_cl, &gen),
        _ => {}
    });
}

fn programar_guardado_reunion(app: &AppHandle, window: &WebviewWindow, gen_atom: &Arc<AtomicU64>) {
    // Los puntos del vuelo y el escondite en el notch no son "su lugar".
    if !vuelo::guarda_posicion(lugar_reunion(app)) {
        return;
    }
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(tam)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let actual = VentanaGuardada { x: pos.x, y: pos.y, ancho: tam.width, alto: tam.height };
    // Achicada se recuerda con el alto que tenía abierta.
    let v = ventana_reunion::a_guardar(actual, *app.state::<Estado>().reunion_alto_abierto.lock().unwrap());
    let gen = gen_atom.fetch_add(1, Ordering::SeqCst) + 1;
    let gen_atom = Arc::clone(gen_atom);
    let ruta = app.state::<Estado>().ruta_config.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        if gen_atom.load(Ordering::SeqCst) != gen {
            return;
        }
        let mut cfg = std::fs::read_to_string(&ruta).map(|t| leer_config(&t)).unwrap_or_default();
        cfg.reunion_ventana = Some(v);
        let _ = crate::escribir_config_archivo(&ruta, &colmena_nucleo::config::escribir_config(&cfg));
    });
}

/// Achica la ventana "Reunión" (barra + una línea, `alto` lógico que manda la página) o la vuelve a abrir.
/// Achicada no se redimensiona; al abrir vuelve al alto guardado. Sin alto guardado, abrir no hace nada
/// (la página lo pide al montarse por si se recargó achicada). El lock no se sostiene mientras se toca la ventana:
/// el `Resized` que dispara corre en el hilo principal y lo vuelve a tomar.
pub fn achicar_reunion(w: &WebviewWindow, estado: &Estado, achicada: bool, alto: Option<f64>) -> Result<(), String> {
    let tam = w.inner_size().map_err(|e| e.to_string())?;
    let escala = w.scale_factor().map_err(|e| e.to_string())?;
    if achicada {
        let logico = alto.ok_or_else(|| "falta el alto".to_string())?;
        let fisico = ventana_reunion::alto_achicado(logico, escala)?;
        let previo = *estado.reunion_alto_abierto.lock().unwrap();
        let nuevo = ventana_reunion::abierto_al_achicar(previo, tam.height);
        *estado.reunion_alto_abierto.lock().unwrap() = nuevo;
        let r = w
            .set_resizable(false)
            .and_then(|_| w.set_min_size(Some(tauri::LogicalSize::new(f64::from(ANCHO_MIN), logico))))
            .and_then(|_| w.set_size(tauri::PhysicalSize::new(tam.width, fisico)))
            .map_err(|e| e.to_string());
        *estado.reunion_alto_abierto.lock().unwrap() = ventana_reunion::abierto_tras_achicar(previo, nuevo, r.is_ok());
        if r.is_err() {
            // Deshace lo que alcanzó a cambiar: vuelve a redimensionarse con el mínimo de siempre.
            let _ = w.set_min_size(Some(tauri::LogicalSize::new(f64::from(ANCHO_MIN), f64::from(ALTO_MIN))));
            let _ = w.set_resizable(true);
        }
        return r;
    }
    let min_fisico = (f64::from(ALTO_MIN) * escala).ceil() as u32;
    // Se lee sin sacar: si la ventana no vuelve, el alto abierto sigue recordado para el próximo intento.
    let guardado = *estado.reunion_alto_abierto.lock().unwrap();
    let Some(alto_abierto) = ventana_reunion::alto_al_abrir(guardado, min_fisico) else {
        return Ok(());
    };
    let r = w
        .set_size(tauri::PhysicalSize::new(tam.width, alto_abierto))
        .and_then(|_| w.set_min_size(Some(tauri::LogicalSize::new(f64::from(ANCHO_MIN), f64::from(ALTO_MIN)))))
        .and_then(|_| w.set_resizable(true))
        .map_err(|e| e.to_string());
    let mut abierto = estado.reunion_alto_abierto.lock().unwrap();
    *abierto = ventana_reunion::abierto_tras_agrandar(*abierto, r.is_ok());
    r
}

/// Con una reunión en curso el notch también se oculta al compartir, salvo que el interruptor diga que se vea.
/// Si una ventana falla, igual se aplica a las demás y se devuelve el primer error.
pub fn aplicar_visibilidad(app: &AppHandle, se_ve: bool, escuchando: bool) -> Result<(), String> {
    use colmena_nucleo::reunion::visibilidad::{afinidades, aplicar_todas};

    aplicar_todas(afinidades(escuchando, se_ve), |(label, visible)| match app.get_webview_window(label) {
        Some(w) => afinidad_pantalla(&w, visible),
        None => Ok(()),
    })
}

/// Aplica la afinidad primero y guarda solo si salió bien: la config nunca dice "no se ve" sin que sea cierto.
/// Si algo falla, vuelve a la afinidad de antes. Con el candado de la visibilidad: nunca desde el hilo principal.
pub fn cambiar_visibilidad(app: &AppHandle, estado: &Estado, se_ve: bool) -> Result<(), String> {
    let _candado = candado_visibilidad(estado);
    let mut nudo = cfg_desde_app(app).nudo;
    let antes = nudo.se_ve_al_compartir;
    let escuchando = estado.reunion.escuchando.load(Ordering::SeqCst);
    let resultado = aplicar_visibilidad(app, se_ve, escuchando).and_then(|_| {
        nudo.se_ve_al_compartir = se_ve;
        crate::bandeja::guardar_nudo(estado, nudo)
    });
    if resultado.is_err() {
        let _ = aplicar_visibilidad(app, antes, escuchando);
    }
    resultado
}

/// El candado de la visibilidad (ver `Estado::visibilidad`). Nunca desde el hilo principal.
pub fn candado_visibilidad(estado: &crate::Estado) -> std::sync::MutexGuard<'_, ()> {
    estado.visibilidad.lock().unwrap_or_else(|e| e.into_inner())
}

/// `set_content_protected` hace `SetWindowDisplayAffinity` en el hilo dueño de la ventana, sea cual sea el hilo que llame.
fn afinidad_pantalla(window: &WebviewWindow, se_ve: bool) -> Result<(), String> {
    window
        .set_content_protected(!se_ve)
        .map_err(|_| "no pude ocultar la ventana de la captura".to_string())
}

pub fn abrir_colmena_url(app: &AppHandle, url: &str) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("colmena") {
        window
            .navigate(Url::parse(url).map_err(|_| "url inválida".to_string())?)
            .map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(
        app,
        "colmena",
        WebviewUrl::External(url.parse().map_err(|_| "url inválida")?),
    )
    .title(t("win.colmena"))
    .inner_size(1280.0, 820.0)
    .visible(false)
    .additional_browser_args(ARGS)
    .build()
    .map_err(|e| e.to_string())?;

    // Lo guardado solo vale si cae en un monitor conectado; si no, queda 1280x820 donde el sistema la ponga.
    let monitores: Vec<Rect> = app.available_monitors().unwrap_or_default().iter().map(monitor_rect).collect();
    if let Some(v) = recordada(cfg_desde_app(app).colmena_ventana, &monitores) {
        let _ = window.set_size(tauri::PhysicalSize::new(v.ancho, v.alto));
        let _ = window.set_position(tauri::PhysicalPosition::new(v.x, v.y));
    }
    registrar_eventos_colmena(app, &window);
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

/// La X solo oculta la ventana; moverla o cambiarle el tamaño se recuerda.
fn registrar_eventos_colmena(app: &AppHandle, window: &WebviewWindow) {
    let app_cl = app.clone();
    let window_cl = window.clone();
    let gen = Arc::new(AtomicU64::new(0));
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window_cl.hide();
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => programar_guardado_colmena(&app_cl, &window_cl, &gen),
        _ => {}
    });
}

fn programar_guardado_colmena(app: &AppHandle, window: &WebviewWindow, gen_atom: &Arc<AtomicU64>) {
    // Minimizada o maximizada, la posición que informa el sistema no es "su lugar": queda lo último guardado.
    if window.is_minimized().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(tam)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let v = VentanaGuardada { x: pos.x, y: pos.y, ancho: tam.width, alto: tam.height };
    let gen = gen_atom.fetch_add(1, Ordering::SeqCst) + 1;
    let gen_atom = Arc::clone(gen_atom);
    let ruta = app.state::<Estado>().ruta_config.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        if gen_atom.load(Ordering::SeqCst) != gen {
            return;
        }
        let mut cfg = std::fs::read_to_string(&ruta).map(|t| leer_config(&t)).unwrap_or_default();
        cfg.colmena_ventana = Some(v);
        let _ = crate::escribir_config_archivo(&ruta, &colmena_nucleo::config::escribir_config(&cfg));
    });
}

pub fn abrir_colmena_ventana(
    app: &AppHandle,
    origen: &str,
    sesion: Option<String>,
) -> Result<(), String> {
    let sid = sesion.as_deref();
    let url = url_colmena(origen, sid);
    abrir_colmena_url(app, &url)
}

pub fn notch_tamano_ventana(
    app: &AppHandle,
    window: &WebviewWindow,
    ancho: u32,
    alto: u32,
    foco: bool,
) -> Result<(), String> {
    ubicar_notch(app, window, ancho, alto)?;
    aplicar_foco(window, foco)
}

/// Ejecuta los pasos de `pasos_foco`. El último, `EnfocarContenido`, es el que faltaba: en Windows
/// `set_focus` activa la ventana nativa pero WebView2 no siempre le pasa el teclado a la página
/// (y si la ventana ya estaba al frente, tao ni siquiera la reactiva). `Webview::set_focus` hace el
/// `MoveFocus(PROGRAMMATIC)` del controlador. Los mensajes van al hilo principal en este orden.
fn aplicar_foco(window: &WebviewWindow, foco: bool) -> Result<(), String> {
    let visible = window.is_visible().unwrap_or(true);
    for paso in pasos_foco(visible, foco) {
        match paso {
            PasoFoco::Mostrar => window.show().map_err(|e| e.to_string())?,
            PasoFoco::PermitirActivar => estilo_notch(window, false)?,
            PasoFoco::ImpedirActivar => estilo_notch(window, true)?,
            PasoFoco::TraerAlFrente => window.set_focus().map_err(|e| e.to_string())?,
            PasoFoco::EnfocarContenido => {
                AsRef::<tauri::Webview>::as_ref(window).set_focus().map_err(|e| e.to_string())?
            }
        }
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) fn notch_forma_ventana(window: &WebviewWindow, region: RegionFisica) -> Result<(), String> {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn};

    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as HWND;
    let rgn = unsafe {
        CreateRoundRectRgn(
            region.izquierda,
            region.arriba,
            region.derecha + 1,
            region.abajo + 1,
            region.diametro_esquina,
            region.diametro_esquina,
        )
    };
    if rgn.is_null() {
        return Err("no se pudo crear la región".into());
    }
    let ok = unsafe { SetWindowRgn(hwnd, rgn, 1) };
    if ok == 0 {
        unsafe {
            DeleteObject(rgn);
        }
        return Err("no se pudo aplicar la región".into());
    }
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn notch_forma_ventana(_window: &WebviewWindow, _region: RegionFisica) -> Result<(), String> {
    Ok(())
}

pub fn mostrar_notch_sin_foco(window: &WebviewWindow) -> Result<(), String> {
    if !window.is_visible().unwrap_or(true) {
        // El estilo va antes: con NOACTIVATE puesto, mostrarla no le roba el foco a la ventana de Ando.
        estilo_notch(window, true)?;
        window.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn mostrar_notch_con_foco(window: &WebviewWindow) -> Result<(), String> {
    aplicar_foco(window, true)
}
