mod actualizador;
mod atajos;
mod bandeja;
mod consumo;
mod diagnostico;
mod entornos;
mod navegador;
mod navegador_cdp;
mod registro;
mod reunion;
mod toasts;
mod tuneles;
mod ventanas;

use colmena_nucleo::config::{config_legible, escribir_config, leer_config, limpiar_idioma_viejo, Config};
use colmena_nucleo::apertura_pendiente::AperturaPendiente;
use colmena_nucleo::posicion::Ancla;
use colmena_nucleo::registro::{Nivel, Origen};
use colmena_nucleo::textos::{aplicar_preferencia, fijar_idioma, idioma_actual, t, Idioma};
use colmena_nucleo::toast::{clave_toast, tag_toast, validar_pedido, validar_toast, xml_toast, AvisoToast};
use colmena_nucleo::validar::{
    es_url_local, mismo_origen, url_biblioteca, url_mr, validar_aviso, validar_origen, validar_sesion,
    validar_tamano, validar_url_externa,
};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::CapabilityBuilder;
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::{AppHandle, Listener, Manager, RunEvent, State, WebviewWindow, Wry};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_autostart::MacosLauncher;

pub struct Estado {
    pub origen: Mutex<Option<String>>,
    pub ruta_config: PathBuf,
    pub monitor_checks: Mutex<Vec<CheckMenuItem<Wry>>>,
    pub atajo_submenu: Mutex<Option<tauri::menu::Submenu<Wry>>>,
    pub atajos: Mutex<atajos::EstadoAtajos>,
    pub ancla: Mutex<Option<Ancla>>,
    pub ultima_pos: Mutex<Option<(i32, i32)>>,
    pub ancla_guardado_gen: Arc<AtomicU64>,
    pub tuneles: tuneles::Tuneles,
    pub apertura_escribir: Mutex<AperturaPendiente>,
    pub navegador: navegador::EstadoNavegador,
    pub aviso_atajo: Mutex<Option<String>>,
    pub se_ve_check: Mutex<Option<CheckMenuItem<Wry>>>,
    pub toasts_check: Mutex<Option<CheckMenuItem<Wry>>>,
    pub reunion: reunion::EstadoReunion,
    pub reunion_bandeja: Mutex<Option<(Menu<Wry>, MenuItem<Wry>)>>,
    /// Dónde está la ventana "Reunión": en su lugar, volando o guardada en el notch.
    pub reunion_lugar: Mutex<colmena_nucleo::reunion::vuelo::Lugar>,
    /// Posición y tamaño antes de guardarla en el notch (a donde vuelve).
    pub reunion_partida: Mutex<Option<colmena_nucleo::reunion::ventana::VentanaGuardada>>,
    /// Alto físico que tenía la ventana "Reunión" antes de achicarla (`None`: no está achicada).
    pub reunion_alto_abierto: Mutex<Option<u32>>,
    /// Sube al empezar un vuelo o cerrar la ventana: el vuelo anterior se corta.
    pub reunion_vuelo_gen: Arc<AtomicU64>,
    /// Última forma de la pastilla del notch (px físicos de su ventana): adónde entra la abejita.
    pub notch_pastilla: Mutex<Option<colmena_nucleo::forma::RegionFisica>>,
    /// Serializa quién cambia la afinidad de captura: el interruptor "se ve al compartir" y
    /// la reunión. Nunca se toma en el hilo principal (quien lo tiene puede estar esperando a ese hilo).
    pub visibilidad: Mutex<()>,
    /// Sesiones que esperan al usuario (0..=99), según el notch: el globito del ícono de la bandeja.
    pub bandeja_contador: Mutex<u32>,
}

pub(crate) fn programar_guardado_ancla(estado: &Estado, ancla: Option<Ancla>) {
    let gen_atom = Arc::clone(&estado.ancla_guardado_gen);
    let gen = gen_atom.fetch_add(1, Ordering::SeqCst) + 1;
    let ruta = estado.ruta_config.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(400));
        if gen_atom.load(Ordering::SeqCst) != gen {
            return;
        }
        let mut cfg = std::fs::read_to_string(&ruta)
            .map(|t| leer_config(&t))
            .unwrap_or_default();
        cfg.ancla = ancla;
        let _ = escribir_config_archivo(&ruta, &escribir_config(&cfg));
    });
}

/// Escribe la config sin que un lector la vea a medias: temporal en el mismo directorio y rename encima.
pub(crate) fn escribir_config_archivo(ruta: &std::path::Path, texto: &str) -> std::io::Result<()> {
    let mut tmp = ruta.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    std::fs::write(&tmp, texto)?;
    std::fs::rename(&tmp, ruta).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })
}

