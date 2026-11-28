"""Vigilar los pipelines de las sesiones. Solo lee GitLab (GET): nunca crea, reintenta, cancela ni mergea.

Un `git push` o `glab mr create` de una sesión marca su MR como vigilado. Mientras haya vigilados (como mucho 3), el
bucle de `MrsService` espera 60 s en vez de 150/600 s y en esas vueltas pide solo esos MRs, con un tope de 45 min por
pipeline. Cuando el pipeline termina avisa a los oyentes (los despertadores `pipeline_termina`); si falló, arma una sola
vez por pipeline la ficha del job que no podía fallar, con la cola del log redactada, para la tarjeta Mandar / No.

No es polling de las sesiones: es el temporizador del backend que ya consultaba GitLab, acortado y con topes.
"""
import logging
import re
import time
from typing import Awaitable, Callable, Optional

from . import envio_sesion
from .mrs import LOG_BYTES, GitlabError, _int, _pipeline, _str, _url, parse_ref
from .redaccion import redactar_basico

log = logging.getLogger(__name__)

INTERVALO_RAPIDO = 60.0
TOPE_RAPIDO = 45 * 60.0
MAX_VIGILADOS = 3
PENDIENTE_TTL = 180.0
LOG_TARJETA_LINEAS = 12
LOG_TARJETA_CHARS = 1500
MAX_FALLOS_AVISADOS = 300
MAX_AUTO = 100
TERMINADOS = ("ok", "fallo", "cancelado")
_PUSH_RE = re.compile(r"^\s*(?:git(?:\s+-[Cc]\s+\S+)*\s+push|glab\s+mr\s+create)(?:\s|$)")
_SEGMENTOS_RE = re.compile(r"&&|\|\||;")
_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def es_comando_de_push(comando) -> bool:
    """Reconoce el comando al principio de cualquier tramo (`cd repo && git push`); no se guarda ni se manda."""
    return isinstance(comando, str) and any(_PUSH_RE.match(s) for s in _SEGMENTOS_RE.split(comando))


def _cola_log(traza: str) -> str:
    lineas = [ln.rstrip() for ln in redactar_basico(_ANSI_RE.sub("", traza or "")).splitlines() if ln.strip()]
    texto = "\n".join(lineas[-LOG_TARJETA_LINEAS:])
    return texto if len(texto) <= LOG_TARJETA_CHARS else "…" + texto[-(LOG_TARJETA_CHARS - 1):]


