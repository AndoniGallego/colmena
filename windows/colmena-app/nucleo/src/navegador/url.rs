//! Direcciones del Navegador: lo que Ando tipea en la barra y qué páginas puede manejar Claude.

use std::net::{Ipv4Addr, Ipv6Addr};

use url::{Host, Url};

use super::ERR_INVALIDO;

pub const URL_MAX: usize = 2048;

fn local_escrito(t: &str) -> bool {
    let b = t.to_ascii_lowercase();
    let resto = if let Some(r) = b.strip_prefix("localhost") {
        r
    } else if let Some(r) = b.strip_prefix("[::1]") {
        r
    } else if let Some(r) = b.strip_prefix("127.") {
        let mut partes = r.splitn(3, '.');
        let (Some(a), Some(c), Some(fin)) = (partes.next(), partes.next(), partes.next()) else {
            return false;
        };
        let digitos = fin.bytes().take_while(u8::is_ascii_digit).count();
        if [a, c].iter().any(|p| p.is_empty() || !p.bytes().all(|x| x.is_ascii_digit())) || digitos == 0 {
            return false;
        }
        return cola_local(&fin[digitos..]);
    } else {
        return false;
    };
    cola_local(resto)
}

/// `(:\d+)?(/|$)` después del host.
fn cola_local(r: &str) -> bool {
    let r = match r.strip_prefix(':') {
        Some(p) => {
            let n = p.bytes().take_while(u8::is_ascii_digit).count();
            if n == 0 {
                return false;
            }
            &p[n..]
        }
        None => r,
    };
    r.is_empty() || r.starts_with('/')
}

fn tiene_esquema(t: &str) -> bool {
    let Some(i) = t.find(':') else { return false };
    let e = t[..i].as_bytes();
    !e.is_empty() && e[0].is_ascii_alphabetic() && e.iter().all(|c| c.is_ascii_alphanumeric() || b"+.-".contains(c))
}

/// `^[^/:\s]+:\d+(/|$)`: «host:puerto» sin esquema.
fn host_puerto(t: &str) -> bool {
    let Some(i) = t.find(':') else { return false };
    let host = &t[..i];
    !host.is_empty() && !host.chars().any(|c| c == '/' || c.is_whitespace()) && cola_local(&t[i..]) && t[i..].len() > 1
}

fn codificar(t: &str) -> String {
    let mut s = String::with_capacity(t.len());
    for b in t.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            s.push(b as char);
        } else {
            s.push_str(&format!("%{b:02X}"));
        }
    }
    s
}

fn busqueda(t: &str) -> Option<String> {
    validar_url(&format!("https://www.google.com/search?q={}", codificar(t))).ok()
}

/// Lo que Ando escribe en la barra: completa el esquema; lo que no es una dirección (tiene espacios,
/// o no tiene punto y no es local) se busca en Google. Otro esquema que no sea http/https se rechaza.
pub fn completar_url(texto: &str) -> Option<String> {
    let t = texto.trim();
    if t.is_empty() {
        return None;
    }
    let local = local_escrito(t);
    let con_esquema = tiene_esquema(t) && !local && !host_puerto(t);
    let minus = t.to_ascii_lowercase();
    if con_esquema && !(minus.starts_with("http:") || minus.starts_with("https:")) {
        return None;
    }
    if t.chars().any(char::is_whitespace) {
        return busqueda(t);
    }
    let url = if con_esquema { t.to_string() } else { format!("{}://{t}", if local { "http" } else { "https" }) };
    let u = Url::parse(&url).ok()?;
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
        return None;
    }
    let host = u.host_str().unwrap_or("");
    if host.is_empty() {
        return None;
    }
    if !con_esquema && !local && !host.contains('.') {
        return busqueda(t);
    }
    validar_url(&url).ok()
}

/// Dirección que puede cargar el Navegador: http/https, sin usuario ni clave, sin caracteres de control.
pub fn validar_url(url: &str) -> Result<String, &'static str> {
    if url.is_empty() || url.len() > URL_MAX || url.chars().any(char::is_control) {
        return Err(ERR_INVALIDO);
    }
    let u = Url::parse(url).map_err(|_| ERR_INVALIDO)?;
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
        return Err(ERR_INVALIDO);
    }
    if u.host_str().is_none_or(str::is_empty) {
        return Err(ERR_INVALIDO);
    }
    Ok(url.to_string())
}