fn leer_config_archivo(ruta: &PathBuf) -> Config {
    std::fs::read_to_string(ruta)
        .map(|t| leer_config(&t))
        .unwrap_or_default()
}

pub(crate) fn exige_ventana(
    window: &WebviewWindow,
    estado: &Estado,
    label: &str,
) -> Result<String, String> {
    if window.label() != label {
        return Err("no permitido".into());
    }
    let origen = estado
        .origen
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "no permitido".to_string())?;
    let url = window.url().map_err(|_| "no permitido".to_string())?;
    if !mismo_origen(url.as_str(), &origen) {
        return Err("no permitido".into());
    }
    Ok(origen)
}

/// Los comandos de la reunión los puede pedir el notch o la ventana "Reunión".
pub(crate) fn exige_notch_o_reunion(window: &WebviewWindow, estado: &Estado) -> Result<String, String> {
    exige_ventana(window, estado, "notch").or_else(|_| exige_ventana(window, estado, "reunion"))
}

pub(crate) fn exige_notch(window: &WebviewWindow, estado: &Estado) -> Result<String, String> {
    exige_ventana(window, estado, "notch")
}

pub fn arrancar(app: &AppHandle, estado: &Estado) -> Result<(), String> {
    let origen = estado
        .origen
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "sin origen".to_string())?;

    app.add_capability(
        CapabilityBuilder::new("notch-remoto")
            .remote(format!("{origen}/*"))
            .local(false)
            .window("notch")
            .permission("allow-notch-tamano")
            .permission("allow-abrir-colmena")
            .permission("allow-abrir-biblioteca")
            .permission("allow-abrir-mr")
            .permission("allow-abrir-url")
            .permission("allow-mostrar-aviso")
            .permission("allow-bandeja-contador")
            .permission("allow-idioma-elegido")
            .permission("allow-idioma-leer")
            .permission("allow-toast-mostrar")
            .permission("allow-toast-quitar")
            .permission("allow-toast-limpiar")
            .permission("allow-toast-acuse")
            .permission("allow-notch-arrastrar")
            .permission("allow-notch-forma")
            .permission("allow-atajos-pc-informe")
            .permission("allow-atajos-pc-cambiar")
            .permission("allow-reunion-escuchar")
            .permission("allow-reunion-pausar")
            .permission("allow-reunion-seguir")
            .permission("allow-reunion-terminar")
            .permission("allow-reunion-estado")
            .permission("allow-reunion-mostrar-ventana")
            .permission("allow-reunion-ventana-en-notch")
            .permission("allow-registro-pendiente")
            .permission("allow-registro-enviado")
            .permission("allow-registro-anotar")
            .permission("allow-registro-evento")
            .permission("allow-navegador-op")
            .permission("core:event:allow-listen")
            .permission("core:event:allow-emit"),
    )
    .map_err(|e| e.to_string())?;

    app.add_capability(
        CapabilityBuilder::new("reunion-remoto")
            .remote(format!("{origen}/*"))
            .local(false)
            .window("reunion")
            .permission("allow-reunion-escuchar")
            .permission("allow-reunion-pausar")
            .permission("allow-reunion-seguir")
            .permission("allow-reunion-terminar")
            .permission("allow-reunion-estado")
            .permission("allow-reunion-arrastrar")
            .permission("allow-reunion-al-notch")
            .permission("allow-reunion-achicar")
            .permission("core:event:allow-listen")
            .permission("core:event:allow-emit"),
    )
    .map_err(|e| e.to_string())?;

    app.add_capability(
        CapabilityBuilder::new("entornos-remoto")
            .remote(format!("{origen}/*"))
            .local(false)
            .window("colmena")
            .permission("allow-entorno-abrir")
            .permission("allow-entorno-cerrar")
            .permission("allow-entornos-estado")
            .permission("allow-abrir-ajuste-notebook")
            .permission("allow-navegador-abrir"),
    )
    .map_err(|e| e.to_string())?;

    if app.get_webview_window("notch").is_none() {
        ventanas::crear_notch(app, &origen)?;
    }

    let cfg = leer_config_archivo(&estado.ruta_config);
    bandeja::aplicar_arranque(app, &cfg);
    atajos::arrancar(app, &cfg.atajos);
    actualizador::buscar(app, true);
    actualizador::arrancar_temporizador(app);
    actualizador::resultado_del_arranque(app);
    consumo::arrancar(app);
    Ok(())
}

