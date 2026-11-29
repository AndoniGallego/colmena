//! Globito con la cantidad de sesiones que esperan, dibujado sobre el ícono de la bandeja (RGBA).

/// Tope que se muestra: de 10 en adelante se dibuja "9+".
pub const TOPE_VISIBLE: u32 = 9;
/// Color miel de Colmena (`--miel`) y el tinte oscuro de sus letras (`--accent-ink`).
const FONDO: [u8; 4] = [0xf2, 0xb3, 0x3d, 0xff];
const TINTA: [u8; 4] = [0x12, 0x16, 0x0a, 0xff];

const ANCHO_GLIFO: usize = 3;
const ALTO_GLIFO: usize = 5;

/// Fuente 3x5, una fila por entrada (3 bits; el más alto es la columna izquierda).
const fn glifo(c: char) -> [u8; ALTO_GLIFO] {
    match c {
        '0' => [0b111, 0b101, 0b101, 0b101, 0b111],
        '1' => [0b010, 0b110, 0b010, 0b010, 0b111],
        '2' => [0b111, 0b001, 0b111, 0b100, 0b111],
        '3' => [0b111, 0b001, 0b111, 0b001, 0b111],
        '4' => [0b101, 0b101, 0b111, 0b001, 0b001],
        '5' => [0b111, 0b100, 0b111, 0b001, 0b111],
        '6' => [0b111, 0b100, 0b111, 0b101, 0b111],
        '7' => [0b111, 0b001, 0b010, 0b010, 0b010],
        '8' => [0b111, 0b101, 0b111, 0b101, 0b111],
        '9' => [0b111, 0b101, 0b111, 0b001, 0b111],
        '+' => [0b000, 0b010, 0b111, 0b010, 0b000],
        _ => [0; ALTO_GLIFO],
    }
}

/// "3" para 1..=9, "9+" para más; `None` con 0.
pub fn texto_contador(n: u32) -> Option<String> {
    match n {
        0 => None,
        1..=TOPE_VISIBLE => Some(n.to_string()),
        _ => Some(format!("{TOPE_VISIBLE}+")),
    }
}

fn pintar(rgba: &mut [u8], ancho: usize, x: usize, y: usize, color: [u8; 4]) {
    let i = (y * ancho + x) * 4;
    rgba[i..i + 4].copy_from_slice(&color);
}

fn diametro_de(lado: usize) -> usize {
    (lado * 58).div_ceil(100).max(7)
}

/// Devuelve el ícono con un círculo miel abajo a la derecha (~58 % del lado) y el número adentro.
/// Con `n == 0`, o si el buffer no coincide con el tamaño, devuelve el ícono tal cual.
pub fn con_globito(base: &[u8], ancho: u32, alto: u32, n: u32) -> Vec<u8> {
    let mut out = base.to_vec();
    let (w, h) = (ancho as usize, alto as usize);
    let Some(texto) = texto_contador(n) else { return out };
    if w == 0 || h == 0 || base.len() != w * h * 4 {
        return out;
    }
    let diametro = diametro_de(w.min(h)).min(w).min(h);
    let (x0, y0) = (w - diametro, h - diametro);
    let radio = diametro as f64 / 2.0;
    let (cx, cy) = (x0 as f64 + radio, y0 as f64 + radio);
    for y in y0..h {
        for x in x0..w {
            let (dx, dy) = (x as f64 + 0.5 - cx, y as f64 + 0.5 - cy);
            if dx * dx + dy * dy <= radio * radio {
                pintar(&mut out, w, x, y, FONDO);
            }
        }
    }

    let glifos: Vec<[u8; ALTO_GLIFO]> = texto.chars().map(glifo).collect();
    let columnas = glifos.len() * ANCHO_GLIFO + (glifos.len() - 1);
    // Escala entera más grande que entra en el cuadrado inscrito del círculo (~0,72 del diámetro).
    let util = (diametro as f64 * 0.72) as usize;
    let escala = (util / columnas).min(util / ALTO_GLIFO).max(1);
    let (tw, th) = (columnas * escala, ALTO_GLIFO * escala);
    let tx = x0 + diametro.saturating_sub(tw) / 2;
    let ty = y0 + diametro.saturating_sub(th) / 2;
    for (g, filas) in glifos.iter().enumerate() {
        for (fy, fila) in filas.iter().enumerate() {
            for fx in 0..ANCHO_GLIFO {
                if (fila >> (ANCHO_GLIFO - 1 - fx)) & 1 == 0 {
                    continue;
                }
                let px = tx + (g * (ANCHO_GLIFO + 1) + fx) * escala;
                let py = ty + fy * escala;
                for sy in 0..escala {
                    for sx in 0..escala {
                        if px + sx < w && py + sy < h {
                            pintar(&mut out, w, px + sx, py + sy, TINTA);
                        }
                    }
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base(lado: u32) -> Vec<u8> {
        (0..lado * lado).flat_map(|_| [10u8, 20, 30, 255]).collect()
    }

    fn cambiados(a: &[u8], b: &[u8], lado: usize) -> Vec<(usize, usize)> {
        (0..lado * lado)
            .filter(|i| a[i * 4..i * 4 + 4] != b[i * 4..i * 4 + 4])
            .map(|i| (i % lado, i / lado))
            .collect()
    }

    #[test]
    fn con_cero_devuelve_el_icono_igual() {
        assert_eq!(con_globito(&base(32), 32, 32, 0), base(32));
    }

    #[test]
    fn con_tres_solo_cambia_la_esquina_de_abajo_a_la_derecha() {
        for lado in [16usize, 32] {
            let b = base(lado as u32);
            let out = con_globito(&b, lado as u32, lado as u32, 3);
            let c = cambiados(&b, &out, lado);
            assert!(!c.is_empty());
            let desde = lado - diametro_de(lado);
            assert!(c.iter().all(|&(x, y)| x >= desde && y >= desde), "lado {lado}");
            assert!(out.chunks(4).any(|p| p == FONDO));
            assert!(out.chunks(4).any(|p| p == TINTA));
        }
    }

    #[test]
    fn el_numero_cambia_el_dibujo() {
        let b = base(32);
        assert_ne!(con_globito(&b, 32, 32, 1), con_globito(&b, 32, 32, 2));
    }

    #[test]
    fn doce_dibuja_nueve_mas() {
        assert_eq!(texto_contador(12).as_deref(), Some("9+"));
        assert_eq!(texto_contador(10).as_deref(), Some("9+"));
        assert_eq!(texto_contador(9).as_deref(), Some("9"));
        assert_eq!(texto_contador(0), None);
        for lado in [16u32, 32] {
            let b = base(lado);
            let doce = con_globito(&b, lado, lado, 12);
            assert_eq!(doce, con_globito(&b, lado, lado, 10));
            assert_eq!(doce, con_globito(&b, lado, lado, 99));
            assert_ne!(doce, con_globito(&b, lado, lado, 9));
            assert_ne!(doce, b);
        }
    }

    #[test]
    fn un_buffer_que_no_coincide_se_devuelve_igual() {
        let b = vec![1u8; 10];
        assert_eq!(con_globito(&b, 32, 32, 3), b);
    }

    #[test]
    fn iconos_no_cuadrados_no_se_salen() {
        let b: Vec<u8> = (0..40 * 20).flat_map(|_| [0u8, 0, 0, 255]).collect();
        assert_eq!(con_globito(&b, 40, 20, 7).len(), b.len());
    }
}
