//! Ventana Navegador de la PC: la página (perfil propio, sin IPC) y su barra local pegada arriba.
//! Claude la maneja con `navegador_op` (desde el notch); Ando, con la barra. Frenar vale para todas
//! las sesiones y solo corta lo que cambia la página.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use colmena_nucleo::entornos::TunelAbierto;
use colmena_nucleo::navegador::captura::{a_css, dimensiones, dpr_efectivo, escala, factor, reescala};
use colmena_nucleo::navegador::cdp::{self, Llamada};
use colmena_nucleo::navegador::lectura::{admite_texto, armar_lectura, centro, es_password, foco};
use colmena_nucleo::navegador::manejo::{Consola, EstadoManejo};
use colmena_nucleo::navegador::orden::{Objetivo, OrdenNavegador};
use colmena_nucleo::navegador::url::{
    completar_url, es_local, mismo_documento, puede_atras, puede_ir_desde, puede_manejar, validar_url,
};
use colmena_nucleo::navegador::{
    ERR_FALLO_PC, ERR_FRENADO, ERR_INVALIDO, ERR_LECTURA_VIEJA, ERR_NO_LOCAL, ERR_PASSWORD, ERR_SIN_ELEMENTO, ERR_SIN_FOCO,
    ERR_SIN_VENTANA,
};
use colmena_nucleo::registro::{Nivel, Origen};
use colmena_nucleo::textos::t;
use colmena_nucleo::validar::es_url_local;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::navegador_cdp::{self, VENTANA};
use crate::{exige_ventana, registro, ventanas, Estado};

const CODIGOS: [&str; 9] = [
    ERR_SIN_VENTANA, ERR_FRENADO, ERR_NO_LOCAL, ERR_PASSWORD, ERR_LECTURA_VIEJA, ERR_SIN_FOCO, ERR_SIN_ELEMENTO,
    ERR_INVALIDO, ERR_FALLO_PC,
];

fn codigo_de_error(e: &str) -> String {
    CODIGOS.iter().find(|c| **c == e).unwrap_or(&ERR_FALLO_PC).to_string()
}

/// Solo la ventana local de la barra puede llamar a estos comandos (nunca una página remota).
pub(crate) fn exige_local(window: &WebviewWindow, etiquetas: &[&str]) -> Result<(), String> {
    if !etiquetas.contains(&window.label()) {
        return Err("no permitido".into());
    }
    let url = window.url().map_err(|_| "no permitido".to_string())?;
    if !es_url_local(url.as_str()) {
        return Err("no permitido".into());
    }
    Ok(())
}

/// Anota solo el código del error (nunca su texto) y devuelve el resultado sin tocarlo.
pub(crate) fn anotado<T>(comando: &str, origen: &str, r: Result<T, String>) -> Result<T, String> {
    if let Err(e) = &r {
        let codigo = codigo_de_error(e);
        registro::anotar(Nivel::Aviso, Origen::App, &format!("{comando}: {codigo}"));
        registro::anotar_evento(origen, "error", false, Some(&codigo), None);
    }
    r
}

pub const BARRA: &str = "navegador-barra";
const ALTO_BARRA: f64 = 48.0;
/// Hasta cuánto espera un `ir`/`atras` el fin de carga; después devuelve donde esté. Tiene que quedar
/// por debajo de `VENCE["ir"]` y `VENCE["atras"]` del backend (25 s).
const TOPE_CARGA: Duration = Duration::from_secs(15);
const CAPTURA_MAX: usize = 5 * 1024 * 1024;

type Espera = tokio::sync::oneshot::Sender<Result<(), &'static str>>;

#[derive(Default)]
pub struct EstadoNavegador {
    manejo: Mutex<EstadoManejo>,
    consola: Mutex<Consola>,
    /// Lectura vigente: su id y los `backendNodeId` de sus elementos. Se borra en cada carga.
    lectura: Mutex<Option<(String, Vec<i64>)>>,
    /// Quien espera el fin de carga de un `ir`/`atras`.
    carga: Mutex<Option<Espera>>,
    /// Última página conocida (para la barra).
    pagina: Mutex<(String, String)>,
    /// Píxeles de la última captura por píxel CSS: `clic X Y` llega en píxeles de la captura.
    factor_captura: Mutex<Option<f64>>,
    lecturas: AtomicU64,
}