#[tauri::command]
fn notch_arrastrar(window: WebviewWindow, estado: State<'_, Estado>) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
fn notch_tamano(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    ancho: u32,
    alto: u32,
    foco: bool,
) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let (ancho, alto) = validar_tamano(ancho, alto)?;
    ventanas::notch_tamano_ventana(&app, &window, ancho, alto, foco)
}

#[tauri::command]
fn notch_forma(
    window: WebviewWindow,
    estado: State<'_, Estado>,
    x: f64,
    y: f64,
    ancho: f64,
    alto: f64,
    radio: f64,
) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let factor = window.scale_factor().map_err(|e| e.to_string())?;
    let inner = window.inner_size().map_err(|e| e.to_string())?;
    let region = colmena_nucleo::forma::region_desde_pastilla(
        x,
        y,
        ancho,
        alto,
        radio,
        factor,
        inner.width,
        inner.height,
    )?;
    *estado.notch_pastilla.lock().unwrap() = Some(region.clone());
    ventanas::notch_forma_ventana(&window, region)
}

// async: crear ventanas desde un comando sync bloquea el hilo principal en Windows (wry#583).
#[tauri::command]
async fn abrir_colmena(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    sesion: Option<String>,
) -> Result<(), String> {
    let origen = exige_notch(&window, &estado)?;
    let sid = sesion.filter(|s| validar_sesion(s));
    ventanas::abrir_colmena_ventana(&app, &origen, sid)
}

#[tauri::command]
async fn abrir_biblioteca(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    item: String,
) -> Result<(), String> {
    let origen = exige_notch(&window, &estado)?;
    let url = url_biblioteca(&origen, &item).ok_or_else(|| "ítem inválido".to_string())?;
    ventanas::abrir_colmena_url(&app, &url)
}

/// Abre Colmena en el MR `proyecto:iid`.
#[tauri::command]
async fn abrir_mr(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    r: String,
) -> Result<(), String> {
    let origen = exige_notch(&window, &estado)?;
    let url = url_mr(&origen, &r).ok_or_else(|| "referencia inválida".to_string())?;
    ventanas::abrir_colmena_url(&app, &url)
}

/// Abre un enlace externo (https, sin credenciales ni IP) en el navegador del sistema.
#[tauri::command]
fn abrir_url(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    url: String,
) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let hosts = leer_config_archivo(&estado.ruta_config).hosts_tickets;
    if !validar_url_externa(&url, &hosts) {
        return Err("enlace inválido".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn mostrar_aviso(
    window: WebviewWindow,
    estado: State<'_, Estado>,
    tipo: String,
) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    if !validar_aviso(&tipo) {
        return Err("aviso inválido".into());
    }
    ventanas::mostrar_notch_sin_foco(&window)
}

/// El notch cuenta las sesiones que esperan y la bandeja lo muestra (ícono y tooltip); sin cambios no redibuja.
#[tauri::command]
fn bandeja_contador(app: AppHandle, window: WebviewWindow, estado: State<'_, Estado>, n: u32) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let n = n.min(99);
    {
        let mut actual = estado.bandeja_contador.lock().unwrap();
        if *actual == n {
            return Ok(());
        }
        *actual = n;
    }
    bandeja::actualizar_contador(&app);
    Ok(())
}

/// El notch escala un aviso sin atender a un toast de Windows. El XML lo arma el núcleo con el texto escapado;
/// si la config los apaga (o ese tipo no va), no sale nada.
#[tauri::command]
fn toast_mostrar(app: AppHandle, window: WebviewWindow, estado: State<'_, Estado>, aviso: AvisoToast) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let aviso = validar_toast(aviso)?;
    if !leer_config_archivo(&estado.ruta_config).toasts.admite(&aviso.kind) {
        return Ok(());
    }
    toasts::mostrar(&app, &xml_toast(&aviso), &tag_toast(&clave_toast(&aviso)))
}

/// Quita el toast de una sesión (o de un pedido de pestaña) cuando el notch lo da por resuelto o leído.
#[tauri::command]
fn toast_quitar(window: WebviewWindow, estado: State<'_, Estado>, clave: String) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    if !validar_sesion(&clave) && !validar_pedido(&clave) {
        return Err("clave inválida".into());
    }
    toasts::quitar(&tag_toast(&clave));
    Ok(())
}

/// El notch recién cargado no sabe qué toasts mostró antes: los borra todos para que ninguno quede colgado.
#[tauri::command]
fn toast_limpiar(window: WebviewWindow, estado: State<'_, Estado>) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    toasts::limpiar();
    Ok(())
}

/// El notch recibió el clic de un toast: la app deja de esperar para abrir la sesión por su cuenta.
#[tauri::command]
fn toast_acuse(window: WebviewWindow, estado: State<'_, Estado>) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    toasts::acusar();
    Ok(())
}