/// Página de los túneles: http/https en localhost, 127.0.0.1 o [::1], sin credenciales.
pub fn es_local(url: &str) -> bool {
    let Ok(u) = Url::parse(url) else { return false };
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
        return false;
    }
    match u.host() {
        Some(Host::Domain(d)) => d.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip == Ipv4Addr::LOCALHOST,
        Some(Host::Ipv6(ip)) => ip == Ipv6Addr::LOCALHOST,
        None => false,
    }
}

/// `ir` se acepta desde una página local o desde la ventana recién abierta (about:blank).
pub fn puede_ir_desde(actual: &str) -> bool {
    actual == "about:blank" || es_local(actual)
}

pub fn puede_manejar(actual: &str) -> bool {
    es_local(actual)
}

/// `atras`: la página actual y la entrada a la que se vuelve tienen que ser locales (sin entrada, no se mueve).
pub fn puede_atras(actual: &str, destino: Option<&str>) -> bool {
    puede_manejar(actual) && destino.is_none_or(es_local)
}

/// Solo cambia el `#fragmento`: WebView2 no avisa fin de carga, así que no se espera.
pub fn mismo_documento(actual: &str, destino: &str) -> bool {
    let (Ok(mut a), Ok(mut d)) = (Url::parse(actual), Url::parse(destino)) else { return false };
    if a.fragment() == d.fragment() {
        return false;
    }
    a.set_fragment(None);
    d.set_fragment(None);
    a == d
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completar_como_la_barra_vieja() {
        assert_eq!(completar_url("localhost:8080/ofertas").as_deref(), Some("http://localhost:8080/ofertas"));
        assert_eq!(completar_url("127.0.0.1:3000").as_deref(), Some("http://127.0.0.1:3000"));
        assert_eq!(completar_url(" claude.ai ").as_deref(), Some("https://claude.ai"));
        assert_eq!(completar_url("hola mundo").as_deref(), Some("https://www.google.com/search?q=hola%20mundo"));
        assert_eq!(completar_url("gatitos").as_deref(), Some("https://www.google.com/search?q=gatitos"));
        for malo in ["", "   ", "chrome://settings", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,hola", "javascript:alert(1) hola"] {
            assert_eq!(completar_url(malo), None, "{malo}");
        }
    }

    #[test]
    fn validar_rechaza_credenciales_y_esquemas() {
        assert!(validar_url("http://u:p@localhost/").is_err());
        assert!(validar_url("ftp://x.com/").is_err());
        assert!(validar_url(&format!("http://x.com/{}", "a".repeat(URL_MAX))).is_err());
        assert!(validar_url("http://x.com/\u{7}").is_err());
        assert_eq!(validar_url("https://x.com/a?b").unwrap(), "https://x.com/a?b");
    }

    #[test]
    fn local_solo_los_tres_hosts() {
        for si in ["http://localhost:8080/", "https://127.0.0.1/", "http://[::1]:3000/x", "http://LOCALHOST/"] {
            assert!(es_local(si), "{si}");
        }
        for no in ["http://localhost.evil.com/", "http://10.0.0.5/", "http://x.localhost/", "about:blank", "file:///c:/", "http://u:p@localhost/"] {
            assert!(!es_local(no), "{no}");
        }
    }

    #[test]
    fn puede_manejar_rechaza_externa() {
        assert!(!puede_manejar("https://accounts.google.com/"));
        assert!(puede_ir_desde("about:blank"));
        assert!(!puede_manejar("about:blank"));
    }

    #[test]
    fn atras_solo_hacia_una_entrada_local() {
        assert!(puede_atras("http://localhost:8080/b", Some("http://localhost:8080/a")));
        assert!(!puede_atras("http://localhost:8080/b", Some("https://example.com/")));
        assert!(!puede_atras("https://example.com/", Some("http://localhost:8080/a")));
        assert!(puede_atras("http://localhost:8080/b", None));
    }

    #[test]
    fn mismo_documento_ignora_el_fragmento() {
        assert!(mismo_documento("http://localhost:1/a#x", "http://localhost:1/a#y"));
        assert!(mismo_documento("http://localhost:1/a", "http://localhost:1/a#y"));
        assert!(!mismo_documento("http://localhost:1/a", "http://localhost:1/a"));
        assert!(!mismo_documento("http://localhost:1/a#x", "http://localhost:1/b#x"));
    }
}
