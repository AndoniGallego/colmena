"""Compara las fallas de una corrida con la lista de fallas conocidas.

Uso interno de scripts/verificar.sh:
  verificar_fallas.py back  <salida-de-pytest> <fallas-conocidas.txt> <completa: 0|1>
  verificar_fallas.py front <json-de-vitest>   <fallas-conocidas-front.txt> <completa: 0|1>

Sale con 1 si hay una falla que no esta en la lista. Una conocida que pasa solo avisa
(y solo cuando la corrida fue completa).
"""
import json
import re
import sys


def leer_lista(ruta):
    with open(ruta, encoding="utf-8") as f:
        return {ln.rstrip("\n") for ln in f if ln.strip() and not ln.startswith("#")}


def fallas_back(ruta):
    fallas = set()
    for ln in open(ruta, encoding="utf-8", errors="replace"):
        m = re.match(r"^(?:FAILED|ERROR) (backend/\S.*?)(?: - .*)?$", ln.rstrip("\n"))
        if m:
            fallas.add(m.group(1))
    return fallas


def fallas_front(ruta):
    datos = json.load(open(ruta, encoding="utf-8"))
    fallas = set()
    for archivo in datos.get("testResults", []):
        nombre = archivo["name"].split("/frontend/")[-1]
        for t in archivo.get("assertionResults", []):
            if t.get("status") == "failed":
                fallas.add(f"{nombre} :: {t['fullName']}")
        if archivo.get("status") == "failed" and not archivo.get("assertionResults"):
            fallas.add(f"{nombre} :: (no cargo)")
    return fallas


def main():
    modo, salida, lista, completa = sys.argv[1:5]
    conocidas = leer_lista(lista)
    fallas = fallas_back(salida) if modo == "back" else fallas_front(salida)
    if modo == "front":
        # El nombre conocido puede ser un sufijo del fullName (incluye el describe).
        def es_conocida(f):
            return any(f.split(" :: ")[0] == c.split(" :: ")[0] and f.endswith(c.split(" :: ", 1)[1])
                       for c in conocidas)
        nuevas = sorted(f for f in fallas if not es_conocida(f))
        pasan = sorted(c for c in conocidas if not any(
            f.split(" :: ")[0] == c.split(" :: ")[0] and f.endswith(c.split(" :: ", 1)[1]) for f in fallas))
    else:
        nuevas = sorted(fallas - conocidas)
        pasan = sorted(conocidas - fallas)
    print(f"[{modo}] fallas: {len(fallas)} (conocidas: {len(fallas) - len(nuevas)}, nuevas: {len(nuevas)})")
    for f in nuevas:
        print(f"  NUEVA  {f}")
    if completa == "1" and pasan:
        print(f"  aviso: {len(pasan)} falla(s) conocida(s) ahora pasan; sacalas de la lista:")
        for c in pasan:
            print(f"    pasa  {c}")
    return 1 if nuevas else 0


sys.exit(main())