#[derive(Debug, Clone, Serialize)]
pub struct EstadoBarra {
    url: String,
    titulo: String,
    manejando: Option<String>,
    frenado: bool,
}

fn nav(app: &AppHandle) -> &EstadoNavegador {
    &app.state::<Estado>().inner().navegador
}

fn estado_barra(app: &AppHandle) -> EstadoBarra {
    let n = nav(app);
    let (url, titulo) = n.pagina.lock().unwrap().clone();
    let m = n.manejo.lock().unwrap();
    EstadoBarra { url, titulo, manejando: m.aviso(Instant::now()), frenado: m.frenado() }
}

fn avisar_barra(app: &AppHandle) {
    let _ = app.emit_to(BARRA, "navegador-estado", estado_barra(app));
}

pub fn anotar_consola(app: &AppHandle, evento: &str, params: &Value) {
    nav(app).consola.lock().unwrap().agregar(evento, params);
}

// ---------- Ventanas ----------

/// Bandeja o ventana Colmena: abre el Navegador (o lo trae al frente) y, si viene, va a `url`.
pub fn abrir(app: &AppHandle, url: Option<String>) -> Result<(), String> {
    let url = url.map(|u| validar_url(&u).map_err(String::from)).transpose()?;
    if let Some(w) = app.get_webview_window(VENTANA) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(u) = url {
            w.navigate(u.parse().map_err(|_| ERR_FALLO_PC.to_string())?).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    crear(app, url)
}

fn crear(app: &AppHandle, url: Option<String>) -> Result<(), String> {
    let inicio: tauri::Url = url.as_deref().unwrap_or("about:blank").parse().map_err(|_| ERR_FALLO_PC.to_string())?;
    let perfil = app.path().app_data_dir().map_err(|e| e.to_string())?.join("navegador-perfil");
    let app_nueva = app.clone();
    let app_carga = app.clone();
    let pagina = WebviewWindowBuilder::new(app, VENTANA, WebviewUrl::External(inicio))
        .title(t("nv.titulo"))
        .inner_size(1200.0, 800.0)
        .data_directory(perfil)
        .additional_browser_args(ventanas::ARGS)
        .on_navigation(|u| matches!(u.scheme(), "http" | "https") || u.as_str() == "about:blank")
        .on_new_window(move |u, _| {
            // target=_blank y window.open: en la misma ventana, si es una dirección válida.
            if let Ok(destino) = validar_url(u.as_str()) {
                let app = app_nueva.clone();
                tauri::async_runtime::spawn(async move {
                    if let (Some(w), Ok(u)) = (app.get_webview_window(VENTANA), destino.parse()) {
                        let _ = w.navigate(u);
                    }
                });
            }
            NewWindowResponse::Deny
        })
        .on_page_load(move |_, p| {
            if p.event() == PageLoadEvent::Finished {
                al_cargar(&app_carga);
            }
        })
        .build()
        .map_err(|e| e.to_string())?;
    let barra = WebviewWindowBuilder::new(app, BARRA, WebviewUrl::App("navegador-barra.html".into()))
        .title(t("nv.titulo"))
        .additional_browser_args(ventanas::ARGS)
        .decorations(false)
        .skip_taskbar(true)
        .resizable(false)
        .inner_size(1200.0, ALTO_BARRA)
        .parent(&pagina)
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    pegar(&pagina, &barra);
    let p = pagina.clone();
    pagina.on_window_event(move |e| match e {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::Focused(true) => pegar(&p, &barra),
        WindowEvent::Destroyed => {
            let _ = barra.close();
        }
        _ => {}
    });
    navegador_cdp::escuchar_consola(app);
    Ok(())
}

fn pegar(pagina: &WebviewWindow, barra: &WebviewWindow) {
    let (Ok(pos), Ok(tam), Ok(f)) = (pagina.outer_position(), pagina.outer_size(), pagina.scale_factor()) else {
        return;
    };
    let alto = (ALTO_BARRA * f).round() as u32;
    let _ = barra.set_size(PhysicalSize::new(tam.width, alto));
    let _ = barra.set_position(PhysicalPosition::new(pos.x, pos.y - alto as i32));
}

/// Fin de carga: la lectura queda vieja, despierta al `ir` que espera y actualiza la barra.
fn al_cargar(app: &AppHandle) {
    let n = nav(app);
    *n.lectura.lock().unwrap() = None;
    if let Some(tx) = n.carga.lock().unwrap().take() {
        let _ = tx.send(Ok(()));
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Ok((url, titulo, _, _)) = historial(&app).await {
            *nav(&app).pagina.lock().unwrap() = (url, titulo);
        }
        avisar_barra(&app);
    });
}

