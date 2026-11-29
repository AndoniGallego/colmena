//! Ventana "Diagnóstico": junta los datos crudos de la app y deja que `colmena_nucleo::diagnostico` los convierta en chequeos.
//! Es una página local (anda sin conexión con la notebook, que es cuando más hace falta).

use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use colmena_nucleo::config::Accion;
use colmena_nucleo::diagnostico::{chequear, lineas_para_registro, texto_para_copiar, Chequeo, Datos, Notebook};
use colmena_nucleo::registro::{Nivel, Origen};
use colmena_nucleo::validar::es_url_local;
use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use url::Url;

use crate::{leer_config_archivo, registro, Estado};

const TIEMPO_NOTEBOOK: Duration = Duration::from_secs(5);

static ULTIMO: Mutex<Vec<Chequeo>> = Mutex::new(Vec::new());

#[derive(Serialize)]
pub struct Resultado {
    texto: String,
    chequeos: Vec<Chequeo>,
}

fn exige_diagnostico(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "diagnostico" {
        return Err("no permitido".into());
    }
    let url = window.url().map_err(|_| "no permitido".to_string())?;
    if !es_url_local(url.as_str()) {
        return Err("no permitido".into());
    }
    Ok(())
}

/// Conecta al puerto de la notebook y mide cuánto tarda (no manda nada).
fn probar_notebook(origen: &str) -> Notebook {
    let Ok(url) = Url::parse(origen) else {
        return Notebook::NoResponde;
    };
    let (Some(host), Some(puerto)) = (url.host_str(), url.port_or_known_default()) else {
        return Notebook::NoResponde;
    };
    let Some(dir) = (host, puerto).to_socket_addrs().ok().and_then(|mut a| a.next()) else {
        return Notebook::NoResponde;
    };
    let t = Instant::now();
    match TcpStream::connect_timeout(&dir, TIEMPO_NOTEBOOK) {
        Ok(_) => Notebook::Responde { ms: t.elapsed().as_millis() as u64 },
        Err(_) => Notebook::NoResponde,
    }
}

fn config_escribible(estado: &Estado) -> bool {
    let Some(dir) = estado.ruta_config.parent() else {
        return false;
    };
    let prueba = dir.join(".diagnostico.tmp");
    let ok = std::fs::write(&prueba, b"ok").is_ok();
    let _ = std::fs::remove_file(prueba);
    ok
}

async fn juntar(app: &AppHandle) -> Datos {
    let estado = app.state::<Estado>();
    let cfg = leer_config_archivo(&estado.ruta_config);
    let origen = estado.origen.lock().unwrap().clone();
    let notebook = match &origen {
        Some(o) => {
            let o = o.clone();
            tauri::async_runtime::spawn_blocking(move || probar_notebook(&o)).await.unwrap_or(Notebook::NoResponde)
        }
        None => Notebook::SinProbar,
    };
    let instalada = app.package_info().version.to_string();
    // `None` de la ficha con respuesta ok significa que no hay nada más nuevo.
    let version_ficha = if notebook == Notebook::NoResponde || origen.is_none() {
        None
    } else {
        match crate::actualizador::chequear(app).await {
            Ok(Some(u)) => Some(u.version),
            Ok(None) => Some(instalada.clone()),
            Err(_) => None,
        }
    };
    let (mut abiertos, mut caidos) = (0u32, 0u32);
    for (_, t) in estado.tuneles.estado() {
        if t.estado == colmena_nucleo::entornos::FaseTunel::Abierto {
            abiertos += 1;
        } else {
            caidos += 1;
        }
    }
    let atajos = {
        let e = estado.atajos.lock().unwrap();
        Accion::TODAS.iter().map(|a| (a.nombre().to_string(), e.registrado[a.indice()])).collect()
    };
    Datos {
        origen,
        notebook,
        version_instalada: instalada,
        version_ficha,
        tuneles_abiertos: abiertos,
        tuneles_caidos: caidos,
        atajos,
        arranque: cfg.arranque,
        webview2: tauri::webview_version().ok(),
        config_escribible: config_escribible(&estado),
        uia: estado.nudo.uia.get().is_some(),
        consumo: crate::consumo::ultima_linea(),
    }
}

#[tauri::command]
pub async fn diagnostico_correr(app: AppHandle, window: WebviewWindow) -> Result<Resultado, String> {
    exige_diagnostico(&window)?;
    let datos = juntar(&app).await;
    let chequeos = chequear(&datos);
    let texto = texto_para_copiar(&app.package_info().version.to_string(), &chequeos);
    *ULTIMO.lock().unwrap() = chequeos.clone();
    Ok(Resultado { texto, chequeos })
}

/// Manda el último diagnóstico al registro (una línea por chequeo, ya redactadas).
#[tauri::command]
pub fn diagnostico_registrar(window: WebviewWindow, _estado: State<'_, Estado>) -> Result<usize, String> {
    exige_diagnostico(&window)?;
    let lineas = lineas_para_registro(&ULTIMO.lock().unwrap());
    for l in &lineas {
        registro::anotar(Nivel::Info, Origen::App, l);
    }
    Ok(lineas.len())
}
