//! Avisos nativos de Windows (toasts): el XML, los argumentos de cada botón y su lectura al volver.
//!
//! El notch decide cuándo sale un toast y qué hacer con el clic; acá solo se arma el XML con texto
//! escapado y se valida lo que vuelve de Windows. Rust nunca aprueba ni responde nada.

use serde::{Deserialize, Serialize};

use crate::textos::t;
use crate::validar::validar_sesion;

/// AppUserModelID de la app: el mismo `identifier` de tauri.conf.json, que el instalador pone en el acceso directo.
pub const AUMID: &str = "app.colmena.notch";
/// Grupo de todos los toasts de Colmena en el Centro de notificaciones.
pub const GRUPO: &str = "colmena";

pub const KINDS: [&str; 4] = ["asks", "blocked", "pestana", "done"];
pub const MAX_TITULO: usize = 120;
pub const MAX_CUERPO: usize = 300;
pub const MAX_OPCION: usize = 60;
pub const MAX_OPCIONES: usize = 3;
pub const MAX_REF: usize = 200;
pub const MAX_TEXTO: usize = 2000;
const MAX_ARGS: usize = 1024;

/// Lo que manda el notch para mostrar un toast.
#[derive(Deserialize, Serialize, Clone, Debug, PartialEq, Default)]
pub struct AvisoToast {
    pub aviso_id: u64,
    pub kind: String,
    #[serde(default)]
    pub sid: String,
    pub titulo: String,
    #[serde(default)]
    pub cuerpo: String,
    /// Etiquetas de las opciones de una pregunta (se muestran hasta 3).
    #[serde(default)]
    pub opciones: Vec<String>,
    /// La pregunta admite respuesta libre: caja de texto + Responder.
    #[serde(default)]
    pub libre: bool,
    /// Se puede aprobar (permiso) o abrir (pedido de pestaña) desde el toast.
    #[serde(default)]
    pub aprobar: bool,
    /// Pedido de pestaña asociado.
    #[serde(default)]
    pub pedido: Option<String>,
    /// Huella de lo que se ve (permiso o pregunta): el notch la compara antes de resolver.
    #[serde(default, rename = "ref")]
    pub referencia: Option<String>,
}

/// Lo que se le pasa al notch cuando tocan el toast o uno de sus botones.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AccionToast {
    pub accion: String,
    pub aviso_id: u64,
    pub sid: Option<String>,
    #[serde(rename = "ref")]
    pub referencia: Option<String>,
    pub opcion: Option<u8>,
    pub texto: Option<String>,
    pub pedido: Option<String>,
}

