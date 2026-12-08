//! Ítem "Buscar actualización" de la bandeja: chequea la ficha de la notebook, baja, verifica la firma e instala.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use colmena_nucleo::actualizacion::{
    al_tocar, endpoint_actualizacion, es_mas_nueva, item_habilitado, momento_tranquilo, resultado_tras_arranque,
    segundos_hasta_busqueda, texto_actualizada, texto_item, tras_buscar, url_instalador, Decision, EstadoItem, Paso,
    Resultado, Senales,
};
use colmena_nucleo::config::{escribir_config, leer_config};
use colmena_nucleo::registro::{Nivel, Origen};
use tauri::menu::MenuItem;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use url::Url;

use crate::registro;
use crate::Estado;

pub const ID_ITEM: &str = "actualizacion";
const AL_DIA_SEGUNDOS: u64 = 4;
const TIEMPO_PEDIDO: Duration = Duration::from_secs(60);
const TIEMPO_DESCARGA: Duration = Duration::from_secs(600);

#[derive(Default)]
pub struct Actualizador {
    estado: Mutex<Option<EstadoItem>>,
    item: Mutex<Option<MenuItem<Wry>>>,
    pendiente: Mutex<Option<Update>>,
    /// Instalador ya bajado (firma verificada), atado a la versión que se bajó.
    bajada: Mutex<Option<(String, Vec<u8>)>>,
    /// Hay una descarga en curso (evita dos descargas cruzadas).
    bajando: AtomicBool,
    /// Texto de "Se actualizó…" esperando que el notch esté escuchando.
    aviso: Mutex<Option<String>>,
    /// El notch ya avisó que escucha.
    notch_listo: AtomicBool,
    /// Segundos Unix de la última búsqueda.
    ultima_busqueda: Mutex<Option<u64>>,
    /// Sube en cada cambio: el regreso de "Ya está al día" solo aplica si nadie tocó nada en el medio.
    generacion: AtomicU64,
}

impl Actualizador {
    fn actual(&self) -> EstadoItem {
        self.estado.lock().unwrap().clone().unwrap_or(EstadoItem::Inicial)
    }
}

pub fn crear_item(app: &AppHandle) -> tauri::Result<MenuItem<Wry>> {
    let inicial = app.state::<Actualizador>().actual();
    let item = MenuItem::with_id(app, ID_ITEM, texto_item(&inicial), item_habilitado(&inicial), None::<&str>)?;
    *app.state::<Actualizador>().item.lock().unwrap() = Some(item.clone());
    Ok(item)
}

fn poner(app: &AppHandle, nuevo: EstadoItem) -> u64 {
    let act = app.state::<Actualizador>();
    let gen = act.generacion.fetch_add(1, Ordering::SeqCst) + 1;
    if let Some(item) = act.item.lock().unwrap().as_ref() {
        let _ = item.set_text(texto_item(&nuevo));
        let _ = item.set_enabled(item_habilitado(&nuevo));
    }
    *act.estado.lock().unwrap() = Some(nuevo);
    gen
}

/// Pasa a `nuevo` solo si el estado actual es `desde` (evita pisar un chequeo o una instalación en curso).
fn pasar(app: &AppHandle, desde: &[EstadoItem], nuevo: EstadoItem) -> bool {
    let act = app.state::<Actualizador>();
    {
        let mut e = act.estado.lock().unwrap();
        let actual = e.clone().unwrap_or(EstadoItem::Inicial);
        if !desde.iter().any(|d| std::mem::discriminant(d) == std::mem::discriminant(&actual)) {
            return false;
        }
        *e = Some(nuevo.clone());
    }
    poner(app, nuevo);
    true
}

fn causa(e: &Error) -> &'static str {
    match e {
        Error::Reqwest(_) | Error::Network(_) | Error::Http(_) => "sin conexión con la notebook",
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => "la firma no verifica",
        Error::Serialization(_) | Error::Semver(_) | Error::TargetNotFound(_) | Error::TargetsNotFound(_)
        | Error::ReleaseNotFound => "la ficha de la notebook no se entiende",
        Error::Io(_) | Error::Extract(_) | Error::TempDirNotFound | Error::BinaryNotFoundInArchive => {
            "no pude preparar el instalador"
        }
        _ => "error del actualizador",
    }
}

fn origen(app: &AppHandle) -> Option<String> {
    app.state::<Estado>().origen.lock().unwrap().clone()
}