// ---------- CDP ----------

async fn llamar(app: &AppHandle, ll: Llamada) -> Result<Value, String> {
    navegador_cdp::llamar(app, &ll).await
}

/// URL y título de la entrada actual, más las entradas y el índice (para atrás/adelante).
async fn historial(app: &AppHandle) -> Result<(String, String, Vec<Value>, usize), String> {
    let h = llamar(app, cdp::historial()).await?;
    let entradas = h.get("entries").and_then(Value::as_array).cloned().unwrap_or_default();
    let i = h.get("currentIndex").and_then(Value::as_u64).unwrap_or(0) as usize;
    let e = entradas.get(i);
    let s = |k| e.and_then(|e| e.get(k)).and_then(Value::as_str).unwrap_or("").to_string();
    Ok((s("url"), s("title"), entradas, i))
}

/// Arranca un `ir`/`atras` y espera el fin de carga (o Frenar). Si solo cambia el fragmento, no espera:
/// WebView2 no avisa fin de carga en ese caso.
async fn navegar_y_esperar(app: &AppHandle, ll: Llamada, esperar: bool) -> Result<(), String> {
    if !esperar {
        return llamar(app, ll).await.map(|_| ());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    *nav(app).carga.lock().unwrap() = Some(tx);
    let r = llamar(app, ll).await?;
    if r.get("errorText").and_then(Value::as_str).is_some_and(|e| !e.is_empty()) {
        nav(app).carga.lock().unwrap().take();
        return Ok(());
    }
    match tokio::time::timeout(TOPE_CARGA, rx).await {
        Ok(Ok(Err(e))) => Err(e.to_string()),
        _ => Ok(()),
    }
}

fn id_lectura(n: &EstadoNavegador) -> String {
    let ns = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0) as u64;
    format!("l{:x}-{:x}", ns, n.lecturas.fetch_add(1, Ordering::Relaxed))
}

// ---------- Órdenes de Claude ----------

/// Error que viaja con la página donde quedó.
fn con_pagina(error: &str, url: &str, titulo: &str) -> Value {
    json!({ "error": error, "url": url, "titulo": titulo })
}

