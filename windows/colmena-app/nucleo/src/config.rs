use serde::{Deserialize, Serialize};

use crate::posicion::Ancla;
use crate::reunion::ventana::VentanaGuardada;
use crate::atajo_teclas::atajo_valido;
use crate::validar::{validar_destino, validar_monitor, validar_origen};

pub use crate::validar::Destino;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Config {
    #[serde(default)]
    pub origen: Option<String>,
    #[serde(default = "default_arranque")]
    pub arranque: bool,
    #[serde(default)]
    pub monitor: Option<String>,
    #[serde(default)]
    pub ancla: Option<Ancla>,
    #[serde(default)]
    pub notebook: Option<Destino>,
    #[serde(default)]
    pub atajos: Atajos,
    #[serde(default)]
    pub nudo: ConfigNudo,
    #[serde(default)]
    pub reunion_ventana: Option<VentanaGuardada>,
    /// Lugar y tamaño de la ventana grande de Colmena (ausente en configs viejas).
    #[serde(default)]
    pub colmena_ventana: Option<VentanaGuardada>,
    #[serde(default)]
    pub actualizacion: ConfigActualizacion,
    /// Ya se mostró el diagnóstico de primera ejecución.
    #[serde(default)]
    pub diagnostico_visto: bool,
    /// Avisos nativos de Windows (toasts): si salen y de qué tipos.
    #[serde(default, deserialize_with = "toasts_tolerante")]
    pub toasts: ConfigToasts,
    /// Idioma elegido por el usuario en el notch (`es` o `en`); sin elegir, el de Windows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idioma: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ConfigToasts {
    #[serde(default = "default_arranque")]
    pub prendido: bool,
    #[serde(default = "kinds_toast_default")]
    pub kinds: Vec<String>,
}

/// "Terminó" no sale como toast: queda en el centro de avisos del notch.
fn kinds_toast_default() -> Vec<String> {
    ["asks", "blocked", "pestana"].map(String::from).to_vec()
}

/// Un `toasts` roto vuelve a su default sin tirar el resto de la config.
fn toasts_tolerante<'de, D: serde::Deserializer<'de>>(d: D) -> Result<ConfigToasts, D::Error> {
    let valor = serde_json::Value::deserialize(d)?;
    let mut t: ConfigToasts = serde_json::from_value(valor).unwrap_or_default();
    let mut vistos: Vec<String> = Vec::new();
    for k in t.kinds.drain(..) {
        if crate::toast::KINDS.contains(&k.as_str()) && !vistos.contains(&k) {
            vistos.push(k);
        }
    }
    t.kinds = vistos;
    Ok(t)
}

impl Default for ConfigToasts {
    fn default() -> Self {
        Self { prendido: true, kinds: kinds_toast_default() }
    }
}

impl ConfigToasts {
    pub fn admite(&self, kind: &str) -> bool {
        self.prendido && self.kinds.iter().any(|k| k == kind)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ConfigActualizacion {
    /// Baja y instala sola en un momento tranquilo (apagada: solo avisa en el ítem de la bandeja).
    #[serde(default = "default_automatica")]
    pub automatica: bool,
    /// Versión que se estaba instalando al cerrar: al arrancar se compara con la que corre.
    #[serde(default)]
    pub instalando: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Default)]
pub struct ConfigNudo {
    #[serde(default)]
    pub prendido: bool,
    #[serde(default)]
    pub se_ve_al_compartir: bool,
}

/// Acciones con atajo global.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Accion {
    Notas,
    Notch,
    Colmena,
    Guia,
}

impl Accion {
    pub const TODAS: [Accion; 4] = [Accion::Notas, Accion::Notch, Accion::Colmena, Accion::Guia];

