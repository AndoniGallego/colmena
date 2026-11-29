//! Diagnóstico de la app: de los datos crudos a chequeos ok/aviso/falla con consejo, texto para copiar y líneas para el registro.

use crate::actualizacion::es_mas_nueva;
use crate::config::Config;
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Estado {
    Ok,
    Aviso,
    Falla,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Chequeo {
    pub clave: &'static str,
    pub titulo: &'static str,
    pub estado: Estado,
    pub detalle: String,
    pub consejo: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Default)]
pub enum Notebook {
    #[default]
    SinProbar,
    Responde { ms: u64 },
    NoResponde,
}

/// Todo lo crudo que junta la app; la ventana solo muestra lo que sale de `chequear`.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Datos {
    pub origen: Option<String>,
    pub notebook: Notebook,
    pub version_instalada: String,
    pub version_ficha: Option<String>,
    pub tuneles_abiertos: u32,
    pub tuneles_caidos: u32,
    /// (nombre de la acción, registrado en el sistema)
    pub atajos: Vec<(String, bool)>,
    pub arranque: bool,
    pub webview2: Option<String>,
    pub config_escribible: bool,
    pub uia: bool,
    pub consumo: Option<String>,
}

/// Una respuesta de la notebook más lenta que esto se marca como aviso.
pub const LENTO_MS: u64 = 1500;

pub fn chequear(d: &Datos) -> Vec<Chequeo> {
    let ch = |clave, titulo, estado, detalle: String, consejo: Option<&str>| Chequeo {
        clave,
        titulo,
        estado,
        detalle,
        consejo: consejo.map(str::to_string),
    };
    let mut v = Vec::new();

    v.push(match &d.origen {
        Some(o) => ch("direccion", "Dirección", Estado::Ok, redactar(o), None),
        None => ch(
            "direccion",
            "Dirección",
            Estado::Falla,
            "No hay dirección de la notebook guardada".into(),
            Some("Abrí «Cambiar dirección…» en la bandeja y poné la de la notebook."),
        ),
    });

    v.push(match &d.notebook {
        Notebook::SinProbar => ch("notebook", "Notebook", Estado::Aviso, "Todavía no se probó".into(), None),
        Notebook::NoResponde => ch(
            "notebook",
            "Notebook",
            Estado::Falla,
            "La notebook no responde".into(),
            Some("Revisá que la notebook esté prendida y que Tailscale esté conectado en esta PC."),
        ),
        Notebook::Responde { ms } if *ms >= LENTO_MS => ch(
            "notebook",
            "Notebook",
            Estado::Aviso,
            format!("Responde lento ({ms} ms)"),
            Some("Puede ser la red o la notebook ocupada; si sigue así, mirá la conexión de Tailscale."),
        ),
        Notebook::Responde { ms } => ch("notebook", "Notebook", Estado::Ok, format!("Responde en {ms} ms"), None),
    });

    v.push(match &d.version_ficha {
        None => ch(
            "version",
            "Versión",
            Estado::Aviso,
            format!("Instalada {} (no pude ver la de la notebook)", d.version_instalada),
            None,
        ),
        Some(f) if es_mas_nueva(&d.version_instalada, f) => ch(
            "version",
            "Versión",
            Estado::Aviso,
            format!("Instalada {}, la notebook tiene {f}", d.version_instalada),
            Some("Tocá «Actualizar» en la bandeja, o esperá: se instala sola cuando no estés usando la PC."),
        ),
        Some(_) => ch("version", "Versión", Estado::Ok, format!("Instalada {} (al día)", d.version_instalada), None),
    });

    v.push(if d.tuneles_caidos > 0 {
        ch(
            "tuneles",
            "Túneles",
            Estado::Aviso,
            format!("{} abiertos, {} caídos", d.tuneles_abiertos, d.tuneles_caidos),
            Some("Cerrá el entorno desde la ventana Entornos y abrilo de nuevo."),
        )
    } else {
        ch("tuneles", "Túneles", Estado::Ok, format!("{} abiertos", d.tuneles_abiertos), None)
    });

    let ocupados: Vec<&str> = d.atajos.iter().filter(|(_, ok)| !ok).map(|(n, _)| n.as_str()).collect();
    v.push(if ocupados.is_empty() {
        ch("atajos", "Atajos", Estado::Ok, "Todos registrados".into(), None)
    } else {
        ch(
            "atajos",
            "Atajos",
            Estado::Aviso,
            format!("Sin registrar: {}", ocupados.join(", ")),
            Some("Otro programa usa esa combinación: cambiala en «Cambiar atajos…» de la bandeja."),
        )
    });

    v.push(if d.arranque {
        ch("arranque", "Arranque con Windows", Estado::Ok, "Prendido".into(), None)
    } else {
        ch(
            "arranque",
            "Arranque con Windows",
            Estado::Aviso,
            "Apagado".into(),
            Some("Marcá «Arrancar con Windows» en la bandeja para que Colmena esté al prender la PC."),
        )
    });

    v.push(match &d.webview2 {
        Some(ver) => ch("webview2", "WebView2", Estado::Ok, format!("Versión {ver}"), None),
        None => ch(
            "webview2",
            "WebView2",
            Estado::Falla,
            "No se encontró".into(),
            Some("Instalá el runtime de WebView2 de Microsoft y reiniciá Colmena."),
        ),
    });

    v.push(if d.config_escribible {
        ch("config", "Carpeta de configuración", Estado::Ok, "Se puede escribir".into(), None)
    } else {
        ch(
            "config",
            "Carpeta de configuración",
            Estado::Falla,
            "No se puede escribir".into(),
            Some("Los cambios no se van a guardar: revisá los permisos de la carpeta de Colmena en AppData."),
        )
    });

    v.push(if d.uia {
        ch("uia", "Lectura de pantalla (nudo y reunión)", Estado::Ok, "Disponible".into(), None)
    } else {
        ch(
            "uia",
            "Lectura de pantalla (nudo y reunión)",
            Estado::Aviso,
            "No disponible".into(),
            Some("El nudo y la escucha de reuniones pueden no andar; reiniciá Colmena."),
        )
    });

    v.push(ch(
        "consumo",
        "Consumo",
        Estado::Ok,
        d.consumo.clone().unwrap_or_else(|| "Todavía sin medir".into()),
        None,
    ));
    v
}