async fn ejecutar(app: &AppHandle, orden: OrdenNavegador, sesion: &str) -> Result<Value, String> {
    if orden == OrdenNavegador::Estado {
        if app.get_webview_window(VENTANA).is_none() {
            return Ok(json!({ "abierta": false, "url": "", "titulo": "" }));
        }
        let (url, titulo, _, _) = historial(app).await?;
        return Ok(json!({ "abierta": true, "url": url, "titulo": titulo }));
    }
    if app.get_webview_window(VENTANA).is_none() {
        return Err(ERR_SIN_VENTANA.into());
    }
    let (url, titulo, entradas, i) = historial(app).await?;
    let manejo = orden.es_manejo();
    if let Err(e) = nav(app).manejo.lock().unwrap().puede(manejo) {
        return Ok(con_pagina(e, &url, &titulo));
    }
    if manejo {
        let permitido = match &orden {
            OrdenNavegador::Ir { url: destino } => puede_ir_desde(&url) && es_local(destino),
            OrdenNavegador::Atras => {
                let anterior = i.checked_sub(1).and_then(|j| entradas.get(j));
                puede_atras(&url, anterior.map(|e| e.get("url").and_then(Value::as_str).unwrap_or("")))
            }
            _ => puede_manejar(&url),
        };
        if !permitido {
            return Ok(con_pagina(ERR_NO_LOCAL, &url, &titulo));
        }
        nav(app).manejo.lock().unwrap().al_manejar(sesion, Instant::now());
        avisar_barra(app);
    }
    let r = match orden {
        OrdenNavegador::Estado => unreachable!(),
        OrdenNavegador::Ir { url: destino } => ir(app, &url, &destino).await,
        OrdenNavegador::Atras => match i.checked_sub(1).and_then(|j| entradas.get(j)) {
            Some(e) => match e.get("id").and_then(Value::as_i64) {
                Some(id) => {
                    let destino = e.get("url").and_then(Value::as_str).unwrap_or("");
                    navegar_y_esperar(app, cdp::ir_a_entrada(id), !mismo_documento(&url, destino)).await.map(|_| json!({}))
                }
                None => Ok(json!({})),
            },
            None => Ok(json!({})),
        },
        OrdenNavegador::Leer => leer(app).await,
        OrdenNavegador::Captura => captura(app).await,
        OrdenNavegador::Clic(obj) => clic(app, obj).await,
        OrdenNavegador::Escribir { texto } => escribir(app, &texto).await,
        OrdenNavegador::Tecla { nombre } => tecla(app, &nombre).await,
        OrdenNavegador::Consola => Ok(json!({ "mensajes": nav(app).consola.lock().unwrap().ultimos() })),
    };
    let (url, titulo, _, _) = historial(app).await.unwrap_or((url, titulo, Vec::new(), 0));
    match r {
        Ok(mut v) => {
            if let Some(o) = v.as_object_mut() {
                o.insert("url".into(), json!(url));
                o.insert("titulo".into(), json!(titulo));
            }
            Ok(v)
        }
        Err(e) if e == ERR_FALLO_PC || e == ERR_SIN_VENTANA => Err(e),
        Err(e) => Ok(con_pagina(&e, &url, &titulo)),
    }
}

async fn ir(app: &AppHandle, actual: &str, destino: &str) -> Result<Value, String> {
    navegar_y_esperar(app, cdp::navegar(destino)?, !mismo_documento(actual, destino)).await?;
    let (final_, _, _, _) = historial(app).await?;
    // Una redirección que termina afuera: no_local con la URL externa (la pone `ejecutar`).
    if !puede_ir_desde(&final_) {
        return Err(ERR_NO_LOCAL.into());
    }
    Ok(json!({}))
}

async fn leer(app: &AppHandle) -> Result<Value, String> {
    let ax = llamar(app, cdp::arbol_ax()).await?;
    let doc = llamar(app, cdp::documento()).await?;
    let l = armar_lectura(&ax, &doc);
    let n = nav(app);
    let id = id_lectura(n);
    *n.lectura.lock().unwrap() = Some((id.clone(), l.nodos));
    Ok(json!({ "lectura": id, "texto": l.texto, "elementos": l.elementos }))
}