    pub fn default_atajo(self) -> &'static str {
        match self {
            Accion::Notas => "Ctrl+Alt+N",
            Accion::Notch => "Ctrl+Alt+M",
            Accion::Colmena => "Ctrl+Alt+C",
            Accion::Guia => "Ctrl+Alt+V",
        }
    }

    pub fn indice(self) -> usize {
        match self {
            Accion::Notas => 0,
            Accion::Notch => 1,
            Accion::Colmena => 2,
            Accion::Guia => 3,
        }
    }

    pub fn clave(self) -> &'static str {
        match self {
            Accion::Notas => "notas",
            Accion::Notch => "notch",
            Accion::Colmena => "colmena",
            Accion::Guia => "guia",
        }
    }

    pub fn nombre(self) -> &'static str {
        match self {
            Accion::Notas => crate::textos::t("accion.notas"),
            Accion::Notch => crate::textos::t("accion.notch"),
            Accion::Colmena => crate::textos::t("accion.colmena"),
            Accion::Guia => crate::textos::t("accion.guia"),
        }
    }

    pub fn desde_clave(c: &str) -> Option<Accion> {
        Accion::TODAS.into_iter().find(|a| a.clave() == c)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Atajos {
    #[serde(default = "default_notas")]
    pub notas: String,
    #[serde(default = "default_notch")]
    pub notch: String,
    #[serde(default = "default_colmena")]
    pub colmena: String,
    #[serde(default = "default_guia")]
    pub guia: String,
}

fn default_notas() -> String {
    Accion::Notas.default_atajo().into()
}
fn default_notch() -> String {
    Accion::Notch.default_atajo().into()
}
fn default_colmena() -> String {
    Accion::Colmena.default_atajo().into()
}
fn default_guia() -> String {
    Accion::Guia.default_atajo().into()
}

impl Default for Atajos {
    fn default() -> Self {
        Self { notas: default_notas(), notch: default_notch(), colmena: default_colmena(), guia: default_guia() }
    }
}

impl Atajos {
    pub fn get(&self, a: Accion) -> &str {
        match a {
            Accion::Notas => &self.notas,
            Accion::Notch => &self.notch,
            Accion::Colmena => &self.colmena,
            Accion::Guia => &self.guia,
        }
    }

    pub fn set(&mut self, a: Accion, atajo: &str) {
        let v = atajo.to_string();
        match a {
            Accion::Notas => self.notas = v,
            Accion::Notch => self.notch = v,
            Accion::Colmena => self.colmena = v,
            Accion::Guia => self.guia = v,
        }
    }
}

fn default_arranque() -> bool {
    true
}

fn default_automatica() -> bool {
    true
}

impl Default for ConfigActualizacion {
    fn default() -> Self {
        Self { automatica: true, instalando: None }
    }
}

impl Default for Config {
    fn default() -> Self {
        Self {
            origen: None,
            arranque: true,
            monitor: None,
            ancla: None,
            notebook: None,
            atajos: Atajos::default(),
            nudo: ConfigNudo::default(),
            reunion_ventana: None,
            colmena_ventana: None,
            actualizacion: ConfigActualizacion::default(),
            diagnostico_visto: false,
            toasts: ConfigToasts::default(),
            idioma: None,
        }
    }
}

impl Config {
    pub fn destino(&self) -> Option<Destino> {
        self.notebook.clone()
    }
}

pub fn leer_config(texto: &str) -> Config {
    let mut c: Config = match serde_json::from_str(texto) {
        Ok(c) => c,
        Err(_) => return Config::default(),
    };
    if let Some(ref o) = c.origen {
        c.origen = validar_origen(o).ok();
    }
    if let Some(ref i) = c.idioma {
        if crate::textos::Idioma::desde_codigo(i).is_none() {
            c.idioma = None;
        }
    }
    if let Some(ref m) = c.monitor {
        c.monitor = validar_monitor(m);
    }
    if let Some(ref dest) = c.notebook {
        c.notebook = validar_destino(&dest.host, &dest.usuario).ok();
    }
    if let Some(ref v) = c.actualizacion.instalando {
        let valida = (1..=20).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_digit() || b == b'.');
        if !valida {
            c.actualizacion.instalando = None;
        }
    }
    let valor: serde_json::Value = serde_json::from_str(texto).unwrap_or_default();
    let tiene_notas = valor.pointer("/atajos/notas").is_some();
    if !tiene_notas {
        if let Some(viejo) = valor.get("atajo_notas").and_then(|v| v.as_str()) {
            c.atajos.notas = viejo.to_string();
        }
    }
    for a in Accion::TODAS {
        if !atajo_valido(c.atajos.get(a)) {
            c.atajos.set(a, a.default_atajo());
        }
    }
    // Un atajo repetido en dos acciones: la de después vuelve a su default.
    for (i, a) in Accion::TODAS.into_iter().enumerate() {
        let repetido = Accion::TODAS[..i].iter().any(|b| c.atajos.get(*b) == c.atajos.get(a));
        if repetido {
            c.atajos.set(a, a.default_atajo());
        }
    }
    c
}

