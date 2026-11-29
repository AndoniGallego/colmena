//! Avisos nativos de Windows (toasts). Rust los muestra, los quita y le pasa cada clic al notch:
//! nunca aprueba ni responde nada. "Ver" (y el clic en el cuerpo) abre Colmena en la sesión directo.
//!
//! Sin activador COM, el clic llega solo con la app corriendo: por eso se limpia el historial al
//! arrancar y al salir (un toast viejo no lleva a nada).

use colmena_nucleo::registro::{Nivel, Origen};
use colmena_nucleo::toast::{parsear_args, AccionToast, Acuses, ESPERA_ACUSE_MS};
use tauri::{AppHandle, Emitter, Manager};

use crate::{registro, ventanas, Estado};

pub const EVENTO_ACCION: &str = "toast-accion";

/// El notch acusa cada clic que recibe; si no acusa a tiempo (recargando, colgado), se abre la sesión.
static ACUSES: Acuses = Acuses::new();

pub fn acusar() {
    ACUSES.acusar();
}

/// Abre Colmena en la sesión, en un hilo aparte (crear ventanas desde el hilo del toast no conviene).
fn abrir_sesion(app: &AppHandle, sid: Option<String>) {
    let origen = app.state::<Estado>().origen.lock().unwrap().clone();
    let Some(origen) = origen else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = ventanas::abrir_colmena_ventana(&app, &origen, sid);
    });
}

/// Un toast (o uno de sus botones) se tocó. Lo que no valida se descarta.
pub(crate) fn al_activar(app: &AppHandle, args: &str, texto: Option<&str>) {
    let Some(acc) = parsear_args(args, texto) else {
        registro::anotar(Nivel::Aviso, Origen::App, "toast: clic con argumentos inválidos");
        return;
    };
    pasar_al_notch(app, acc);
}

fn pasar_al_notch(app: &AppHandle, acc: AccionToast) {
    if acc.accion == "abrir" {
        abrir_sesion(app, acc.sid);
        return;
    }
    // Sin notch no hay quien valide la acción: se abre la sesión para resolverla a mano.
    let marca = ACUSES.marca();
    if app.get_webview_window("notch").is_none() || app.emit_to("notch", EVENTO_ACCION, &acc).is_err() {
        abrir_sesion(app, acc.sid);
        return;
    }
    // Si el evento se perdió (el notch recargando o colgado), a los 3 s se abre la sesión igual.
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(ESPERA_ACUSE_MS));
        if !ACUSES.acusado_desde(marca) {
            registro::anotar(Nivel::Aviso, Origen::App, "toast: el notch no acusó el clic, se abre la sesión");
            abrir_sesion(&app, acc.sid);
        }
    });
}

#[cfg(windows)]
mod win {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use colmena_nucleo::toast::{AUMID, GRUPO};
    use tauri::AppHandle;
    use windows::core::{IInspectable, Interface, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::{IPropertyValue, TypedEventHandler};
    use windows::UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager};
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;

    /// Los toasts mostrados quedan vivos acá: sin una referencia, Windows no avisa el clic.
    static VIVOS: Mutex<Option<HashMap<String, ToastNotification>>> = Mutex::new(None);

    pub fn fijar_identidad() {
        // SAFETY: llamada Win32 sin punteros propios; el HSTRING vive durante la llamada.
        unsafe {
            let _ = SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(AUMID));
        }
    }

    fn texto_de(args: &ToastActivatedEventArgs) -> Option<String> {
        let valor = args.UserInput().ok()?.Lookup(&HSTRING::from("texto")).ok()?;
        Some(valor.cast::<IPropertyValue>().ok()?.GetString().ok()?.to_string())
    }

    pub fn mostrar(app: &AppHandle, xml: &str, tag: &str) -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        if let Err(e) = doc.LoadXml(&HSTRING::from(xml)) {
            crate::registro::anotar(
                colmena_nucleo::registro::Nivel::Aviso,
                colmena_nucleo::registro::Origen::App,
                &format!("toast: Windows rechazó el XML ({})", e.message()),
            );
            return Err(e);
        }
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        toast.SetTag(&HSTRING::from(tag))?;
        toast.SetGroup(&HSTRING::from(GRUPO))?;
        let app = app.clone();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, args| {
            let Ok(args) = args.ok() else { return Ok(()) };
            let Ok(args) = args.cast::<ToastActivatedEventArgs>() else { return Ok(()) };
            let argumentos = args.Arguments().map(|a| a.to_string()).unwrap_or_default();
            let texto = texto_de(&args);
            super::al_activar(&app, &argumentos, texto.as_deref());
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(AUMID))?.Show(&toast)?;
        VIVOS.lock().unwrap().get_or_insert_with(HashMap::new).insert(tag.to_string(), toast);
        Ok(())
    }

    pub fn quitar(tag: &str) {
        if let Some(vivos) = VIVOS.lock().unwrap().as_mut() {
            vivos.remove(tag);
        }
        if let Ok(h) = ToastNotificationManager::History() {
            let _ = h.RemoveGroupedTagWithId(&HSTRING::from(tag), &HSTRING::from(GRUPO), &HSTRING::from(AUMID));
        }
    }

    pub fn limpiar() {
        *VIVOS.lock().unwrap() = None;
        if let Ok(h) = ToastNotificationManager::History() {
            let _ = h.ClearWithId(&HSTRING::from(AUMID));
        }
    }
}

/// Fija el AppUserModelID (los toasts salen con el nombre y el ícono de Colmena). Va antes de crear
/// cualquier ventana: Windows toma la identidad del proceso en ese momento.
pub fn fijar_identidad() {
    #[cfg(windows)]
    win::fijar_identidad();
}

/// Borra los toasts viejos al arrancar: sin activador COM, un clic en uno de antes no lleva a nada.
pub fn iniciar() {
    limpiar();
}

pub fn mostrar(app: &AppHandle, xml: &str, tag: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        win::mostrar(app, xml, tag).map_err(|e| e.message().to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, xml, tag);
        Ok(())
    }
}

pub fn quitar(tag: &str) {
    #[cfg(windows)]
    win::quitar(tag);
    #[cfg(not(windows))]
    let _ = tag;
}

pub fn limpiar() {
    #[cfg(windows)]
    win::limpiar();
}
