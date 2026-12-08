"""Textos del servidor en el idioma de la pantalla.

El código sigue escribiendo en castellano; el catálogo (idiomas/en) dice cómo sale cada texto en inglés.
Una entrada puede tener marcadores (`{n}`) que toman lo que haya en ese lugar del texto real, y lo que
toman se traduce también si es otro texto del catálogo. Lo que no está en el catálogo sale en castellano.
"""
import json
import re
from urllib.parse import parse_qs

IDIOMAS = ("es", "en")
CABECERA = b"x-colmena-idioma"
_MARCADOR = re.compile(r"\{([a-zA-Z_][a-zA-Z0-9_]*)\}")
_MIN_TEXTO_PROPIO = 4
_PROFUNDIDAD = 3


def _marcadores(t: str) -> list[str]:
    return _MARCADOR.findall(t)


class Catalogo:
    def __init__(self, textos: dict[str, str]):
        self._exactos: dict[str, str] = {}
        plantillas = []
        for es, en in textos.items():
            if not es or not en:
                raise ValueError(f"entrada vacía: {es!r}")
            m_es, m_en = _marcadores(es), _marcadores(en)
            if sorted(m_es) != sorted(m_en) or len(set(m_es)) != len(m_es):
                raise ValueError(f"marcadores distintos en {es!r}")
            if not m_es:
                self._exactos[es] = en
                continue
            propio = _MARCADOR.sub("", es)
            if len(propio.strip()) < _MIN_TEXTO_PROPIO:
                raise ValueError(f"plantilla sin texto propio: {es!r}")
            partes = _MARCADOR.split(es)
            patron = "".join(re.escape(p) if i % 2 == 0 else f"(?P<{p}>.*?)" for i, p in enumerate(partes))
            plantillas.append((len(propio), re.compile(f"^{patron}$", re.DOTALL), en))
        # Las de más texto propio primero: son las más específicas.
        self._plantillas = [(r, en) for _, r, en in sorted(plantillas, key=lambda x: -x[0])]

    def __contains__(self, texto: str) -> bool:
        return texto in self._exactos

    def traducir(self, texto: str, idioma: str, _nivel: int = 0) -> str:
        if idioma != "en" or not isinstance(texto, str) or not texto:
            return texto
        if texto in self._exactos:
            return self._exactos[texto]
        if _nivel >= _PROFUNDIDAD:
            return texto
        for patron, en in self._plantillas:
            m = patron.match(texto)
            if not m:
                continue
            valores = {k: self.traducir(v, idioma, _nivel + 1) for k, v in m.groupdict().items()}
            return _MARCADOR.sub(lambda x: valores[x.group(1)], en)
        return texto


def _cargar() -> Catalogo:
    from .en import TEXTOS
    return Catalogo(TEXTOS)


CATALOGO = _cargar()


def traducir(texto: str, idioma: str) -> str:
    return CATALOGO.traducir(texto, idioma)


def normalizar(valor) -> str:
    v = valor.decode("latin-1") if isinstance(valor, bytes) else valor
    v = (v or "").strip().lower()
    return v if v in IDIOMAS else "es"


def idioma_de_scope(scope) -> str:
    for k, v in scope.get("headers") or ():
        if k.lower() == CABECERA:
            return normalizar(v)
    qs = parse_qs((scope.get("query_string") or b"").decode("latin-1"))
    return normalizar((qs.get("idioma") or [""])[0])


def idioma_de(request) -> str:
    """El idioma de un pedido de FastAPI (cabecera, o ?idioma= en SSE y websockets)."""
    return idioma_de_scope(request.scope)


CAMPOS_PANTALLA = ("aviso", "error", "motivo", "paso", "detalle", "descripcion")
_SEPARADOR = " · "


def _traducir_texto(cat: Catalogo, texto: str, idioma: str) -> str:
    en = cat.traducir(texto, idioma)
    if en != texto or _SEPARADOR not in texto:
        return en
    return _SEPARADOR.join(cat.traducir(p, idioma) for p in texto.split(_SEPARADOR))