async fn captura(app: &AppHandle) -> Result<Value, String> {
    let m = llamar(app, cdp::metricas()).await?;
    let vp = m.get("cssVisualViewport").ok_or_else(|| ERR_FALLO_PC.to_string())?;
    let num = |k| vp.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let (x, y, ancho, alto) = (num("pageX"), num("pageY"), num("clientWidth"), num("clientHeight"));
    if ancho <= 0.0 || alto <= 0.0 {
        return Err(ERR_FALLO_PC.into());
    }
    let dpr_ventana = app.get_webview_window(VENTANA).and_then(|w| w.scale_factor().ok()).unwrap_or(1.0);
    let mut k = escala(ancho, alto, dpr_efectivo(&m, dpr_ventana));
    // Un segundo intento si salió más grande de lo calculado (redondeo o zoom que no se vio).
    for _ in 0..2 {
        let mut salida = None;
        for jpeg in [false, true] {
            let r = llamar(app, cdp::captura(x, y, ancho, alto, k, jpeg)).await?;
            let b64 = r.get("data").and_then(Value::as_str).ok_or_else(|| ERR_FALLO_PC.to_string())?.to_string();
            let bytes = base64::engine::general_purpose::STANDARD.decode(&b64).map_err(|_| ERR_FALLO_PC.to_string())?;
            if bytes.len() <= CAPTURA_MAX {
                salida = Some((dimensiones(&bytes).ok_or_else(|| ERR_FALLO_PC.to_string())?, b64));
                break;
            }
        }
        let ((w, h, tipo), b64) = salida.ok_or_else(|| ERR_FALLO_PC.to_string())?;
        if let Some(k2) = reescala(k, w.max(h)) {
            k = k2;
            continue;
        }
        *nav(app).factor_captura.lock().unwrap() = factor(w, ancho);
        return Ok(json!({ "imagen": { "tipo": tipo, "ancho": w, "alto": h, "b64": b64 } }));
    }
    Err(ERR_FALLO_PC.into())
}

async fn clic(app: &AppHandle, obj: Objetivo) -> Result<Value, String> {
    let (x, y) = match obj {
        Objetivo::Punto { x, y } => a_css(x, y, *nav(app).factor_captura.lock().unwrap()),
        Objetivo::Indice { n, lectura } => {
            let nodo = {
                let l = nav(app).lectura.lock().unwrap();
                match l.as_ref() {
                    Some((id, nodos)) if *id == lectura => nodos.get(n as usize - 1).copied(),
                    _ => return Err(ERR_LECTURA_VIEJA.into()),
                }
            };
            let nodo = nodo.ok_or_else(|| ERR_SIN_ELEMENTO.to_string())?;
            let _ = llamar(app, cdp::asomar(nodo)).await;
            let caja = llamar(app, cdp::caja(nodo)).await.map_err(|_| ERR_SIN_ELEMENTO.to_string())?;
            let quad: Vec<f64> = caja
                .get("model")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_f64).collect())
                .unwrap_or_default();
            centro(&quad).ok_or_else(|| ERR_SIN_ELEMENTO.to_string())?
        }
    };
    for ll in cdp::clic(x, y)? {
        llamar(app, ll).await?;
    }
    Ok(json!({}))
}

async fn escribir(app: &AppHandle, texto: &str) -> Result<Value, String> {
    let ax = llamar(app, cdp::arbol_ax()).await?;
    let nodo = foco(&ax).ok_or_else(|| ERR_SIN_FOCO.to_string())?;
    let d = llamar(app, cdp::describir(nodo)).await?;
    let Some(nodo) = d.get("node") else { return Err(ERR_SIN_FOCO.into()) };
    if es_password(nodo) {
        return Err(ERR_PASSWORD.into());
    }
    if !admite_texto(nodo) {
        return Err(ERR_SIN_FOCO.into());
    }
    llamar(app, cdp::escribir(texto)?).await?;
    Ok(json!({}))
}

async fn tecla(app: &AppHandle, nombre: &str) -> Result<Value, String> {
    let par = cdp::tecla(nombre).ok_or_else(|| ERR_INVALIDO.to_string())?;
    for ll in par {
        llamar(app, ll).await?;
    }
    Ok(json!({}))
}