#[cfg(windows)]
fn idioma_del_sistema() -> Idioma {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultLocaleName(nombre: *mut u16, largo: i32) -> i32;
    }
    let mut buf = [0u16; 85];
    // SAFETY: el buffer mide `largo` u16 y la función escribe como mucho eso.
    let n = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
    if n > 1 {
        Idioma::desde_locale(&String::from_utf16_lossy(&buf[..n as usize - 1]))
    } else {
        Idioma::Es
    }
}

#[cfg(not(windows))]
fn idioma_del_sistema() -> Idioma {
    std::env::var("LC_ALL")
        .or_else(|_| std::env::var("LANG"))
        .map(|l| Idioma::desde_locale(&l))
        .unwrap_or(Idioma::Es)
}

/// Idioma al arrancar: el que eligió el usuario en el notch; si nunca eligió, el de Windows.
fn idioma_inicial(cfg: &Config) -> Idioma {
    cfg.idioma.as_deref().and_then(Idioma::desde_codigo).unwrap_or_else(idioma_del_sistema)
}

/// El notch avisa el idioma que eligió el usuario (`es` o `en`), o `auto` para volver al de Windows (borra el
/// guardado): el menú de la bandeja, los títulos de ventanas y los textos nuevos pasan a ese idioma. Si ya era ese,
/// no hace nada.
#[tauri::command]
fn idioma_elegido(app: AppHandle, window: WebviewWindow, estado: State<'_, Estado>, idioma: String) -> Result<(), String> {
    exige_notch(&window, &estado)?;
    let (nuevo, guardar) = aplicar_preferencia(&idioma, idioma_del_sistema()).ok_or_else(|| "idioma inválido".to_string())?;
    let mut cfg = leer_config_archivo(&estado.ruta_config);
    if cfg.idioma.as_deref() != guardar {
        cfg.idioma = guardar.map(str::to_string);
        escribir_config_archivo(&estado.ruta_config, &escribir_config(&cfg)).map_err(|e| e.to_string())?;
    }
    if idioma_actual() != nuevo {
        fijar_idioma(nuevo);
        bandeja::rearmar_menu(&app);
        ventanas::retitular(&app);
    }
    Ok(())
}

/// Idioma activo (`es` o `en`) para las pantallas locales y el notch.
#[tauri::command]
fn idioma_leer() -> String {
    idioma_actual().codigo().to_string()
}

