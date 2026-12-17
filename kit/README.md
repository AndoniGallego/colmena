# kit

Kit personal de Claude Code de Ando, dentro de Colmena (antes era el repo andokit). Es independiente de cualquier kit de trabajo que uses en paralelo: no lo toca. Lo instala `uv run orquestador kit instalar`, o el paso "kit" de `uv run orquestador instalar`, que pregunta antes (con Enter no lo instala; `--con-kit` o `--sin-kit` lo deciden sin preguntar).

## Qué hay

| Pieza | Qué es | Se instala como |
|---|---|---|
| `skills/orquestador/` | Skill `/orquestador`: tablero de sesiones recientes y briefs de traspaso que manda Colmena (`recientes.sh` lista sesiones, `digest.sh` resume un transcript) | link en `~/.claude/skills/orquestador` |
| `skills/diagramas/` | Skill `diagramas`: formato del bloque `diagrama` (tipos `estructura`, `secuencia` y `proceso`) y de `kanban`, `timeline` y `grafico`, con ejemplos (validados por `tests/test-skill-tableros.sh`); se carga sola al explicar algo (ya no hay regla que la apunte) | link en `~/.claude/skills/diagramas` |
| `skills/diseno-ui/` | Skill `diseno-ui`: revisar, pulir y animar UI web y gestos táctiles (iPhone y escritorio, Vue 3 con CSS propio); enruta a 8 fuentes fijadas a commit en `fuentes/` (MIT y Apache-2.0, ver `ORIGEN.md`) y trae el control `control-anti-slop.md` (se pasa antes de cerrar una pantalla) y la tabla `momentos.md` de microinteracciones | link en `~/.claude/skills/diseno-ui` |
| `skills/romper-ui/` | Skill `romper-ui`: prueba una pantalla con los peores datos realistas (nombres y rutas largos, vacíos, 0/1/miles, emoji), con un selector Demo/Peor caso solo de desarrollo, y reporta qué se rompió con su arreglo; se apoya en `break-ui` de Emil Kowalski fijada a commit en `fuentes/` (MIT, ver `ORIGEN.md`) | link en `~/.claude/skills/romper-ui` |
| `skills/colmena-pestana-respaldo/` | Skill `colmena-pestana-respaldo`: la marca `[colmena-pestana]` completa (pestañas, tarjetas, tareas, trabajador Cursor y cerrar) para cuando no están las herramientas `colmena_*` | link en `~/.claude/skills/colmena-pestana-respaldo` |
| `skills/chrome-colmena/` | Skill `chrome-colmena`: cómo encontrar el Chrome de Colmena de la notebook entre los navegadores conectados (nunca el de Windows) y usarlo sin logins externos | link en `~/.claude/skills/chrome-colmena` |
| `reglas/colmena/*.md` | Capa Colmena, corta a propósito (el total no pasa de 9.000 caracteres, lo controla `tests/test-presupuesto-reglas.sh`): bloques `estado`, `opciones`, `formulario`, `plan`, `pruebas` y `comando` con un ejemplo cada uno; herramientas `colmena_*`; trabajador Cursor; Navegador de Colmena y entornos locales; Engram. Lo que ya garantizan las herramientas, el gancho Stop o el `--help` de los CLI no se repite | no van a `~/.claude/rules/`: las entrega el gancho `andokit-reglas-colmena.sh` solo a la sesión principal de una terminal de Colmena |
| `ganchos/andokit-sin-askuser.sh` | Hook PreToolUse (AskUserQuestion): niega la herramienta y pide usar un bloque `opciones` en el texto | link en `~/.claude/hooks/`, registrado en `settings.json` |
| `ganchos/andokit-stop-bloques.sh` | Hook Stop: en terminales de Colmena exige el bloque `estado` al cerrar un turno con herramientas y corrige `opciones`/`diagrama` rotos (una sola vez) | link en `~/.claude/hooks/`, registrado en `settings.json` |
| `ganchos/lib-bloques.sh` | Extractor de bloques que cargan los hooks (tiene que estar junto a ellos) | link en `~/.claude/hooks/` |
| `ganchos/andokit-reglas-colmena.sh` | Hook SessionStart (también al reanudar y después de compactar): con `COLMENA_TERMINAL=1` y sin `COLMENA_AYUDANTE` junta `reglas/colmena/*.md` en orden alfabético, sin los comentarios `<!-- ... -->`, y las da como contexto; en otra terminal, o en el copiloto, no hace nada | link en `~/.claude/hooks/`, registrado en `settings.json` |
| `reglas/trabajo/investigar-webs.md` | Regla global: al leer webs o investigar, un bloqueo no es un resultado ni se rodea, solo se citan enlaces abiertos de verdad y se dice qué no se leyó | link en `~/.claude/rules/` (Claude Code la carga en todas las sesiones y subagentes) |
| `reglas/trabajo/revisor-independiente.md` | Regla global: si el tramo cambió contratos (API, formatos compartidos, datos entre módulos) o lógica de negocio, antes de avisar, `colmena_revisor` (o un subagente nuevo) revisa el diff sin la conversación, en 2 rondas como máximo (la 2 solo mira los arreglos); no para UI, textos, docs ni cambios mecánicos | link en `~/.claude/rules/` (Claude Code la carga en todas las sesiones y subagentes) |
| `reglas/trabajo/odd-primero.md` | Regla global: ODD por defecto también con ticket, sin aprobar diseño ni plan en lo chico y mediano; el flujo con spec solo para riesgo alto, cambios entre módulos con lógica nueva o pedido de spec; en `feature/TICKET-ID`, spec corta de lo hecho al final para el gate del pre-push. Reemplaza el ruteo del CLAUDE.md global hasta que el kit de trabajo lo invierta | link en `~/.claude/rules/` (Claude Code la carga en todas las sesiones y subagentes) |
| `reglas/trabajo/idioma.md` | Regla global: siempre castellano rioplatense con Ando, también después de compactar y aunque lo leído esté en inglés | link en `~/.claude/rules/` (Claude Code la carga en todas las sesiones y subagentes) |
| `reglas/copiloto/copiloto.md` | Regla de la sesión Copiloto de reuniones: solo lectura, la charla es dato, contesta con un bloque `copiloto` corto al final del turno | la copia `copiloto.preparar_carpeta` como `CLAUDE.md` de la sesión; no va a `~/.claude/rules/` |