class VigilanciaPipelines:
    def __init__(self, mrs, *, al_terminar: Optional[Callable[[str, str], Awaitable]] = None,
                 al_fallo: Optional[Callable[[dict], Awaitable]] = None, clock: Callable[[], float] = time.monotonic):
        self.mrs = mrs
        self.al_terminar = al_terminar
        self.al_fallo = al_fallo
        self.clock = clock
        self._vigilados: dict[str, dict] = {}
        self._pendientes: dict[str, float] = {}
        self._vistos_corriendo: dict[int, None] = {}
        self._envios: dict[str, tuple] = {}
        mrs.vigilancia = self
        est = mrs.estado
        est.setdefault("vigilar", True)
        est.setdefault("auto_mandar", {})
        est.setdefault("fallo_avisado", [])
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

    def auto_mandar(self, ref: str) -> bool:
        return self.mrs.estado["auto_mandar"].get(ref) is True

    def poner_auto_mandar(self, ref: str, activo: bool) -> None:
        if not parse_ref(ref):
            raise GitlabError(422, "MR inválido")
        auto = self.mrs.estado["auto_mandar"]
        if activo:
            auto[ref] = True
            while len(auto) > MAX_AUTO:
                auto.pop(next(iter(auto)))
        else:
            auto.pop(ref, None)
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
        await self._revisar(por_ref, sesiones)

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
        await self._revisar({i["ref"]: i for i in self.mrs.items}, {})
        self.mrs._notificar()

    async def _revisar(self, por_ref: dict, sesiones: dict) -> None:
        for item in por_ref.values():
            pipe = item["pipeline"]
            if pipe["estado"] == "corriendo" and pipe["id"]:
                self._vistos_corriendo[pipe["id"]] = None
                while len(self._vistos_corriendo) > MAX_FALLOS_AVISADOS:
                    self._vistos_corriendo.pop(next(iter(self._vistos_corriendo)))
        dueno_de: dict[str, str] = {}
        for sid, ref in sesiones.items():
            dueno_de.setdefault(ref, sid)
        terminados: list[tuple] = []
        for ref, v in list(self._vigilados.items()):
            dueno_de[ref] = v["sid"]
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
                terminados.append((ref, pipe["estado"], pipe["id"]))
        recien = {pid for _r, _e, pid in terminados}
        for ref, estado, _pid in terminados:
            if self.al_terminar is not None:
                try:
                    await self.al_terminar(ref, estado)
                except Exception as exc:
                    log.warning("aviso de fin de pipeline falló: %s", type(exc).__name__)
        avisados = self.mrs.estado["fallo_avisado"]
        for item in por_ref.values():
            pipe = item["pipeline"]
            if item["rol"] != "autor" or pipe["estado"] != "fallo" or not pipe["id"] or pipe["id"] in avisados:
                continue
            if pipe["id"] not in self._vistos_corriendo and pipe["id"] not in recien:
                continue
            sid = dueno_de.get(item["ref"])
            if not sid:
                continue
            avisados.append(pipe["id"])
            del avisados[:-MAX_FALLOS_AVISADOS]
            self.mrs._save()
            await self._fallo(item, pipe["id"], sid)

    async def _fallo(self, item: dict, pipeline_id: int, sid: str) -> None:
        pid, iid = item["project_id"], item["iid"]
        try:
            jobs = await self.mrs.gitlab.get(f"projects/{pid}/pipelines/{pipeline_id}/jobs?per_page=100")
        except GitlabError as exc:
            log.info("vigilancia jobs %s: %s", item["ref"], exc.detail)
            return
        fallidos = sorted((j for j in jobs if isinstance(j, dict) and _int(j.get("id"))
                           and j.get("status") == "failed" and j.get("allow_failure") is not True),
                          key=lambda j: _int(j.get("id"))) if isinstance(jobs, list) else []
        if not fallidos:
            return
        job = fallidos[0]
        try:
            traza = await self.mrs.gitlab.texto(f"projects/{pid}/jobs/{_int(job.get('id'))}/trace", LOG_BYTES)
        except GitlabError:
            traza = ""
        agente = envio_sesion.agente_por_sesion(self.mrs.board(), sid) or {}
        info = {
            "ref": item["ref"], "project_id": pid, "iid": iid, "titulo": item["titulo"],
            "repo_corto": item["repo_corto"], "url": item["url"], "pipeline_id": pipeline_id,
            "job": {"id": _int(job.get("id")), "nombre": _str(job.get("name"), 120), "etapa": _str(job.get("stage"), 80),
                    "url": _url(job.get("web_url"), self.mrs.gitlab.url_prefix)},
            "mas": len(fallidos) - 1, "log": _cola_log(traza), "session_id": sid,
            "pane_id": agente.get("pane_id") or "",
            "nombre_sesion": envio_sesion.linea_unica(agente.get("title") or "", 120) or "la sesión",
            "auto": self.auto_mandar(item["ref"]),
        }
        if self.al_fallo is not None:
            try:
                await self.al_fallo(info)
            except Exception as exc:
                log.warning("pedido por pipeline fallido falló: %s", type(exc).__name__)

    # ---------- mandar el error ----------
    async def mandar(self, pid: int, iid: int, job_id: int, session_id: str) -> dict:
        """Como `mandar_job`, pero si la sesión está trabajando (o esperando una aprobación) queda para su Stop."""
        agente = envio_sesion.agente_por_sesion(self.mrs.board(), session_id)
        if agente is not None and agente.get("status") in ("working", "blocked"):
            self._envios[session_id] = (pid, iid, job_id)
            return {"ok": True, "pendiente": True}
        return await self.mrs.mandar_job(pid, iid, job_id, session_id)

    def pendiente_de(self, session_id: str) -> Optional[tuple]:
        return self._envios.get(session_id)

    async def al_stop(self, session_id: str) -> None:
        envio = self._envios.pop(session_id, None)
        if envio is None:
            return
        try:
            await self.mrs.mandar_job(*envio, session_id)
        except GitlabError as exc:
            log.info("envío diferido del job: %s", exc.detail)