pub(crate) async fn chequear(app: &AppHandle) -> Result<Option<Update>, &'static str> {
    let origen = origen(app).ok_or("todavía no hay dirección de la notebook")?;
    let endpoint = Url::parse(&endpoint_actualizacion(&origen)).map_err(|_| "dirección inválida")?;
    let descarga = Url::parse(&url_instalador(&origen)).map_err(|_| "dirección inválida")?;
    // En Windows el plugin cierra el proceso sin pasar por RunEvent::Exit: los túneles se cierran antes.
    let para_salir = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || para_salir.state::<Estado>().tuneles.cerrar_todos())
        .endpoints(vec![endpoint])
        .and_then(|b| b.timeout(TIEMPO_PEDIDO).build())
        .map_err(|e| causa(&e))?;
    let nueva = updater.check().await.map_err(|e| causa(&e))?;
    // Nunca se baja de versión, diga lo que diga la ficha.
    let nueva = nueva.filter(|u| es_mas_nueva(&app.package_info().version.to_string(), &u.version));
    // El instalador se baja siempre del mismo origen que la ficha, diga lo que diga la ficha.
    Ok(nueva.map(|mut u| {
        u.download_url = descarga;
        u.timeout = Some(TIEMPO_DESCARGA);
        u
    }))
}

/// Chequea si hay una versión nueva. `silencioso`: el del arranque, que no muestra "Buscando…" ni "Ya está al día".
pub fn buscar(app: &AppHandle, silencioso: bool) {
    let libres = [EstadoItem::Inicial, EstadoItem::AlDia, EstadoItem::Hay(String::new())];
    if !pasar(app, &libres, EstadoItem::Buscando) {
        return;
    }
    if silencioso {
        // El texto no cambia en el chequeo del arranque, pero el ítem queda ocupado igual.
        if let Some(item) = app.state::<Actualizador>().item.lock().unwrap().as_ref() {
            let _ = item.set_text(texto_item(&EstadoItem::Inicial));
        }
    }
    *app.state::<Actualizador>().ultima_busqueda.lock().unwrap() = Some(ahora_s());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match chequear(&app).await {
            Ok(nueva) => {
                let version = nueva.as_ref().map(|u| u.version.clone());
                *app.state::<Actualizador>().pendiente.lock().unwrap() = nueva;
                if let Some(v) = &version {
                    registro::anotar(Nivel::Info, Origen::App, &format!("hay una versión nueva: {v}"));
                }
                let estado = tras_buscar(version.clone(), silencioso);
                let al_dia = estado == EstadoItem::AlDia;
                let gen = poner(&app, estado);
                if al_dia {
                    volver_de_al_dia(&app, gen);
                }
                if version.is_some() && automatica(&app) {
                    bajar(&app);
                }
            }
            Err(motivo) => {
                registro::anotar(Nivel::Aviso, Origen::App, &format!("no pude buscar la actualización: {motivo}"));
                poner(&app, EstadoItem::Inicial);
            }
        }
    });
}

fn ahora_s() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn leer_cfg(app: &AppHandle) -> colmena_nucleo::config::Config {
    std::fs::read_to_string(&app.state::<Estado>().ruta_config)
        .map(|t| leer_config(&t))
        .unwrap_or_default()
}

fn automatica(app: &AppHandle) -> bool {
    leer_cfg(app).actualizacion.automatica
}

fn guardar_instalando(app: &AppHandle, version: Option<String>) {
    let estado = app.state::<Estado>();
    let mut cfg = leer_cfg(app);
    cfg.actualizacion.instalando = version;
    let _ = crate::escribir_config_archivo(&estado.ruta_config, &escribir_config(&cfg));
}

/// Baja el instalador en segundo plano (la firma se verifica al bajar) y deja el ítem en "Lista".
fn bajar(app: &AppHandle) {
    let Some(update) = app.state::<Actualizador>().pendiente.lock().unwrap().clone() else {
        return;
    };
    {
        let act = app.state::<Actualizador>();
        if matches!(&*act.bajada.lock().unwrap(), Some((v, _)) if *v == update.version) {
            return;
        }
        if act.bajando.swap(true, Ordering::SeqCst) {
            return;
        }
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let resultado = update.download(|_, _| {}, || {}).await;
        let act = app.state::<Actualizador>();
        act.bajando.store(false, Ordering::SeqCst);
        match resultado {
            Ok(bytes) => {
                registro::anotar(Nivel::Info, Origen::App, &format!("bajé la versión {} (firma verificada)", update.version));
                // Si mientras bajaba cambió la ficha o se apagó "Actualizar sola", lo bajado ya no vale.
                let vigente = matches!(&*act.pendiente.lock().unwrap(), Some(p) if p.version == update.version);
                if !vigente || !automatica(&app) {
                    return;
                }
                *act.bajada.lock().unwrap() = Some((update.version.clone(), bytes));
                pasar(&app, &[EstadoItem::Hay(String::new())], EstadoItem::Lista(update.version.clone()));
            }
            Err(e) => registro::anotar(
                Nivel::Aviso,
                Origen::App,
                &format!("no pude bajar la actualización: {}", causa(&e)),
            ),
        }
    });
}