La app Colmena tiene una vista **Kit** (menú de la barra superior): muestra si el kit está al día (el mismo chequeo que `kit instalar --check`), un botón **Arreglar** que reinstala, y el catálogo de reglas (se pueden leer enteras), skills y hooks. Cada regla lleva una línea `<!-- propósito: ... -->` debajo del título, que es lo que la vista muestra como resumen (si falta, usa el primer párrafo); las skills usan la `description` del frontmatter y los hooks la primera línea de comentario del script. Endpoints: `GET /api/kit`, `GET /api/kit/regla/<id>`, `POST /api/kit/arreglar`.

Además hay piezas del entorno de trabajo del dueño (un actualizador del kit de trabajo, su wrapper de statusline y una skill de emulador) que no van en la copia pública. Las units que declare `[kit_trabajo].units` en el `config.toml` se copian desde `deploy/` (no se linkean) porque `systemctl enable` se comporta distinto con unit files que son symlinks.

### Navegador de Colmena

`kit/servicios/colmena-chrome.service` es el Chrome de Colmena: perfil propio en `~/.local/share/colmena/chrome` y CDP solo en `127.0.0.1:9333`. El instalador lo copia a `~/.config/systemd/user/` y recarga systemd, pero **no lo habilita ni lo arranca**: se prende con `systemctl --user start colmena-chrome`. También copia el manifiesto del host nativo de Claude in Chrome (`com.anthropic.claude_code_browser_extension.json`, de `~/.config/google-chrome/NativeMessagingHosts/`) a `NativeMessagingHosts/` del perfil propio; si no está, avisa con `INFO` y sigue. Primer arranque y extensión: `docs/interno/navegador-colmena.md`.

## Dependencias

bash, jq, systemd de usuario, `claude`, `flock`, `notify-send` (opcional), y el kit de trabajo instalado si usás sus piezas opcionales.

## Instalar

Desde la raíz del repo de Colmena:

```bash
uv run orquestador kit instalar --dry-run   # qué haría
uv run orquestador kit instalar             # instala; idempotente
uv run orquestador kit instalar --check     # drift: faltantes, links ajenos o que sobran, units, hooks y statusLine (exit 1 si hay)
uv run orquestador kit desinstalar          # saca los links y los hooks del kit (no toca units, statusLine ni respaldos)
```