/// Orden de una sesión, llega por el notch. Errores sin página: `Err(código)`; con página: `Ok({error, url, titulo})`.
#[tauri::command]
pub async fn navegador_op(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    op: String,
    args: Value,
    sesion: String,
) -> Result<Value, String> {
    exige_ventana(&window, &estado, "notch")?;
    let r = match OrdenNavegador::desde(&op, &args) {
        Ok(orden) => {
            let sesion: String = sesion.chars().filter(|c| !c.is_control()).take(80).collect();
            ejecutar(&app, orden, &sesion).await
        }
        Err(e) => Err(e.to_string()),
    };
    if let Ok(v) = &r {
        if let Some(e) = v.get("error").and_then(Value::as_str) {
            let _ = anotado::<()>("navegador_op", "navegador", Err(e.to_string()));
        }
    }
    anotado("navegador_op", "navegador", r)
}

// ---------- Ventana Colmena y barra ----------

#[tauri::command]
pub async fn navegador_abrir(
    app: AppHandle,
    window: WebviewWindow,
    estado: State<'_, Estado>,
    url: Option<String>,
) -> Result<(), String> {
    exige_ventana(&window, &estado, "colmena")?;
    anotado("navegador_abrir", "navegador", abrir(&app, url))
}

#[tauri::command]
pub async fn navegador_ir(app: AppHandle, window: WebviewWindow, texto: String) -> Result<(), String> {
    exige_local(&window, &[BARRA])?;
    let r = (|| {
        let url = completar_url(&texto).ok_or_else(|| t("nv.no_valida").to_string())?;
        let w = app.get_webview_window(VENTANA).ok_or_else(|| ERR_SIN_VENTANA.to_string())?;
        w.navigate(url.parse().map_err(|_| t("nv.no_valida").to_string())?).map_err(|e| e.to_string())
    })();
    anotado("navegador_ir", "navegador", r)
}

#[tauri::command]
pub async fn navegador_mover(app: AppHandle, window: WebviewWindow, a: String) -> Result<(), String> {
    exige_local(&window, &[BARRA])?;
    let r = async {
        let w = app.get_webview_window(VENTANA).ok_or_else(|| ERR_SIN_VENTANA.to_string())?;
        if a == "recargar" {
            return w.reload().map_err(|e| e.to_string());
        }
        let paso: isize = match a.as_str() {
            "atras" => -1,
            "adelante" => 1,
            _ => return Err(ERR_INVALIDO.to_string()),
        };
        let (_, _, entradas, i) = historial(&app).await?;
        let destino = i.checked_add_signed(paso).and_then(|j| entradas.get(j));
        if let Some(id) = destino.and_then(|e| e.get("id")).and_then(Value::as_i64) {
            llamar(&app, cdp::ir_a_entrada(id)).await?;
        }
        Ok(())
    }
    .await;
    anotado("navegador_mover", "navegador", r)
}

#[tauri::command]
pub async fn navegador_frenar(app: AppHandle, window: WebviewWindow) -> Result<EstadoBarra, String> {
    exige_local(&window, &[BARRA])?;
    let n = nav(&app);
    n.manejo.lock().unwrap().frenar();
    if let Some(tx) = n.carga.lock().unwrap().take() {
        let _ = tx.send(Err(ERR_FRENADO));
    }
    let _ = app.emit_to("notch", "navegador-frenar", ());
    crate::registro::anotar_evento("navegador", "frenar", true, None, None);
    avisar_barra(&app);
    Ok(estado_barra(&app))
}

#[tauri::command]
pub async fn navegador_permitir(app: AppHandle, window: WebviewWindow) -> Result<EstadoBarra, String> {
    exige_local(&window, &[BARRA])?;
    nav(&app).manejo.lock().unwrap().permitir();
    crate::registro::anotar_evento("navegador", "permitir", true, None, None);
    avisar_barra(&app);
    Ok(estado_barra(&app))
}

#[tauri::command]
pub async fn navegador_barra_estado(app: AppHandle, window: WebviewWindow) -> Result<EstadoBarra, String> {
    exige_local(&window, &[BARRA])?;
    Ok(estado_barra(&app))
}

#[tauri::command]
pub async fn navegador_tuneles(window: WebviewWindow, estado: State<'_, Estado>) -> Result<Vec<TunelAbierto>, String> {
    exige_local(&window, &[BARRA])?;
    Ok(estado.tuneles.principales())
}