#[cfg(windows)]
fn senales(app: &AppHandle) -> Senales {
    use colmena_nucleo::actualizacion::pantalla_ocupada;
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows::Win32::UI::Shell::SHQueryUserNotificationState;
    let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    let quieto_s = unsafe {
        if GetLastInputInfo(&mut li).as_bool() {
            u64::from(GetTickCount().wrapping_sub(li.dwTime)) / 1000
        } else {
            0
        }
    };
    let ocupada = unsafe { SHQueryUserNotificationState() }
        .map(|e| pantalla_ocupada(e.0))
        .unwrap_or(false);
    Senales {
        quieto_s,
        reunion: crate::reunion::escuchando(app) || app.get_webview_window("reunion").is_some(),
        pantalla_ocupada: ocupada,
        nudo_activo: crate::nudo::dibujando(app),
    }
}

#[cfg(not(windows))]
fn senales(_app: &AppHandle) -> Senales {
    Senales::default()
}

/// Un latido por minuto: busca cada 6 h y, con una versión lista, instala en cuanto hay un momento tranquilo.
pub fn arrancar_temporizador(app: &AppHandle) {
    let app = app.clone();
    let _ = std::thread::Builder::new().name("actualizador".into()).spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60));
        if !automatica(&app) {
            continue;
        }
        let ultima = *app.state::<Actualizador>().ultima_busqueda.lock().unwrap();
        if segundos_hasta_busqueda(ultima, ahora_s()) == 0 {
            buscar(&app, true);
        }
        if matches!(app.state::<Actualizador>().actual(), EstadoItem::Lista(_))
            && momento_tranquilo(&senales(&app)) == Decision::Ahora
        {
            instalar_lista(&app, false);
        }
    });
}

/// Tras arrancar: anota si la actualización pendiente se aplicó y avisa en el notch.
pub fn resultado_del_arranque(app: &AppHandle) {
    let cfg = leer_cfg(app);
    let Some(r) = resultado_tras_arranque(cfg.actualizacion.instalando.as_deref(), &app.package_info().version.to_string()) else {
        return;
    };
    guardar_instalando(app, None);
    match r {
        Resultado::Aplicada(v) => {
            registro::anotar(Nivel::Info, Origen::App, &format!("actualizada a la versión {v}"));
            let act = app.state::<Actualizador>();
            *act.aviso.lock().unwrap() = Some(texto_actualizada(&v));
            // Si el notch ya estaba escuchando se avisa ya; si no, sale cuando mande `notch-listo`.
            if act.notch_listo.load(Ordering::SeqCst) {
                entregar_aviso(app);
            }
        }
        Resultado::NoAplicada(v) => {
            registro::anotar(Nivel::Aviso, Origen::App, &format!("la actualización a {v} no se aplicó"));
        }
    }
}

/// El notch avisó que escucha: si hay un "Se actualizó…" guardado, se lo manda.
pub fn notch_listo(app: &AppHandle) {
    app.state::<Actualizador>().notch_listo.store(true, Ordering::SeqCst);
    entregar_aviso(app);
}

fn entregar_aviso(app: &AppHandle) {
    let texto = app.state::<Actualizador>().aviso.lock().unwrap().take();
    if let Some(texto) = texto {
        let _ = app.emit_to("notch", "app-actualizada", texto);
    }
}

