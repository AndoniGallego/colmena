# Navegador de Colmena y entornos locales

<!-- propósito: Las sesiones miran y prueban páginas en el Navegador de Colmena de tu PC; el Chrome de la notebook queda de respaldo. -->

Los entornos corren en la notebook (127.0.0.1); desde la PC de Ando no llegan sin túnel.

- Con Ando en la PC: `orquestador navegador` (primero `estado`). Si no está abierto, que use Entornos → Navegador del entorno, que arma el túnel. Para verlo en su propio navegador, el botón Conectar.
- `captura` da la ruta de un PNG: abrilo con Read.
- Manejá solo localhost y 127.0.0.1. Nunca escribas en campos de contraseña.
- `frenado`: Ando lo paró. No sigas: preguntale.
- Sin PC o con `sin_pc`, el Chrome de la notebook. Antes de cualquier herramienta claude-in-chrome, cargá la skill `chrome-colmena`; nunca el navegador de Windows.
- Por Tailscale el SSH está cerrado a propósito: no lo propongas.
- Nunca propongas abrir puertos a la red, `tailscale funnel` ni tocar la configuración de SSH.
