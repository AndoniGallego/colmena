"""Vigilar los pipelines de las sesiones. Solo lee GitLab (GET): nunca crea, reintenta, cancela ni mergea.

Un `git push` o `glab mr create` de una sesión marca su MR como vigilado. Mientras haya vigilados (como mucho 3), el
bucle de `MrsService` espera 60 s en vez de 150/600 s y en esas vueltas pide solo esos MRs, con un tope de 45 min por
pipeline. Cuando el pipeline termina avisa a los oyentes (los despertadores `pipeline_termina`); si falló, pide un
refresco completo: la novedad del MR (y su envío a la sesión) la arma `MrsService._eventos`.

No es polling de las sesiones: es el temporizador del backend que ya consultaba GitLab, acortado y con topes.
"""
import logging
import re
import time
from typing import Awaitable, Callable, Optional

from .mrs import GitlabError, _pipeline, parse_ref

log = logging.getLogger(__name__)

INTERVALO_RAPIDO = 60.0
TOPE_RAPIDO = 45 * 60.0
MAX_VIGILADOS = 3
PENDIENTE_TTL = 180.0
TERMINADOS = ("ok", "fallo", "cancelado")
_PUSH_RE = re.compile(r"^\s*(?:git(?:\s+-[Cc]\s+\S+)*\s+push|glab\s+mr\s+create)(?:\s|$)")
_SEGMENTOS_RE = re.compile(r"&&|\|\||;")


def es_comando_de_push(comando) -> bool:
    """Reconoce el comando al principio de cualquier tramo (`cd repo && git push`); no se guarda ni se manda."""
    return isinstance(comando, str) and any(_PUSH_RE.match(s) for s in _SEGMENTOS_RE.split(comando))


class VigilanciaPipelines:
    def __init__(self, mrs, *, al_terminar: Optional[Callable[[str, str], Awaitable]] = None,
                 clock: Callable[[], float] = time.monotonic):
        self.mrs = mrs
        self.al_terminar = al_terminar
        self.clock = clock
        self._vigilados: dict[str, dict] = {}
        self._pendientes: dict[str, float] = {}
        mrs.vigilancia = self
        est = mrs.estado
        est.setdefault("vigilar", True)
        est.setdefault("mandados", {})

    # ---------- ajustes ----------
    @property
    def activo(self) -> bool:
        return self.mrs.estado.get("vigilar") is not False

    def poner_activo(self, activo: bool) -> None:
        self.mrs.estado["vigilar"] = bool(activo)
        if not activo:
            self._vigilados.clear()
            self._pendientes.clear()
        self.mrs._save()
        self.mrs._notificar()

    def vigilados(self) -> list[str]:
        return list(self._vigilados)

    # ---------- marcar y cadencia ----------
    def vigilar_sesion(self, session_id: str) -> bool:
        """Un `git push`/`glab mr create` de esa sesión: refresca ya y, cuando aparece su MR, lo vigila."""
        if not self.activo or not isinstance(session_id, str) or not session_id:
            return False
        self._pendientes[session_id] = self.clock()
        try:
            self.mrs.refresh_soon()
        except RuntimeError:
            pass
        if self.mrs._wake is not None:
            self.mrs._wake.set()
        return True

    def _vencer(self) -> None:
        ahora = self.clock()
        for ref, v in list(self._vigilados.items()):
            if ahora - v["desde"] > TOPE_RAPIDO:
                del self._vigilados[ref]
        for sid, desde in list(self._pendientes.items()):
            if ahora - desde > PENDIENTE_TTL:
                del self._pendientes[sid]

    def rapido(self) -> bool:
        self._vencer()
        return self.activo and bool(self._vigilados or self._pendientes)

    def intervalo(self, normal: float) -> float:
        return min(INTERVALO_RAPIDO, normal) if self.rapido() else normal

    def _marcar(self, ref: str, sid: str, item: dict) -> None:
        pipe = item["pipeline"]
        if ref not in self._vigilados and len(self._vigilados) >= MAX_VIGILADOS:
            viejo = min(self._vigilados, key=lambda r: self._vigilados[r]["desde"])
            del self._vigilados[viejo]
        self._vigilados.pop(ref, None)
        self._vigilados[ref] = {"sid": sid, "desde": self.clock(), "base": pipe["id"],
                                "corriendo": pipe["id"] if pipe["estado"] == "corriendo" else 0}

    # ---------- después de cada consulta ----------
    async def tras_refresh(self) -> None:
        if not self.activo:
            return
        sesiones = await self.mrs.sesiones()
        por_ref = {i["ref"]: i for i in self.mrs.items}
        for sid in list(self._pendientes):
            ref = sesiones.get(sid)
            if ref in por_ref:
                self._marcar(ref, sid, por_ref[ref])
                del self._pendientes[sid]
        await self._revisar(por_ref)

    async def vuelta_rapida(self) -> None:
        """Solo los MRs vigilados, una llamada por MR (sin aprobaciones ni hilos). Con una sesión que empujó y
        todavía no tiene MR a la vista, hace falta la lista: refresco completo."""
        self._vencer()
        if not self.activo:
            return
        if self._pendientes:
            await self.mrs.refresh()
            return
        for ref in list(self._vigilados):
            pid, iid = parse_ref(ref)
            try:
                mr = await self.mrs.gitlab.get(f"projects/{pid}/merge_requests/{iid}")
            except GitlabError as exc:
                log.info("vigilancia %s: %s", ref, exc.detail)
                continue
            item = self.mrs.item(pid, iid)
            if item is not None and isinstance(mr, dict):
                item["pipeline"] = _pipeline(mr.get("head_pipeline"), self.mrs.gitlab.url_prefix)
        estados = await self._revisar({i["ref"]: i for i in self.mrs.items})
        self.mrs._notificar()
        if "fallo" in estados:
            self.mrs.refresh_soon()

    async def _revisar(self, por_ref: dict) -> list[str]:
        """Saca de la vigilancia los MRs cuyo pipeline terminó y avisa a los oyentes. Devuelve los estados finales."""
        terminados: list[tuple] = []
        for ref, v in list(self._vigilados.items()):
            item = por_ref.get(ref)
            if item is None or self.clock() - v["desde"] > TOPE_RAPIDO:
                del self._vigilados[ref]
                continue
            pipe = item["pipeline"]
            if pipe["estado"] == "corriendo":
                v["corriendo"] = pipe["id"]
                continue
            nuevo = pipe["id"] == v["corriendo"] or pipe["id"] != v["base"]
            if pipe["id"] and pipe["estado"] in TERMINADOS and nuevo:
                del self._vigilados[ref]
                terminados.append((ref, pipe["estado"]))
        for ref, estado in terminados:
            if self.al_terminar is not None:
                try:
                    await self.al_terminar(ref, estado)
                except Exception as exc:
                    log.warning("aviso de fin de pipeline falló: %s", type(exc).__name__)
        return [estado for _r, estado in terminados]