/// Instala la versión ya bajada, revalidando antes (salvo al salir) que la ficha siga diciendo lo mismo.
/// Devuelve si arrancó la instalación. Con `al_salir`, si algo falla la app se cierra igual, sin instalar.
fn instalar_lista(app: &AppHandle, al_salir: bool) -> bool {
    let (update, bajada) = {
        let act = app.state::<Actualizador>();
        let u = act.pendiente.lock().unwrap().clone();
        let b = act.bajada.lock().unwrap().clone();
        (u, b)
    };
    // Los bytes solo valen para la versión con la que se bajaron.
    let (Some(update), Some((version, bytes))) = (update, bajada) else {
        return false;
    };
    if version != update.version {
        return false;
    }
    if !pasar(app, &[EstadoItem::Lista(String::new())], EstadoItem::Instalando) {
        return false;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // Al salir no se espera a la red: lo bajado ya tiene la firma verificada y es más nuevo que lo instalado.
        if !al_salir {
            let sigue = matches!(chequear(&app).await, Ok(Some(u)) if u.version == update.version);
            if !sigue {
                registro::anotar(Nivel::Aviso, Origen::App, "la ficha cambió: descarto lo bajado");
                descartar(&app);
                return;
            }
        }
        registro::anotar(Nivel::Info, Origen::App, &format!("instalando la versión {}", update.version));
        guardar_instalando(&app, Some(update.version.clone()));
        match update.install(bytes) {
            Ok(()) => app.restart(),
            Err(e) => {
                guardar_instalando(&app, None);
                registro::anotar(
                    Nivel::Aviso,
                    Origen::App,
                    &format!("no pude instalar la actualización: {}", causa(&e)),
                );
                descartar(&app);
                if al_salir {
                    registro::anotar(Nivel::Aviso, Origen::App, "salgo sin instalar la actualización");
                    app.exit(0);
                }
            }
        }
    });
    true
}

fn descartar(app: &AppHandle) {
    let act = app.state::<Actualizador>();
    *act.pendiente.lock().unwrap() = None;
    *act.bajada.lock().unwrap() = None;
    poner(app, EstadoItem::Inicial);
}

/// Al tocar Salir: si hay una versión lista y la opción está prendida, se instala en vez de salir.
pub fn instalar_al_salir(app: &AppHandle) -> bool {
    if !automatica(app) || !matches!(app.state::<Actualizador>().actual(), EstadoItem::Lista(_)) {
        return false;
    }
    // Si no pudo arrancar la instalación, la bandeja cierra la app igual.
    instalar_lista(app, true)
}

/// El check "Actualizar sola" de la bandeja.
pub fn cambiar_automatica(app: &AppHandle, prendida: bool) {
    let estado = app.state::<Estado>();
    let mut cfg = leer_cfg(app);
    cfg.actualizacion.automatica = prendida;
    let _ = crate::escribir_config_archivo(&estado.ruta_config, &escribir_config(&cfg));
    registro::anotar(
        Nivel::Info,
        Origen::App,
        if prendida { "actualizar sola: prendido" } else { "actualizar sola: apagado" },
    );
    if prendida {
        buscar(app, true);
    } else {
        // Apagada solo avisa en el ítem: lo bajado se descarta y queda "Actualizar a la versión…".
        let act = app.state::<Actualizador>();
        *act.bajada.lock().unwrap() = None;
        // Una descarga en curso se descarta sola al terminar (mira `automatica`).
        if let EstadoItem::Lista(v) = act.actual() {
            poner(app, EstadoItem::Hay(v));
        }
    }
}

fn volver_de_al_dia(app: &AppHandle, gen: u64) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(AL_DIA_SEGUNDOS));
        let act = app.state::<Actualizador>();
        if act.generacion.load(Ordering::SeqCst) == gen && act.actual() == EstadoItem::AlDia {
            poner(&app, EstadoItem::Inicial);
        }
    });
}

fn instalar(app: &AppHandle) {
    if matches!(app.state::<Actualizador>().actual(), EstadoItem::Lista(_)) {
        instalar_lista(app, false);
        return;
    }
    let Some(update) = app.state::<Actualizador>().pendiente.lock().unwrap().clone() else {
        poner(app, EstadoItem::Inicial);
        buscar(app, false);
        return;
    };
    if !pasar(app, &[EstadoItem::Hay(String::new())], EstadoItem::Instalando) {
        return;
    }
    registro::anotar(Nivel::Info, Origen::App, &format!("instalando la versión {}", update.version));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // En Windows, si sale bien, el plugin lanza el instalador y cierra la app; el instalador la vuelve a abrir.
        match update.download_and_install(|_, _| {}, || {}).await {
            Ok(()) => app.restart(),
            Err(e) => {
                registro::anotar(
                    Nivel::Aviso,
                    Origen::App,
                    &format!("no pude instalar la actualización: {}", causa(&e)),
                );
                *app.state::<Actualizador>().pendiente.lock().unwrap() = None;
                poner(&app, EstadoItem::Inicial);
            }
        }
    });
}

pub fn tocar(app: &AppHandle) {
    let estado = app.state::<Actualizador>().actual();
    match al_tocar(&estado) {
        Paso::Buscar => buscar(app, false),
        Paso::Instalar => instalar(app),
        Paso::Nada => {}
    }
}
