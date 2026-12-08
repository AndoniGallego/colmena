//! Tamaño de la captura que se le devuelve a la sesión: el lado mayor no pasa de LADO_MAX píxeles.

/// Igual a `mostrar.LADO_MAX` del backend.
pub const LADO_MAX: u32 = 1568;

/// Factor de `clip.scale` para que la captura (en píxeles reales, `css · dpr`) no pase de LADO_MAX.
pub fn escala(ancho_css: f64, alto_css: f64, dpr: f64) -> f64 {
    let lado = ancho_css.max(alto_css) * dpr;
    if !lado.is_finite() || lado <= 0.0 {
        return 1.0;
    }
    (LADO_MAX as f64 / lado).min(1.0)
}

/// Píxeles reales por píxel CSS, con la escala de Windows y el zoom del WebView2: `visualViewport`
/// (píxeles del dispositivo) sobre `cssVisualViewport`. Sin esas métricas, la escala de la ventana.
pub fn dpr_efectivo(metricas: &serde_json::Value, dpr_ventana: f64) -> f64 {
    let ancho = |k: &str| metricas.get(k).and_then(|v| v.get("clientWidth")).and_then(serde_json::Value::as_f64);
    match (ancho("visualViewport"), ancho("cssVisualViewport")) {
        (Some(dp), Some(css)) if dp.is_finite() && css.is_finite() && dp > 0.0 && css > 0.0 => dp / css,
        _ => dpr_ventana,
    }
}

/// Píxeles de la captura por píxel CSS de la vista, medido sobre la imagen que salió.
pub fn factor(ancho_img: u32, ancho_css: f64) -> Option<f64> {
    (ancho_img > 0 && ancho_css.is_finite() && ancho_css > 0.0).then(|| ancho_img as f64 / ancho_css)
}

/// Un punto de la captura en coordenadas CSS de la vista (las de `Input.dispatchMouseEvent`).
/// Sin captura previa, el punto va tal cual.
pub fn a_css(x: f64, y: f64, factor: Option<f64>) -> (f64, f64) {
    match factor {
        Some(f) if f.is_finite() && f > 0.0 => (x / f, y / f),
        _ => (x, y),
    }
}

/// Si la captura salió con el lado mayor por encima de LADO_MAX (redondeo o un zoom que no se vio),
/// la escala para repetirla, con un margen; si entra, None.
pub fn reescala(k: f64, lado_real: u32) -> Option<f64> {
    (lado_real > LADO_MAX).then(|| k * LADO_MAX as f64 / lado_real as f64 * 0.98)
}

const FIRMA_PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

/// Ancho, alto y formato leyendo la cabecera (IHDR de PNG o un SOF de JPEG).
pub fn dimensiones(bytes: &[u8]) -> Option<(u32, u32, &'static str)> {
    if bytes.starts_with(FIRMA_PNG) {
        if bytes.len() < 24 || &bytes[12..16] != b"IHDR" {
            return None;
        }
        let ancho = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let alto = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return Some((ancho, alto, "png"));
    }
    if !bytes.starts_with(&[0xFF, 0xD8]) {
        return None;
    }
    let mut i = 2;
    while i + 4 <= bytes.len() {
        if bytes[i] != 0xFF {
            return None;
        }
        let marca = bytes[i + 1];
        if marca == 0xFF {
            i += 1;
            continue;
        }
        if marca == 0x01 || (0xD0..=0xD8).contains(&marca) {
            i += 2;
            continue;
        }
        let largo = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
        let es_sof = (0xC0..=0xCF).contains(&marca) && ![0xC4, 0xC8, 0xCC].contains(&marca);
        if es_sof {
            if i + 9 > bytes.len() {
                return None;
            }
            let alto = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
            let ancho = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
            return Some((ancho, alto, "jpeg"));
        }
        if largo < 2 {
            return None;
        }
        i += 2 + largo;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png_de(ancho: u32, alto: u32) -> Vec<u8> {
        let mut buf = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut buf, ancho, alto);
            enc.set_color(png::ColorType::Rgb);
            let mut w = enc.write_header().unwrap();
            w.write_image_data(&vec![0u8; (ancho * alto * 3) as usize]).unwrap();
        }
        buf
    }

    fn jpeg_de(ancho: u16, alto: u16) -> Vec<u8> {
        let mut buf = Vec::new();
        jpeg_encoder::Encoder::new(&mut buf, 80)
            .encode(&vec![0u8; ancho as usize * alto as usize * 3], ancho, alto, jpeg_encoder::ColorType::Rgb)
            .unwrap();
        buf
    }

    #[test]
    fn escala_respeta_lado_max_con_dpr() {
        assert!((escala(1920.0, 1000.0, 1.5) * 1920.0 * 1.5) <= LADO_MAX as f64 + 0.5);
        assert_eq!(escala(800.0, 600.0, 1.0), 1.0);
        assert_eq!(escala(0.0, 0.0, 1.0), 1.0);
    }

    #[test]
    fn dimensiones_de_png() {
        assert_eq!(dimensiones(&png_de(3, 2)), Some((3, 2, "png")));
        assert_eq!(dimensiones(b"nada"), None);
    }

    #[test]
    fn dimensiones_de_jpeg() {
        assert_eq!(dimensiones(&jpeg_de(17, 9)), Some((17, 9, "jpeg")));
        assert_eq!(dimensiones(&[0xFF, 0xD8, 0xFF]), None);
    }

    fn metricas(css: f64, dp: f64) -> serde_json::Value {
        serde_json::json!({
            "cssVisualViewport": {"clientWidth": css, "clientHeight": 500.0, "pageX": 0.0, "pageY": 300.0},
            "visualViewport": {"clientWidth": dp, "clientHeight": 500.0}
        })
    }

    #[test]
    fn dpr_sale_de_las_metricas_y_cuenta_el_zoom() {
        // Windows al 150 % y zoom del WebView2 al 150 %: 1280 CSS ocupan 2880 píxeles.
        assert!((dpr_efectivo(&metricas(1280.0, 2880.0), 1.5) - 2.25).abs() < 1e-9);
        // Sin la métrica en píxeles del dispositivo, la escala de la ventana.
        assert_eq!(dpr_efectivo(&serde_json::json!({"cssVisualViewport": {"clientWidth": 800.0}}), 1.25), 1.25);
        assert_eq!(dpr_efectivo(&metricas(0.0, 100.0), 2.0), 2.0);
    }

    #[test]
    fn de_la_captura_a_la_pagina() {
        // Captura de 1568 px de una vista de 1920 CSS: el x=1500 de la imagen es el x≈1837 de la página.
        let f = factor(1568, 1920.0).unwrap();
        let (x, y) = a_css(1500.0, 100.0, Some(f));
        assert!((x - 1500.0 * 1920.0 / 1568.0).abs() < 1e-6 && (y - 100.0 * 1920.0 / 1568.0).abs() < 1e-6);
        assert_eq!(a_css(10.0, 20.0, None), (10.0, 20.0));
        assert_eq!(factor(0, 1920.0), None);
        assert_eq!(factor(100, 0.0), None);
    }

    #[test]
    fn si_la_captura_se_pasa_se_achica() {
        assert_eq!(reescala(1.0, 1500), None);
        assert_eq!(reescala(1.0, LADO_MAX), None);
        let k = reescala(0.8, 1920).unwrap();
        assert!(k < 0.8 && (1920.0 * k / 0.8) <= LADO_MAX as f64);
        assert!(reescala(0.8, 1569).unwrap() * 1569.0 / 0.8 <= LADO_MAX as f64);
    }
}