pub fn validar_pedido(p: &str) -> bool {
    !p.is_empty() && p.len() <= 64 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub fn validar_ref(r: &str) -> bool {
    !r.is_empty() && r.len() <= MAX_REF && r.bytes().all(|b| (0x21..=0x7e).contains(&b))
}

fn recortar(s: &str, max: usize) -> String {
    let limpio: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let limpio = limpio.trim();
    if limpio.chars().count() <= max {
        return limpio.to_string();
    }
    let mut out: String = limpio.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Revisa y recorta lo que manda el notch. Error si el kind, la sesión, el pedido o la huella no valen.
pub fn validar_toast(mut a: AvisoToast) -> Result<AvisoToast, String> {
    if !KINDS.contains(&a.kind.as_str()) {
        return Err("tipo de aviso inválido".into());
    }
    if !a.sid.is_empty() && !validar_sesion(&a.sid) {
        return Err("sesión inválida".into());
    }
    if let Some(p) = &a.pedido {
        if !validar_pedido(p) {
            return Err("pedido inválido".into());
        }
    }
    if let Some(r) = &a.referencia {
        if !validar_ref(r) {
            return Err("huella inválida".into());
        }
    }
    if a.sid.is_empty() && a.pedido.is_none() {
        return Err("falta la sesión".into());
    }
    a.titulo = recortar(&a.titulo, MAX_TITULO);
    a.cuerpo = recortar(&a.cuerpo, MAX_CUERPO);
    a.opciones = a.opciones.iter().take(MAX_OPCIONES).map(|o| recortar(o, MAX_OPCION)).collect();
    Ok(a)
}

/// Clave del toast en el Centro de notificaciones: uno por sesión (o por pedido si no hay sesión).
pub fn clave_toast(a: &AvisoToast) -> String {
    if a.sid.is_empty() {
        a.pedido.clone().unwrap_or_default()
    } else {
        a.sid.clone()
    }
}

/// Tag corto y estable (WinRT acepta hasta 64): el mismo para la misma clave, así el nuevo pisa al viejo.
pub fn tag_toast(clave: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in clave.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("c{h:016x}")
}

/// Cuánto espera la app el acuse del notch después de pasarle un clic; sin acuse abre la sesión.
pub const ESPERA_ACUSE_MS: u64 = 3000;

/// Acuses del notch: la app toma una marca al pasar un clic y, pasada la espera, mira si llegó alguno después.
#[derive(Debug, Default)]
pub struct Acuses(std::sync::atomic::AtomicU64);

impl Acuses {
    pub const fn new() -> Self {
        Self(std::sync::atomic::AtomicU64::new(0))
    }

    pub fn marca(&self) -> u64 {
        self.0.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn acusar(&self) {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn acusado_desde(&self, marca: u64) -> bool {
        self.marca() != marca
    }
}

/// Escapa texto para XML (contenido y atributos).
pub fn escapar_xml(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if c.is_control() || es_no_caracter(c) => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

/// U+FFFE/U+FFFF (y sus pares en cada plano) no valen en XML 1.0; U+FDD0..U+FDEF son no-caracteres de Unicode.
fn es_no_caracter(c: char) -> bool {
    let n = c as u32;
    (n & 0xFFFE) == 0xFFFE || (0xFDD0..=0xFDEF).contains(&n)
}

/// Argumentos de un botón (o del clic en el cuerpo con `abrir`).
pub fn args_toast(accion: &str, a: &AvisoToast, opcion: Option<u8>) -> String {
    let mut s = url::form_urlencoded::Serializer::new(String::new());
    s.append_pair("a", accion);
    s.append_pair("id", &a.aviso_id.to_string());
    if !a.sid.is_empty() {
        s.append_pair("sid", &a.sid);
    }
    if let Some(r) = &a.referencia {
        s.append_pair("ref", r);
    }
    if let Some(p) = &a.pedido {
        s.append_pair("pedido", p);
    }
    if let Some(i) = opcion {
        s.append_pair("op", &i.to_string());
    }
    s.finish()
}

const ACCIONES: [&str; 6] = ["abrir", "aprobar", "opcion", "responder", "aceptar", "rechazar"];

/// Lee los argumentos que devuelve Windows y el texto de la caja (si hubo). `None` si algo no vale.
pub fn parsear_args(args: &str, texto: Option<&str>) -> Option<AccionToast> {
    if args.len() > MAX_ARGS {
        return None;
    }
    let mut accion = None;
    let mut id = None;
    let mut sid = None;
    let mut referencia = None;
    let mut pedido = None;
    let mut opcion = None;
    for (k, v) in url::form_urlencoded::parse(args.as_bytes()) {
        let v = v.into_owned();
        let previo = match k.as_ref() {
            "a" => accion.replace(v),
            "id" => id.replace(v),
            "sid" => sid.replace(v),
            "ref" => referencia.replace(v),
            "pedido" => pedido.replace(v),
            "op" => opcion.replace(v),
            _ => return None,
        };
        if previo.is_some() {
            return None;
        }
    }
    let accion = accion.filter(|a| ACCIONES.contains(&a.as_str()))?;
    let aviso_id: u64 = id?.parse().ok()?;
    if sid.as_deref().is_some_and(|s| !validar_sesion(s)) {
        return None;
    }
    if referencia.as_deref().is_some_and(|r| !validar_ref(r)) {
        return None;
    }
    if pedido.as_deref().is_some_and(|p| !validar_pedido(p)) {
        return None;
    }
    let opcion: Option<u8> = match opcion {
        Some(o) => Some(o.parse().ok().filter(|i: &u8| (*i as usize) < MAX_OPCIONES)?),
        None => None,
    };
    let texto = texto.map(str::trim).filter(|t| !t.is_empty()).map(|t| t.chars().take(MAX_TEXTO).collect::<String>());
    let ok = match accion.as_str() {
        "abrir" => true,
        "aprobar" => sid.is_some() && referencia.is_some(),
        "opcion" => sid.is_some() && referencia.is_some() && opcion.is_some(),
        "responder" => sid.is_some() && referencia.is_some() && texto.is_some(),
        _ => pedido.is_some(),
    };
    if !ok {
        return None;
    }
    let texto = if accion == "responder" { texto } else { None };
    Some(AccionToast { accion, aviso_id, sid, referencia, opcion, texto, pedido })
}

fn boton(contenido: &str, args: &str, input: Option<&str>) -> String {
    let hint = input.map(|i| format!(" hint-inputId=\"{i}\"")).unwrap_or_default();
    format!(
        "<action content=\"{}\" arguments=\"{}\" activationType=\"foreground\"{hint}/>",
        escapar_xml(contenido),
        escapar_xml(args)
    )
}

/// El XML del toast, sin sonido (el notch ya suena). `a` tiene que venir de `validar_toast`.
pub fn xml_toast(a: &AvisoToast) -> String {
    let ver = boton(t("toast.ver"), &args_toast("abrir", a, None), None);
    let mut inputs = String::new();
    let mut acciones: Vec<String> = Vec::new();
    match a.kind.as_str() {
        "blocked" => {
            if a.aprobar && a.referencia.is_some() && !a.sid.is_empty() {
                acciones.push(boton(t("toast.aprobar"), &args_toast("aprobar", a, None), None));
            }
            acciones.push(ver);
        }
        "asks" => {
            if a.referencia.is_some() && !a.sid.is_empty() {
                for (i, o) in a.opciones.iter().take(MAX_OPCIONES).enumerate() {
                    acciones.push(boton(o, &args_toast("opcion", a, Some(i as u8)), None));
                }
                if a.libre {
                    inputs.push_str(&format!(
                        "<input id=\"texto\" type=\"text\" placeHolderContent=\"{}\"/>",
                        escapar_xml(t("toast.placeholder"))
                    ));
                    acciones.push(boton(t("toast.responder"), &args_toast("responder", a, None), Some("texto")));
                }
            }
            acciones.push(ver);
        }
        "pestana" => {
            if a.pedido.is_some() {
                if a.aprobar {
                    acciones.push(boton(t("toast.abrir"), &args_toast("aceptar", a, None), None));
                }
                acciones.push(boton(t("toast.no"), &args_toast("rechazar", a, None), None));
            }
            acciones.push(ver);
        }
        _ => {}
    }
    let cuerpo = if a.cuerpo.is_empty() {
        String::new()
    } else {
        format!("<text>{}</text>", escapar_xml(&a.cuerpo))
    };
    let bloque_acciones = if acciones.is_empty() && inputs.is_empty() {
        String::new()
    } else {
        format!("<actions>{inputs}{}</actions>", acciones.concat())
    };
    format!(
        "<toast launch=\"{}\" activationType=\"foreground\"><visual><binding template=\"ToastGeneric\"><text>{}</text>{cuerpo}</binding></visual>{bloque_acciones}<audio silent=\"true\"/></toast>",
        escapar_xml(&args_toast("abrir", a, None)),
        escapar_xml(&a.titulo)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aviso(kind: &str) -> AvisoToast {
        AvisoToast {
            aviso_id: 42,
            kind: kind.into(),
            sid: "abc-123".into(),
            titulo: "colmena te pregunta".into(),
            cuerpo: "¿Sigo?".into(),
            ..Default::default()
        }
    }

    #[test]
    fn escapa_el_texto_del_back_contra_inyeccion_de_xml() {
        let mut a = aviso("asks");
        a.titulo = "<x>\"a\" & 'b'</x>".into();
        a.cuerpo = "</text><action content=\"Aprobar\" arguments=\"a=aprobar\"/>".into();
        let x = xml_toast(&validar_toast(a).unwrap());
        assert!(x.contains("&lt;x&gt;&quot;a&quot; &amp; &apos;b&apos;&lt;/x&gt;"));
        assert!(!x.contains("<action content=\"Aprobar\""));
        assert_eq!(x.matches("<text>").count(), 2);
    }

    #[test]
    fn sin_sonido_y_clic_en_el_cuerpo_abre_la_sesion() {
        let x = xml_toast(&validar_toast(aviso("done")).unwrap());
        assert!(x.contains("<audio silent=\"true\"/>"));
        assert!(x.contains("launch=\"a=abrir&amp;id=42&amp;sid=abc-123\""));
        assert!(!x.contains("<actions>"));
    }

    #[test]
    fn permiso_con_huella_tiene_aprobar_y_ver() {
        let mut a = aviso("blocked");
        a.aprobar = true;
        a.referencia = Some("h1".into());
        let x = xml_toast(&validar_toast(a.clone()).unwrap());
        assert!(x.contains("content=\"Aprobar\" arguments=\"a=aprobar&amp;id=42&amp;sid=abc-123&amp;ref=h1\""));
        assert!(x.contains("content=\"Ver\""));
        a.aprobar = false;
        let x = xml_toast(&validar_toast(a.clone()).unwrap());
        assert!(!x.contains("Aprobar"));
        a.aprobar = true;
        a.referencia = None;
        assert!(!xml_toast(&validar_toast(a).unwrap()).contains("Aprobar"));
    }

    #[test]
    fn pregunta_con_opciones_muestra_hasta_tres_y_ver() {
        let mut a = aviso("asks");
        a.referencia = Some("sig9".into());
        a.opciones = vec!["Sí".into(), "No".into(), "Tal vez".into(), "Cuarta".into()];
        let x = xml_toast(&validar_toast(a).unwrap());
        assert!(x.contains("content=\"Sí\" arguments=\"a=opcion&amp;id=42&amp;sid=abc-123&amp;ref=sig9&amp;op=0\""));
        assert!(x.contains("op=2"));
        assert!(!x.contains("Cuarta"));
        assert!(!x.contains("<input"));
        assert_eq!(x.matches("<action ").count(), 4);
    }

    #[test]
    fn pregunta_libre_tiene_caja_de_texto_y_responder() {
        let mut a = aviso("asks");
        a.referencia = Some("sig9".into());
        a.libre = true;
        let x = xml_toast(&validar_toast(a.clone()).unwrap());
        assert!(x.contains("<input id=\"texto\" type=\"text\""));
        assert!(x.contains("content=\"Responder\" arguments=\"a=responder&amp;id=42&amp;sid=abc-123&amp;ref=sig9\" activationType=\"foreground\" hint-inputId=\"texto\""));
        a.referencia = None;
        assert!(!xml_toast(&validar_toast(a).unwrap()).contains("<input"));
    }

    #[test]
    fn pedido_de_pestana_tiene_abrir_y_no() {
        let mut a = aviso("pestana");
        a.pedido = Some("9f1c-77aa".into());
        a.aprobar = true;
        let x = xml_toast(&validar_toast(a.clone()).unwrap());
        assert!(x.contains("content=\"Abrir\" arguments=\"a=aceptar&amp;id=42&amp;sid=abc-123&amp;pedido=9f1c-77aa\""));
        assert!(x.contains("content=\"No\" arguments=\"a=rechazar"));
        // Un pedido que solo se aprueba desde la tarjeta roja: sin Abrir.
        a.aprobar = false;
        assert!(!xml_toast(&validar_toast(a).unwrap()).contains("content=\"Abrir\""));
    }

    #[test]
    fn validar_rechaza_kind_sesion_pedido_y_huella_raros() {
        assert!(validar_toast(aviso("test")).is_err());
        let mut a = aviso("asks");
        a.sid = "a b".into();
        assert!(validar_toast(a).is_err());
        let mut a = aviso("pestana");
        a.pedido = Some("x/../y".into());
        assert!(validar_toast(a).is_err());
        let mut a = aviso("asks");
        a.referencia = Some("con espacio".into());
        assert!(validar_toast(a).is_err());
        let mut a = aviso("pestana");
        a.sid = String::new();
        assert!(validar_toast(a.clone()).is_err());
        a.pedido = Some("p1".into());
        assert!(validar_toast(a).is_ok());
    }

    #[test]
    fn validar_recorta_textos_largos_y_saca_controles() {
        let mut a = aviso("asks");
        a.titulo = "t".repeat(500);
        a.cuerpo = "linea\nrota\u{7}".into();
        a.opciones = vec!["o".repeat(100)];
        let v = validar_toast(a).unwrap();
        assert_eq!(v.titulo.chars().count(), MAX_TITULO);
        assert!(v.titulo.ends_with('…'));
        assert_eq!(v.cuerpo, "linea rota");
        assert_eq!(v.opciones[0].chars().count(), MAX_OPCION);
    }

    #[test]
    fn tag_corto_estable_y_distinto_por_sesion() {
        let t = tag_toast("abc-123");
        assert_eq!(t, tag_toast("abc-123"));
        assert_ne!(t, tag_toast("abc-124"));
        assert!(t.len() <= 64);
        assert!(tag_toast(&"x".repeat(80)).len() <= 64);
        let mut p = aviso("pestana");
        p.sid = String::new();
        p.pedido = Some("p1".into());
        assert_eq!(clave_toast(&p), "p1");
        assert_eq!(clave_toast(&aviso("asks")), "abc-123");
    }

    #[test]
    fn escapar_saca_los_no_caracteres_que_rompen_el_xml() {
        let s = "a\u{FFFE}b\u{FFFF}c\u{FDD0}d\u{1FFFF}e\u{10FFFE}f";
        assert_eq!(escapar_xml(s), "a b c d e f");
        assert_eq!(escapar_xml("ñ \u{FFFD} \u{1F600}"), "ñ \u{FFFD} \u{1F600}");
    }

    #[test]
    fn el_acuse_del_notch_cuenta_solo_despues_de_la_marca() {
        let a = Acuses::new();
        let m = a.marca();
        assert!(!a.acusado_desde(m));
        a.acusar();
        assert!(a.acusado_desde(m));
        let m2 = a.marca();
        assert!(!a.acusado_desde(m2));
    }

    #[test]
    fn ida_y_vuelta_de_los_argumentos() {
        let mut a = aviso("asks");
        a.referencia = Some("sig=9/x".into());
        let args = args_toast("opcion", &a, Some(1));
        let acc = parsear_args(&args, None).unwrap();
        assert_eq!(acc.accion, "opcion");
        assert_eq!(acc.aviso_id, 42);
        assert_eq!(acc.sid.as_deref(), Some("abc-123"));
        assert_eq!(acc.referencia.as_deref(), Some("sig=9/x"));
        assert_eq!(acc.opcion, Some(1));
        assert_eq!(acc.texto, None);
    }

    #[test]
    fn parsear_rechaza_acciones_fuera_de_la_lista_y_datos_raros() {
        assert!(parsear_args("a=borrar&id=1&sid=s", None).is_none());
        assert!(parsear_args("a=abrir&id=x", None).is_none());
        assert!(parsear_args("a=abrir&id=1&sid=a%20b", None).is_none());
        assert!(parsear_args("a=abrir&id=1&otra=1", None).is_none());
        assert!(parsear_args("a=abrir&a=aprobar&id=1", None).is_none());
        assert!(parsear_args("a=opcion&id=1&sid=s&ref=r&op=3", None).is_none());
        assert!(parsear_args("a=aprobar&id=1&sid=s", None).is_none(), "aprobar sin huella");
        assert!(parsear_args("a=aceptar&id=1&sid=s", None).is_none(), "aceptar sin pedido");
        assert!(parsear_args(&format!("a=abrir&id=1&ref={}", "r".repeat(1100)), None).is_none());
        assert!(parsear_args("a=abrir&id=7", None).is_some());
    }

    #[test]
    fn responder_exige_texto_y_lo_recorta() {
        assert!(parsear_args("a=responder&id=1&sid=s&ref=r", None).is_none());
        assert!(parsear_args("a=responder&id=1&sid=s&ref=r", Some("   ")).is_none());
        let largo = "ñ".repeat(MAX_TEXTO + 50);
        let acc = parsear_args("a=responder&id=1&sid=s&ref=r", Some(&largo)).unwrap();
        assert_eq!(acc.texto.unwrap().chars().count(), MAX_TEXTO);
        // El texto solo viaja con responder.
        assert_eq!(parsear_args("a=aprobar&id=1&sid=s&ref=r", Some("hola")).unwrap().texto, None);
    }
}