def traducir_campos(dato, idioma: str, campos=CAMPOS_PANTALLA, catalogo: Catalogo | None = None):
    """Copia de `dato` con esos campos (a cualquier profundidad) en el idioma de la pantalla; el castellano
    queda en `<campo>_original` para que la pantalla pueda seguir comparando. En castellano devuelve `dato`."""
    if idioma != "en":
        return dato
    cat = catalogo or CATALOGO
    if isinstance(dato, list):
        return [traducir_campos(x, idioma, campos, cat) for x in dato]
    if not isinstance(dato, dict):
        return dato
    out = {}
    for k, v in dato.items():
        if k in campos and isinstance(v, str):
            en = _traducir_texto(cat, v, idioma)
            out[k] = en
            if en != v:
                out[f"{k}_original"] = v
        else:
            out[k] = traducir_campos(v, idioma, campos, cat)
    return out


def _traducir_cuerpo(datos, cat: Catalogo, idioma: str):
    if not isinstance(datos, dict):
        return datos
    d = dict(datos)
    detalle = d.get("detail")
    if isinstance(detalle, str):
        en = cat.traducir(detalle, idioma)
        if en != detalle:
            d["detail"], d["detail_original"] = en, detalle
    elif isinstance(detalle, dict) and isinstance(detalle.get("mensaje"), str):
        d["detail"] = {**detalle, "mensaje": cat.traducir(detalle["mensaje"], idioma)}
    if isinstance(d.get("error"), str):
        d["error"] = cat.traducir(d["error"], idioma)
    if isinstance(d.get("bloqueantes"), list):
        d["bloqueantes"] = [_traducir_motivo(b, cat, idioma) for b in d["bloqueantes"]]
    return d


def _traducir_motivo(b, cat: Catalogo, idioma: str):
    if not isinstance(b, dict) or not isinstance(b.get("motivo"), str):
        return b
    en = cat.traducir(b["motivo"], idioma)
    return b if en == b["motivo"] else {**b, "motivo": en, "motivo_original": b["motivo"]}


class TraducirErroresMiddleware:
    """Traduce los errores JSON de la API cuando la pantalla pide inglés. El original va en `*_original`,
    para que la pantalla pueda seguir comparando contra el castellano."""

    def __init__(self, app, catalogo: Catalogo | None = None):
        self.app = app
        self.catalogo = catalogo

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or idioma_de_scope(scope) == "es":
            await self.app(scope, receive, send)
            return
        idioma = idioma_de_scope(scope)
        cat = self.catalogo or CATALOGO
        inicio = None
        partes: list[bytes] = []

        async def enviar(message):
            nonlocal inicio
            if message["type"] == "http.response.start":
                headers = {k.lower(): v for k, v in message.get("headers", [])}
                es_json = headers.get(b"content-type", b"").startswith(b"application/json")
                sin_comprimir = b"content-encoding" not in headers
                if (message["status"] >= 400 or 200 <= message["status"] < 300) and es_json and sin_comprimir:
                    inicio = message
                    return
                await send(message)
                return
            if inicio is None or message["type"] != "http.response.body":
                await send(message)
                return
            partes.append(message.get("body", b""))
            if message.get("more_body"):
                return
            cuerpo = b"".join(partes)
            try:
                datos = json.loads(cuerpo)
                datos = _traducir_cuerpo(datos, cat, idioma) if inicio["status"] >= 400 else traducir_campos(datos, idioma, catalogo=cat)
                cuerpo = json.dumps(datos, ensure_ascii=False).encode()
            except ValueError:
                pass
            headers = [(k, v) for k, v in inicio.get("headers", []) if k.lower() != b"content-length"]
            headers.append((b"content-length", str(len(cuerpo)).encode()))
            await send({**inicio, "headers": headers})
            await send({"type": "http.response.body", "body": cuerpo})

        await self.app(scope, receive, enviar)