/// Saca de un texto lo que no debe salir de la PC: query strings, claves y valores tipo token o PIN.
pub fn redactar(texto: &str) -> String {
    const CLAVES: [&str; 6] = ["pin=", "token=", "key=", "clave=", "password=", "secret="];
    texto
        .split(' ')
        .map(|palabra| {
            let minus = palabra.to_ascii_lowercase();
            if CLAVES.iter().any(|c| minus.starts_with(c)) {
                return "clave=[oculto]".to_string();
            }
            let sin_query = palabra.split('?').next().unwrap_or("");
            let largo_secreto = sin_query.len() >= 24
                && sin_query.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
            if largo_secreto {
                "[oculto]".to_string()
            } else {
                sin_query.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn texto_para_copiar(version: &str, chequeos: &[Chequeo]) -> String {
    let mut t = format!("Colmena {}\n", redactar(version));
    for c in chequeos {
        let marca = match c.estado {
            Estado::Ok => "ok",
            Estado::Aviso => "aviso",
            Estado::Falla => "falla",
        };
        t.push_str(&format!("[{marca}] {}: {}\n", c.titulo, redactar(&c.detalle)));
        if let Some(consejo) = &c.consejo {
            t.push_str(&format!("    Qué hacer: {}\n", redactar(consejo)));
        }
    }
    t
}

/// Mensajes (una línea cada uno) para el registro de la app: `diag <clave> <estado>: <detalle>`.
pub fn lineas_para_registro(chequeos: &[Chequeo]) -> Vec<String> {
    chequeos
        .iter()
        .map(|c| {
            let estado = match c.estado {
                Estado::Ok => "ok",
                Estado::Aviso => "aviso",
                Estado::Falla => "falla",
            };
            let detalle: String = redactar(&c.detalle).chars().filter(|ch| !ch.is_control()).take(200).collect();
            format!("diag {} {estado}: {detalle}", c.clave)
        })
        .collect()
}

/// Se abre solo una vez, justo después de guardar la dirección por primera vez.
pub fn mostrar_primera_vez(cfg: &Config, recien_guardada_la_direccion: bool) -> bool {
    recien_guardada_la_direccion && !cfg.diagnostico_visto
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sano() -> Datos {
        Datos {
            origen: Some("https://pc.red.ts.net:8444".into()),
            notebook: Notebook::Responde { ms: 40 },
            version_instalada: "0.20261128.1430".into(),
            version_ficha: Some("0.20261128.1430".into()),
            tuneles_abiertos: 2,
            tuneles_caidos: 0,
            atajos: vec![("Notas".into(), true), ("Notch".into(), true)],
            arranque: true,
            webview2: Some("131.0.2903.86".into()),
            config_escribible: true,
            uia: true,
            consumo: Some("consumo cpu=0.8% ram=92MB webviews=4/310MB".into()),
        }
    }

    fn de<'a>(c: &'a [Chequeo], clave: &str) -> &'a Chequeo {
        c.iter().find(|x| x.clave == clave).unwrap_or_else(|| panic!("falta {clave}"))
    }

    #[test]
    fn todo_sano_todo_ok_y_en_orden() {
        let c = chequear(&sano());
        let claves: Vec<_> = c.iter().map(|x| x.clave).collect();
        assert_eq!(
            claves,
            ["direccion", "notebook", "version", "tuneles", "atajos", "arranque", "webview2", "config", "uia", "consumo"]
        );
        assert!(c.iter().all(|x| x.estado == Estado::Ok), "{c:?}");
        assert!(c.iter().all(|x| x.consejo.is_none() || x.estado != Estado::Ok));
    }

    #[test]
    fn sin_direccion_es_falla_con_consejo() {
        let c = chequear(&Datos { origen: None, notebook: Notebook::SinProbar, ..sano() });
        assert_eq!(de(&c, "direccion").estado, Estado::Falla);
        assert!(de(&c, "direccion").consejo.as_deref().unwrap().contains("Cambiar dirección"));
        assert_eq!(de(&c, "notebook").estado, Estado::Aviso);
    }

    #[test]
    fn notebook_que_no_responde_es_falla_y_lenta_es_aviso() {
        let c = chequear(&Datos { notebook: Notebook::NoResponde, ..sano() });
        assert_eq!(de(&c, "notebook").estado, Estado::Falla);
        assert!(de(&c, "notebook").detalle.contains("no responde"));
        assert!(de(&c, "notebook").consejo.is_some());
        let c = chequear(&Datos { notebook: Notebook::Responde { ms: LENTO_MS }, ..sano() });
        assert_eq!(de(&c, "notebook").estado, Estado::Aviso);
        let c = chequear(&Datos { notebook: Notebook::Responde { ms: LENTO_MS - 1 }, ..sano() });
        assert_eq!(de(&c, "notebook").estado, Estado::Ok);
        assert!(de(&c, "notebook").detalle.contains("1499 ms"));
    }

    #[test]
    fn version_vieja_avisa_y_sin_ficha_no_compara() {
        let c = chequear(&Datos { version_ficha: Some("0.20261129.900".into()), ..sano() });
        assert_eq!(de(&c, "version").estado, Estado::Aviso);
        let c = chequear(&Datos { version_ficha: None, ..sano() });
        assert_eq!(de(&c, "version").estado, Estado::Aviso);
        let c = chequear(&Datos { version_ficha: Some("0.20261120.900".into()), ..sano() });
        assert_eq!(de(&c, "version").estado, Estado::Ok);
    }

    #[test]
    fn tuneles_caidos_y_atajos_ocupados_avisan() {
        let c = chequear(&Datos { tuneles_caidos: 1, ..sano() });
        assert_eq!(de(&c, "tuneles").estado, Estado::Aviso);
        let c = chequear(&Datos { atajos: vec![("Notas".into(), true), ("Guía".into(), false)], ..sano() });
        assert_eq!(de(&c, "atajos").estado, Estado::Aviso);
        assert!(de(&c, "atajos").detalle.contains("Guía"));
        assert!(!de(&c, "atajos").detalle.contains("Notas"));
    }

    #[test]
    fn arranque_webview_config_y_uia() {
        let c = chequear(&Datos { arranque: false, uia: false, ..sano() });
        assert_eq!(de(&c, "arranque").estado, Estado::Aviso);
        assert_eq!(de(&c, "uia").estado, Estado::Aviso);
        let c = chequear(&Datos { webview2: None, config_escribible: false, ..sano() });
        assert_eq!(de(&c, "webview2").estado, Estado::Falla);
        assert_eq!(de(&c, "config").estado, Estado::Falla);
    }

    #[test]
    fn redactar_saca_query_pin_y_tokens() {
        assert_eq!(redactar("https://pc.ts.net:8444/api?pin=1234&x=1 listo"), "https://pc.ts.net:8444/api listo");
        assert_eq!(redactar("pin=1234 y token=abc"), "clave=[oculto] y clave=[oculto]");
        assert_eq!(redactar("clave AbCdEfGhIjKlMnOpQrStUvWx1234 fin"), "clave [oculto] fin");
        assert_eq!(redactar("pc.red.ts.net 131.0.2903.86 normal"), "pc.red.ts.net 131.0.2903.86 normal");
    }

    #[test]
    fn el_texto_para_copiar_no_filtra_secretos() {
        let mut d = sano();
        d.origen = Some("https://pc.red.ts.net:8444/?pin=987654&t=AbCdEfGhIjKlMnOpQrStUvWx1234".into());
        let t = texto_para_copiar("0.20261128.1430", &chequear(&d));
        assert!(t.starts_with("Colmena 0.20261128.1430\n"), "{t}");
        assert!(!t.contains("987654") && !t.contains("AbCdEfGh"), "{t}");
        assert!(t.contains("[ok] Dirección"), "{t}");
        let c = chequear(&Datos { notebook: Notebook::NoResponde, ..sano() });
        let t = texto_para_copiar("1", &c);
        assert!(t.contains("[falla] Notebook"), "{t}");
        assert!(t.contains("Qué hacer:"), "{t}");
    }

    #[test]
    fn lineas_para_el_registro_de_una_sola_linea() {
        let c = chequear(&Datos { notebook: Notebook::NoResponde, ..sano() });
        let l = lineas_para_registro(&c);
        assert_eq!(l.len(), c.len());
        assert!(l.iter().all(|x| x.starts_with("diag ") && !x.contains('\n') && x.len() <= 300), "{l:?}");
        assert!(l.iter().any(|x| x.starts_with("diag notebook falla: ")), "{l:?}");
    }

    #[test]
    fn primera_vez_solo_tras_guardar_la_direccion_y_una_vez() {
        let nuevo = Config::default();
        assert!(mostrar_primera_vez(&nuevo, true));
        assert!(!mostrar_primera_vez(&nuevo, false), "un arranque normal de una config vieja no lo abre");
        let visto = Config { diagnostico_visto: true, ..Config::default() };
        assert!(!mostrar_primera_vez(&visto, true));
    }
}
