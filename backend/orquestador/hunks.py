"""Hunks de un diff de un archivo: id estable para que el cliente elija, y el parche de un subconjunto.

El cliente nunca manda parches: manda ids. El servidor vuelve a calcular el diff, busca los hunks por id y arma
el parche él. El id no depende de la posición (`@@ -a,b +c,d @@`), así que sobrevive a que se corran los offsets
cuando se prepara otro hunk del mismo archivo.
"""
import hashlib
import re
from dataclasses import dataclass

ENCABEZADO_RE = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$")
SIN_NEWLINE = "\\ No newline at end of file"


@dataclass
class Hunk:
    id: str
    encabezado: str
    lineas: list
    viejo: int
    nuevo: int
    contexto: str

    def _cuenta(self, signo: str) -> int:
        return sum(1 for ln in self.lineas if ln[:1] in (" ", signo) or ln == "")

    @property
    def n_viejo(self) -> int:
        return self._cuenta("-")

    @property
    def n_nuevo(self) -> int:
        return self._cuenta("+")

    def vista(self) -> dict:
        return {"id": self.id, "encabezado": self.encabezado, "lineas": list(self.lineas),
                "adds": sum(1 for ln in self.lineas if ln.startswith("+")),
                "dels": sum(1 for ln in self.lineas if ln.startswith("-"))}


def partir(diff: str) -> tuple:
    """(cabecera, [Hunk]) de un diff de un solo archivo. Sin `@@` (binario, modo) no hay hunks."""
    filas = diff.split("\n")
    if filas and filas[-1] == "":
        filas.pop()
    cab: list = []
    hs: list = []
    vistos: dict = {}
    actual = None
    for fila in filas:
        m = ENCABEZADO_RE.match(fila)
        if m:
            actual = [fila, m, []]
            hs.append(actual)
        elif actual is None:
            cab.append(fila)
        else:
            actual[2].append(fila)
    out = []
    for fila, m, lineas in hs:
        contexto = m.group(5)
        base = hashlib.sha256((contexto + "\0" + "\n".join(lineas)).encode(errors="replace")).hexdigest()[:12]
        n = vistos.get(base, 0)
        vistos[base] = n + 1
        hid = base if n == 0 else hashlib.sha256(f"{base}#{n}".encode()).hexdigest()[:12]
        out.append(Hunk(id=hid, encabezado=fila, lineas=lineas, viejo=int(m.group(1)), nuevo=int(m.group(3)),
                        contexto=contexto))
    cabecera = "\n".join(cab) + ("\n" if cab else "")
    return cabecera, out


def por_hunk(diff: str) -> bool:
    """¿Se puede elegir por partes? No si es binario o le falta el newline final (eso va por archivo entero)."""
    _, hs = partir(diff)
    return bool(hs) and SIN_NEWLINE not in diff


def parche(cabecera: str, todos: list, elegidos: list, reverso: bool = False) -> str:
    """Parche con solo los hunks `elegidos` (ids), con las posiciones recalculadas.

    Derecho (`apply`): manda la posición vieja (el archivo de destino) y se corre la nueva por los hunks
    elegidos antes. Reverso (`apply -R`): al revés. KeyError si un id no está; ValueError si no hay ninguno.
    """
    if not elegidos:
        raise ValueError("no hay hunks elegidos")
    por_id = {h.id: h for h in todos}
    faltan = [i for i in elegidos if i not in por_id]
    if faltan:
        raise KeyError(faltan[0])
    quiero = set(elegidos)
    partes = [cabecera if cabecera.endswith("\n") or not cabecera else cabecera + "\n"]
    corrimiento = 0
    for h in todos:
        if h.id not in quiero:
            continue
        nv, nn = h.n_viejo, h.n_nuevo
        # Con cuenta 0 la posición es la línea anterior al cambio: se compensa al pasar de un lado al otro.
        ajuste = (1 if nv == 0 else 0) - (1 if nn == 0 else 0)
        if reverso:
            viejo, nuevo = h.nuevo - corrimiento - ajuste, h.nuevo
        else:
            viejo, nuevo = h.viejo, h.viejo + corrimiento + ajuste
        corrimiento += nn - nv
        partes.append(f"@@ -{viejo},{nv} +{nuevo},{nn} @@{h.contexto}\n")
        partes.append("".join((ln if ln else " ") + "\n" for ln in h.lineas))
    return "".join(partes)
