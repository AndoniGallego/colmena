from dataclasses import dataclass

from conftest import make_snapshot
from orquestador.enchufe.base import Tiempo
from orquestador.enchufe.fake import FakeTerminales


@dataclass
class Arnes:
    t: FakeTerminales

    def caer(self) -> None:
        self.t.caer()

    def volver(self) -> None:
        self.t.volver()

    def no_tomar(self, sesion_id: str) -> None:
        self.t.estados_tras_prompt[sesion_id] = "idle"

    def vencer(self, sesion_id: str) -> None:
        self.t.fallas["esperar"] = Tiempo("espera vencida")


def arnes_fake() -> Arnes:
    return Arnes(FakeTerminales.desde_snapshot(make_snapshot()))
