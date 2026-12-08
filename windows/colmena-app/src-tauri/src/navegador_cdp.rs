//! Único camino a CDP de la ventana Navegador: `CallDevToolsProtocolMethod` de WebView2, sin puerto de depuración.
//! Solo llama a métodos de `cdp::METODOS_PERMITIDOS` (los constructores del núcleo ya los arman así).

use colmena_nucleo::navegador::cdp::{Llamada, METODOS_PERMITIDOS};
use colmena_nucleo::navegador::{ERR_FALLO_PC, ERR_SIN_VENTANA};
use serde_json::Value;
use tauri::AppHandle;

pub const VENTANA: &str = "navegador";
const TOPE: std::time::Duration = std::time::Duration::from_secs(10);

#[cfg(windows)]
pub async fn llamar(app: &AppHandle, ll: &Llamada) -> Result<Value, String> {
    use tauri::Manager;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::{HSTRING, PCWSTR};

    if !METODOS_PERMITIDOS.contains(&ll.metodo) {
        return Err(ERR_FALLO_PC.into());
    }
    let ventana = app.get_webview_window(VENTANA).ok_or_else(|| ERR_SIN_VENTANA.to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let metodo = HSTRING::from(ll.metodo);
    let params = HSTRING::from(ll.params.to_string());
    ventana
        .with_webview(move |w| {
            let tx = std::sync::Mutex::new(Some(tx));
            let enviar = move |r: Result<String, String>| {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send(r);
                }
            };
            let enviar = std::sync::Arc::new(enviar);
            let al_terminar = std::sync::Arc::clone(&enviar);
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |hr, json| {
                al_terminar(hr.map(|_| json).map_err(|_| ERR_FALLO_PC.to_string()));
                Ok(())
            }));
            // SAFETY: llamadas COM sobre el webview, en el hilo de la ventana (with_webview corre ahí).
            let r = unsafe {
                w.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(PCWSTR(metodo.as_ptr()), PCWSTR(params.as_ptr()), &handler)
                })
            };
            if r.is_err() {
                enviar(Err(ERR_FALLO_PC.into()));
            }
        })
        .map_err(|_| ERR_SIN_VENTANA.to_string())?;
    let json = tokio::time::timeout(TOPE, rx)
        .await
        .map_err(|_| ERR_FALLO_PC.to_string())?
        .map_err(|_| ERR_FALLO_PC.to_string())??;
    serde_json::from_str(&json).map_err(|_| ERR_FALLO_PC.to_string())
}

#[cfg(not(windows))]
pub async fn llamar(_app: &AppHandle, ll: &Llamada) -> Result<Value, String> {
    let _ = (METODOS_PERMITIDOS, ll, TOPE);
    Err(ERR_SIN_VENTANA.into())
}

/// Al crear la ventana: prende `Runtime` y junta `consoleAPICalled` y `exceptionThrown` en la consola del estado.
#[cfg(windows)]
pub fn escuchar_consola(app: &AppHandle) {
    use tauri::Manager;
    use webview2_com::DevToolsProtocolEventReceivedEventHandler;
    use webview2_com::take_pwstr;
    use windows::core::PWSTR;
    use windows::core::{HSTRING, PCWSTR};

    let Some(ventana) = app.get_webview_window(VENTANA) else { return };
    let app_cl = app.clone();
    let _ = ventana.with_webview(move |w| {
        // SAFETY: llamadas COM sobre el webview, en el hilo de la ventana.
        let Ok(core) = (unsafe { w.controller().CoreWebView2() }) else { return };
        for evento in ["Runtime.consoleAPICalled", "Runtime.exceptionThrown"] {
            let nombre = HSTRING::from(evento);
            let Ok(receptor) = (unsafe { core.GetDevToolsProtocolEventReceiver(PCWSTR(nombre.as_ptr())) }) else {
                continue;
            };
            let app_ev = app_cl.clone();
            let handler = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    let mut p = PWSTR::null();
                    // SAFETY: take_pwstr copia el texto y libera el puntero (CoTaskMemFree).
                    if unsafe { args.ParameterObjectAsJson(&mut p) }.is_ok() {
                        if let Ok(params) = serde_json::from_str::<Value>(&take_pwstr(p)) {
                            crate::navegador::anotar_consola(&app_ev, evento, &params);
                        }
                    }
                }
                Ok(())
            }));
            let mut token = 0i64;
            // SAFETY: el handler queda registrado mientras viva el webview.
            let _ = unsafe { receptor.add_DevToolsProtocolEventReceived(&handler, &mut token) };
        }
    });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = llamar(&app, &colmena_nucleo::navegador::cdp::consola_on()).await;
    });
}

#[cfg(not(windows))]
pub fn escuchar_consola(_app: &AppHandle) {}