pub fn escribir_config(c: &Config) -> String {
    serde_json::to_string_pretty(c).expect("serializar config")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::posicion::Ancla;

    #[test]
    fn config_ida_y_vuelta() {
        let c = Config {
            origen: Some("https://pc.ts.net:8444".into()),
            arranque: false,
            monitor: None,
            ancla: None,
            notebook: None,
            atajos: Atajos::default(),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
    }

    #[test]
    fn idioma_se_guarda_y_uno_raro_se_descarta() {
        let c = Config { idioma: Some("en".into()), ..Config::default() };
        assert_eq!(leer_config(&escribir_config(&c)).idioma.as_deref(), Some("en"));
        assert_eq!(leer_config("{}").idioma, None);
        assert_eq!(leer_config(r#"{"idioma":"fr"}"#).idioma, None);
        assert!(!escribir_config(&Config::default()).contains("idioma"));
    }

    #[test]
    fn actualizar_sola_viene_prendida_por_defecto_y_en_configs_viejas() {
        assert!(Config::default().actualizacion.automatica);
        assert!(leer_config("{}").actualizacion.automatica);
        assert!(leer_config(r#"{"origen":"https://pc.ts.net:8444","arranque":true}"#).actualizacion.automatica);
        assert!(leer_config(r#"{"actualizacion":{}}"#).actualizacion.automatica);
        assert!(!leer_config(r#"{"actualizacion":{"automatica":false}}"#).actualizacion.automatica);
    }

    #[test]
    fn actualizacion_y_diagnostico_ida_y_vuelta() {
        let c = Config {
            actualizacion: ConfigActualizacion { automatica: false, instalando: Some("0.20261128.1430".into()) },
            diagnostico_visto: true,
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
        assert!(!leer_config("{}").diagnostico_visto);
    }

    #[test]
    fn version_instalando_basura_se_descarta() {
        let c = leer_config(r#"{"actualizacion":{"instalando":"../../x; rm"}}"#);
        assert_eq!(c.actualizacion.instalando, None);
        assert!(c.actualizacion.automatica);
    }

    #[test]
    fn config_ventana_reunion_ida_y_vuelta() {
        let c = Config {
            reunion_ventana: Some(VentanaGuardada { x: 10, y: 20, ancho: 420, alto: 640 }),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
        assert_eq!(leer_config("{}").reunion_ventana, None);
    }

    #[test]
    fn config_ventana_colmena_ida_y_vuelta_y_config_vieja() {
        let c = Config {
            colmena_ventana: Some(VentanaGuardada { x: -1920, y: 40, ancho: 1400, alto: 900 }),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
        let vieja = r#"{"origen":"https://pc.ts.net:8444","arranque":true,"reunion_ventana":{"x":1,"y":2,"ancho":420,"alto":640}}"#;
        let cfg = leer_config(vieja);
        assert_eq!(cfg.colmena_ventana, None);
        assert_eq!(cfg.origen.as_deref(), Some("https://pc.ts.net:8444"));
        assert!(cfg.reunion_ventana.is_some());
    }

    #[test]
    fn ventana_colmena_fuera_de_los_monitores_no_se_recuerda() {
        use crate::posicion::Rect;
        use crate::reunion::ventana::recordada;
        let m = Rect { x: 0, y: 0, ancho: 1920, alto: 1080 };
        let v = VentanaGuardada { x: 2400, y: 40, ancho: 1400, alto: 900 };
        assert_eq!(recordada(Some(v), &[m]), None);
        let dentro = VentanaGuardada { x: 100, ..v };
        assert_eq!(recordada(Some(dentro), &[m]), Some(dentro));
    }

    #[test]
    fn config_monitor_ida_y_vuelta() {
        let c = Config {
            origen: Some("https://pc.ts.net:8444".into()),
            arranque: true,
            monitor: Some("\\\\.\\DISPLAY2".into()),
            ancla: None,
            notebook: None,
            atajos: Atajos::default(),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
    }

    #[test]
    fn config_ancla_ida_y_vuelta() {
        let c = Config {
            origen: Some("https://pc.ts.net:8444".into()),
            arranque: true,
            monitor: None,
            ancla: Some(Ancla { x: 400, y: 5 }),
            notebook: None,
            atajos: Atajos::default(),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
    }

    #[test]
    fn config_sin_monitor_legacy() {
        assert_eq!(
            leer_config(r#"{"origen":"https://pc.ts.net:8444","arranque":false}"#),
            Config {
                origen: Some("https://pc.ts.net:8444".into()),
                arranque: false,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
    }

    #[test]
    fn config_monitor_nombre_invalido() {
        let largo = "x".repeat(201);
        let json = format!(r#"{{"monitor":"{largo}"}}"#);
        assert_eq!(
            leer_config(&json),
            Config {
                origen: None,
                arranque: true,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
        assert_eq!(
            leer_config(r#"{"monitor":"linea\nrota"}"#),
            Config {
                origen: None,
                arranque: true,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
    }

    #[test]
    fn config_rota_vuelve_al_default() {
        assert_eq!(
            leer_config("{no json"),
            Config {
                origen: None,
                arranque: true,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
        assert_eq!(
            leer_config(r#"{"origen":"http://x","arranque":false}"#),
            Config {
                origen: None,
                arranque: false,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
        assert_eq!(
            leer_config("{}"),
            Config {
                origen: None,
                arranque: true,
                monitor: None,
                ancla: None,
                notebook: None,
                atajos: Atajos::default(),
                ..Config::default()
            }
        );
    }

    #[test]
    fn config_vieja_sin_notebook_no_tiene_destino() {
        let c = leer_config(r#"{"origen":"https://pc.ts.net:8444","arranque":true}"#);
        assert_eq!(c.notebook, None);
        assert_eq!(c.destino(), None);
    }

    #[test]
    fn defaults_de_los_cuatro_atajos() {
        let a = Config::default().atajos;
        assert_eq!(a.get(Accion::Guia), "Ctrl+Alt+V");
        assert_eq!(a.get(Accion::Notas), "Ctrl+Alt+N");
        assert_eq!(a.get(Accion::Notch), "Ctrl+Alt+M");
        assert_eq!(a.get(Accion::Colmena), "Ctrl+Alt+C");
    }

    #[test]
    fn config_vieja_sin_guia_usa_el_default() {
        let c = leer_config(r#"{"arranque":true,"atajos":{"notas":"Ctrl+Alt+K","notch":"Ctrl+Alt+M","colmena":"Ctrl+Alt+C"}}"#);
        assert_eq!(c.atajos.get(Accion::Guia), "Ctrl+Alt+V");
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Alt+K");
    }

    #[test]
    fn guia_tiene_clave_y_nombre() {
        assert_eq!(Accion::desde_clave("guia"), Some(Accion::Guia));
        assert_eq!(Accion::Guia.nombre(), "Exploradora");
        let mut a = Atajos::default();
        a.set(Accion::Guia, "Ctrl+Alt+G");
        assert_eq!(a.get(Accion::Guia), "Ctrl+Alt+G");
    }

    #[test]
    fn config_sin_atajos_usa_los_defaults() {
        assert_eq!(leer_config(r#"{"arranque":true}"#).atajos, Atajos::default());
    }

    #[test]
    fn migra_el_atajo_notas_viejo() {
        let c = leer_config(r#"{"atajo_notas":"Ctrl+Shift+Space"}"#);
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Shift+Space");
        assert_eq!(c.atajos.get(Accion::Notch), "Ctrl+Alt+M");
    }

    #[test]
    fn el_atajo_nuevo_gana_sobre_el_viejo() {
        let c = leer_config(
            r#"{"atajo_notas":"Ctrl+Shift+Space","atajos":{"notas":"Ctrl+Alt+N"}}"#,
        );
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Alt+N");
    }

    #[test]
    fn atajo_invalido_vuelve_al_default_de_esa_accion() {
        let c = leer_config(r#"{"atajos":{"notas":"Alt+F4","notch":"Ctrl+Shift+Space"}}"#);
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Alt+N");
        assert_eq!(c.atajos.get(Accion::Notch), "Ctrl+Shift+Space");
        assert_eq!(c.atajos.get(Accion::Colmena), "Ctrl+Alt+C");
    }

    #[test]
    fn el_viejo_invalido_cae_al_default() {
        let c = leer_config(r#"{"atajo_notas":"Alt+F4"}"#);
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Alt+N");
    }

    #[test]
    fn atajo_repetido_en_dos_acciones_vuelve_al_default_de_la_segunda() {
        let c = leer_config(r#"{"atajos":{"notas":"Ctrl+Shift+Space","notch":"Ctrl+Shift+Space"}}"#);
        assert_eq!(c.atajos.get(Accion::Notas), "Ctrl+Shift+Space");
        assert_eq!(c.atajos.get(Accion::Notch), "Ctrl+Alt+M");
        assert_eq!(c.atajos.get(Accion::Colmena), "Ctrl+Alt+C");
    }

    #[test]
    fn atajo_desde_clave_ida_y_vuelta() {
        for a in Accion::TODAS {
            assert_eq!(Accion::desde_clave(a.clave()), Some(a));
        }
        assert_eq!(Accion::desde_clave("otra"), None);
    }

    #[test]
    fn atajos_ida_y_vuelta() {
        let mut c = Config::default();
        c.atajos.set(Accion::Notch, "Ctrl+Shift+Space");
        let texto = escribir_config(&c);
        assert!(!texto.contains("atajo_notas"));
        assert_eq!(leer_config(&texto), c);
    }

    #[test]
    fn config_con_notebook_tiene_destino() {
        let c = leer_config(r#"{"notebook":{"host":"192.168.1.50","usuario":"usuario"}}"#);
        assert_eq!(c.destino().map(|d| d.ssh()), Some("usuario@192.168.1.50".to_string()));
    }

    #[test]
    fn config_notebook_ida_y_vuelta() {
        let c = Config {
            notebook: Some(Destino {
                host: "192.168.1.20".into(),
                usuario: "usuario".into(),
            }),
            ..Config::default()
        };
        assert_eq!(leer_config(&escribir_config(&c)), c);
    }

    #[test]
    fn config_notebook_invalida_queda_sin_destino() {
        let c = leer_config(r#"{"notebook":{"host":"-host","usuario":"cc"}}"#);
        assert_eq!(c.notebook, None);
        assert_eq!(c.destino(), None);
    }

    #[test]
    fn config_notebook_usuario_invalido_queda_none() {
        let c = leer_config(
            r#"{"notebook":{"host":"192.168.1.50","usuario":"UsuarioMayuscula"}}"#,
        );
        assert_eq!(c.notebook, None);
        assert_eq!(c.destino(), None);
    }

    #[test]
    fn config_sin_nudo_queda_apagado_y_oculto() {
        let c = leer_config("{}");
        assert!(!c.nudo.prendido);
        assert!(!c.nudo.se_ve_al_compartir);
    }

    #[test]
    fn config_nudo_ida_y_vuelta() {
        let mut c = Config::default();
        c.nudo = ConfigNudo { prendido: true, se_ve_al_compartir: true };
        assert_eq!(leer_config(&escribir_config(&c)), c);
    }

    #[test]
    fn toasts_por_defecto_prendidos_sin_termino() {
        let c = leer_config("{}");
        assert!(c.toasts.prendido);
        assert!(c.toasts.admite("asks"));
        assert!(c.toasts.admite("blocked"));
        assert!(c.toasts.admite("pestana"));
        assert!(!c.toasts.admite("done"), "Terminó queda solo en el centro de avisos");
    }

    #[test]
    fn toasts_ida_y_vuelta_y_apagados_no_admiten_nada() {
        let mut c = Config::default();
        c.toasts = ConfigToasts { prendido: false, kinds: vec!["blocked".into()] };
        assert_eq!(leer_config(&escribir_config(&c)), c);
        assert!(!c.toasts.admite("blocked"));
        c.toasts.prendido = true;
        assert!(c.toasts.admite("blocked"));
        assert!(!c.toasts.admite("asks"));
    }

    #[test]
    fn toasts_rotos_no_pierden_el_resto_de_la_config() {
        let c = leer_config(r#"{"origen":"https://pc.ts.net:8444","toasts":5}"#);
        assert_eq!(c.origen.as_deref(), Some("https://pc.ts.net:8444"));
        assert_eq!(c.toasts, ConfigToasts::default());
        let c = leer_config(r#"{"toasts":{"prendido":true,"kinds":["asks","test","<x>","asks"]}}"#);
        assert_eq!(c.toasts.kinds, vec!["asks".to_string()]);
    }
}