// async: arrancar crea el webview notch; desde un comando sync en Windows cuelga la UI (wry#583).
#[tauri::command]
async fn guardar_origen(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    origen: String,
) -> Result<(), String> {
    if window.label() != "origen" {
        return Err("no permitido".into());
    }
    let url = window.url().map_err(|_| "no permitido".to_string())?;
    if !es_url_local(url.as_str()) {
        return Err("no permitido".into());
    }

    let nuevo = validar_origen(&origen)?;
    let had = {
        let guard = estado.origen.lock().unwrap();
        guard.is_some()
    };

    let mut cfg = leer_config_archivo(&estado.ruta_config);
    cfg.origen = Some(nuevo.clone());
    escribir_config_archivo(&estado.ruta_config, &escribir_config(&cfg)).map_err(|e| e.to_string())?;
    *estado.origen.lock().unwrap() = Some(nuevo);

    if had {
        return Err(t("origen.reiniciar").into());
    }

    arrancar(&app, &estado)?;
    if colmena_nucleo::diagnostico::mostrar_primera_vez(&cfg, true) {
        let mut visto = leer_config_archivo(&estado.ruta_config);
        visto.diagnostico_visto = true;
        let _ = escribir_config_archivo(&estado.ruta_config, &escribir_config(&visto));
        let _ = ventanas::crear_diagnostico(&app);
    }
    if window.close().is_err() {
        let _ = window.destroy();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    toasts::fijar_identidad();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("colmena") {
                let _ = w.show();
                let _ = w.set_focus();
            } else if let Some(w) = app.get_webview_window("notch") {
                let _ = w.show();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            notch_tamano,
            notch_forma,
            notch_arrastrar,
            abrir_colmena,
            abrir_biblioteca,
            abrir_mr,
            abrir_url,
            mostrar_aviso,
            bandeja_contador,
            toast_mostrar,
            toast_quitar,
            toast_limpiar,
            toast_acuse,
            guardar_origen,
            entornos::entorno_abrir,
            entornos::entorno_cerrar,
            idioma_elegido,
            idioma_leer,
            entornos::entornos_estado,
            entornos::abrir_ajuste_notebook,
            entornos::leer_notebook,
            entornos::guardar_notebook,
            atajos::leer_atajos,
            atajos::pausar_atajos,
            atajos::reanudar_atajos,
            atajos::probar_atajo,
            atajos::guardar_atajo,
            reunion::reunion_escuchar,
            reunion::reunion_pausar,
            reunion::reunion_seguir,
            reunion::reunion_terminar,
            reunion::reunion_estado,
            reunion::reunion_mostrar_ventana,
            reunion::reunion_arrastrar,
            reunion::reunion_al_notch,
            reunion::reunion_achicar,
            reunion::reunion_ventana_en_notch,
            registro::registro_pendiente,
            registro::registro_enviado,
            registro::registro_anotar,
            registro::registro_evento,
            diagnostico::diagnostico_correr,
            diagnostico::diagnostico_registrar,
            navegador::navegador_op,
            atajos::atajos_pc_informe,
            atajos::atajos_pc_cambiar,
            navegador::navegador_abrir,
            navegador::navegador_ir,
            navegador::navegador_mover,
            navegador::navegador_frenar,
            navegador::navegador_permitir,
            navegador::navegador_barra_estado,
            navegador::navegador_tuneles
        ])
        .setup(|app| {
            toasts::iniciar();
            if registro::iniciar(app.handle()).is_ok() {
                let modo = if cfg!(debug_assertions) { "debug" } else { "release" };
                registro::anotar(
                    Nivel::Info,
                    Origen::App,
                    &format!("arranque v{} ({modo})", app.package_info().version),
                );
                registro::anotar_arranque();
            }
            let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&config_dir).map_err(|e| e.to_string())?;
            let ruta_config = config_dir.join("config.json");
            // La limpieza del idioma solo reescribe una config que se leyó bien: con el archivo que falta, que no se
            // pudo leer o roto, se arranca con el default sin tocar el disco.
            let cfg = match std::fs::read_to_string(&ruta_config).ok().as_deref().and_then(config_legible) {
                Some(mut c) => {
                    if limpiar_idioma_viejo(&mut c) {
                        if let Err(e) = escribir_config_archivo(&ruta_config, &escribir_config(&c)) {
                            registro::anotar(Nivel::Aviso, Origen::App, &format!("no pude guardar la limpieza del idioma: {e}"));
                        }
                    }
                    c
                }
                None => leer_config_archivo(&ruta_config),
            };
            let origen = cfg.origen.clone();
            fijar_idioma(idioma_inicial(&cfg));

            app.manage(Estado {
                origen: Mutex::new(origen.clone()),
                ruta_config,
                monitor_checks: Mutex::new(Vec::new()),
                atajo_submenu: Mutex::new(None),
                atajos: Mutex::new(atajos::EstadoAtajos::desde(&cfg.atajos)),
                ancla: Mutex::new(cfg.ancla),
                ultima_pos: Mutex::new(None),
                ancla_guardado_gen: Arc::new(AtomicU64::new(0)),
                tuneles: Default::default(),
                apertura_escribir: Mutex::new(AperturaPendiente::default()),
                navegador: Default::default(),
                aviso_atajo: Mutex::new(None),
                se_ve_check: Mutex::new(None),
                toasts_check: Mutex::new(None),
                reunion: Default::default(),
                reunion_bandeja: Mutex::new(None),
                reunion_lugar: Mutex::new(Default::default()),
                reunion_partida: Mutex::new(None),
                reunion_alto_abierto: Mutex::new(None),
                reunion_vuelo_gen: Arc::new(AtomicU64::new(0)),
                notch_pastilla: Mutex::new(None),
                visibilidad: Mutex::new(()),
                bandeja_contador: Mutex::new(0),
            });
            let handle = app.handle().clone();
            app.manage(reunion::arrancar_hilo(handle.clone()));
            app.manage(actualizador::Actualizador::default());
            let para_listo = handle.clone();
            handle.listen(atajos::EVENTO_NOTCH_LISTO, move |_| {
                atajos::notch_listo(&para_listo);
                actualizador::notch_listo(&para_listo);
            });
            let estado = app.state::<Estado>();
            bandeja::inicializar(&handle, &estado)?;

            if origen.is_none() {
                ventanas::crear_origen(&handle)?;
            } else {
                arrancar(&handle, &estado)?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al arrancar")
        .run(|app, evento| {
            if let RunEvent::Exit = evento {
                if let Some(e) = app.try_state::<Estado>() {
                    e.tuneles.cerrar_todos();
                }
                toasts::limpiar();
            }
        });
}
