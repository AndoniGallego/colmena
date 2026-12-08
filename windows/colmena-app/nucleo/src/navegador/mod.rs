//! Lógica del Navegador de la PC que se prueba sin Windows: direcciones, CDP permitido,
//! órdenes de la sesión, lectura de la página, Frenar, consola y captura.

pub mod cdp;
pub mod captura;
pub mod lectura;
pub mod manejo;
pub mod orden;
pub mod url;

pub const ERR_SIN_VENTANA: &str = "sin_ventana";
pub const ERR_FRENADO: &str = "frenado";
pub const ERR_NO_LOCAL: &str = "no_local";
pub const ERR_PASSWORD: &str = "password";
pub const ERR_LECTURA_VIEJA: &str = "lectura_vieja";
pub const ERR_SIN_FOCO: &str = "sin_foco";
pub const ERR_SIN_ELEMENTO: &str = "sin_elemento";
pub const ERR_INVALIDO: &str = "invalido";
pub const ERR_FALLO_PC: &str = "fallo_pc";