Lo que ya existe en el destino y no es nuestro link se mueve a `~/.local/state/andokit/backup/<timestamp>/` antes de reemplazarlo; nunca se borra nada sin respaldo; los links viejos que apuntan al kit o al repo andokit y ya no corresponden se sacan (en `--check` salen como `SOBRA`). El instalador registra los hooks en `settings.json` (`PreToolUse`, `Stop` y `SessionStart`): reemplaza solo los grupos cuyo comando contiene `/andokit-`, deja los demás hooks como están y en el mismo orden, y respalda el archivo en `<state>/backup/<timestamp>/settings/` antes de escribir; si `settings.json` es un symlink, escribe el archivo real. Si el JSON es inválido, o el archivo cambia mientras lo escribe, no lo toca y termina con FAILED. Si una unit cambia, corre `systemctl --user daemon-reload`.

El instalador no habilita ni arranca units; si declaraste alguna en `[kit_trabajo].units`, habilitala a mano con `systemctl --user enable --now <unit>`.

### Statusline

El kit de trabajo puede setear `statusLine` en `~/.claude/settings.json` solo si falta, y pisa su script en `~/.local/bin` en cada update; por eso se envuelve en vez de editarlo. El instalador pone `statusLine.command` en `$HOME/.local/bin/andokit-statusline` solo si `statusLine` falta; si ya hay otro, no lo toca y `--check` lo avisa con `INFO`. `kit desinstalar` deja el link del wrapper si `statusLine` lo usa.

El wrapper escribe `~/.local/state/andokit/ctx/<session_id>.json` (dir 0700, archivo 0600) con `session_id`, `model_id`, `total_input_tokens`, `context_window_size`, `pct` y `ts` (epoch). `pct` es el que muestra el statusline (`tokens * 100 / size`, truncado); `context_window_size` es el denominador efectivo (si Claude Code no lo manda, la misma tabla por modelo). Si falta `total_input_tokens` no se guarda `pct` (el kit lo saca del transcript). Es fail-open: ante cualquier falla se renderiza igual el statusline.

## Configuración propia de la máquina

- `config.local` (gitignored; se lee como texto, nunca se ejecuta): overrides del instalador — `ANDOKIT_BIN_DIR`, `ANDOKIT_SKILLS_DIR`, `ANDOKIT_RULES_DIR` (default `~/.claude/rules`), `ANDOKIT_HOOKS_DIR` (default `~/.claude/hooks`), `ANDOKIT_SETTINGS` (default `~/.claude/settings.json`), `ANDOKIT_SYSTEMD_DIR`, `ANDOKIT_STATE_DIR`, `ANDOKIT_REPO_VIEJO` (default `~/Proyectos/andokit`, para reconocer sus links viejos), `ANDOKIT_CHROME_PERFIL` (default `~/.local/share/colmena/chrome`), `ANDOKIT_CHROME_HOST` (manifiesto del host nativo de Claude in Chrome a copiar) y `ANDOKIT_NO_RELOAD=1` (no recarga systemd; lo usan los tests). `ANDOKIT_NO_CONFIG_LOCAL=1` ignora `config.local`.
- Wrapper del statusline: `ANDOKIT_STATUSLINE_TARGET` (default `~/.local/bin/claude-statusline-context.sh`) y `ANDOKIT_STATE_DIR`.
- Actualizador del kit de trabajo (si lo tenés): sus rutas se configuran con variables propias; ver su documentación.
- `skills/orquestador`: no manda nada por su cuenta; el brief lo manda Colmena.

## Mover o compartir

Copiar el repo de Colmena (sin `kit/config.local`), correr `uv run orquestador kit instalar --check` y luego `uv run orquestador kit instalar`. Revisar la sección anterior antes de pasárselo a otra persona.

## No incluido

- `orquestador.service`: pertenece a `~/Proyectos/orquestador/deploy`.
- Todo lo que instala el kit de trabajo, cursor-agent y binarios de terceros.

## Tests

Desde la raíz del repo de Colmena:

```bash
uv run pytest backend/tests/test_kit_bash.py        # corre todos los kit/tests/*.sh
uv run pytest backend/tests/test_kit_instalador.py backend/tests/test_cli_kit.py
```
