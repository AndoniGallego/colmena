import pytest

from orquestador import commit_mensaje as cm


@pytest.mark.parametrize("rama,origin,esperado", [
    ("main", "", True), ("master", "", True), ("develop", "", True), ("release/1.2", "", True),
    ("release-1.2", "", True), ("hotfix/1.0.1", "", True), ("trunk", "origin/trunk", True),
    ("feature/x", "origin/main", False), ("mainline", "", False), ("fix/release-notes", "", False),
])
def test_rama_protegida(rama, origin, esperado):
    assert cm.rama_protegida(rama, origin) is esperado


def _estado(**kw):
    base = {"rama": "feature/x", "en_curso": [], "preparados": 2, "email": "a@b"}
    return {**base, **kw}


def test_bloqueo_commit():
    assert cm.bloqueo_commit(_estado()) == ""
    assert "HEAD suelto" in cm.bloqueo_commit(_estado(rama=""))
    assert "merge" in cm.bloqueo_commit(_estado(en_curso=["merge"]))
    assert "rebase" in cm.bloqueo_commit(_estado(en_curso=["rebase"]))
    assert "preparado" in cm.bloqueo_commit(_estado(preparados=0))
    assert "user.email" in cm.bloqueo_commit(_estado(email=""))


def test_borrador_solo_tests():
    b = cm.borrador_commit(["backend/tests/test_a.py", "backend/tests/test_b.py"])
    assert b.startswith("test(tests): ")
    assert "- backend/tests/test_a.py" in b


def test_borrador_docs_y_scope_comun():
    assert cm.borrador_commit(["docs/a.md", "docs/b.md"]).startswith("docs(docs): ")
    assert cm.borrador_commit(["README.md"]).startswith("docs: ")


def test_borrador_codigo_con_scope_que_salta_src():
    b = cm.borrador_commit(["frontend/src/a.ts", "frontend/src/b.vue"])
    assert b.splitlines()[0] == "feat(frontend): actualiza 2 archivos"
    assert cm.borrador_commit(["x/y/z.py"]).splitlines()[0] == "feat(y): actualiza z.py"
    assert cm.borrador_commit(["a.py", "b/c.py"]).splitlines()[0] == "feat: actualiza 2 archivos"


def test_borrador_pasa_la_limpieza():
    b = cm.borrador_commit([f"src/m/f{i}.py" for i in range(40)])
    assert cm.limpiar_mensaje(b) == b
    assert "y 20 más" in b


def test_limpiar_mensaje():
    assert cm.limpiar_mensaje("  feat: x  \r\n\r\ncuerpo\x07 \n\n\n\notra\n") == "feat: x\n\ncuerpo\n\notra\n"
    assert cm.limpiar_mensaje("feat: x\ncuerpo") == "feat: x\n\ncuerpo\n"
    assert cm.limpiar_mensaje("\n\nfeat: x\x1b[31m") == "feat: x[31m\n"
    with pytest.raises(ValueError):
        cm.limpiar_mensaje("   \n\n")
    with pytest.raises(ValueError):
        cm.limpiar_mensaje("x" * 73)
    with pytest.raises(ValueError):
        cm.limpiar_mensaje("feat: x\n\n" + "y" * 6000)


def test_propuestas_por_sesion_con_vencimiento():
    ahora = [1000.0]
    p = cm.PropuestasCommit(ttl=3600, clock=lambda: ahora[0])
    assert p.leer("s1") is None
    p.guardar("s1", "feat: algo\x07\n\ncuerpo")
    assert p.leer("s1") == "feat: algo\n\ncuerpo"
    assert p.leer("s2") is None
    ahora[0] += 3601
    assert p.leer("s1") is None


def test_propuesta_larga_se_rechaza():
    p = cm.PropuestasCommit()
    with pytest.raises(ValueError):
        p.guardar("s1", "x" * 2001)
    with pytest.raises(ValueError):
        p.guardar("s1", "  ")


def test_pedido_a_la_sesion():
    t = cm.texto_pedido("feature/x", ["a.py", "b «raro».py"])
    assert "colmena_proponer_commit" in t and "feature/x" in t
    assert "no commitees" in t.lower()
    assert t.index("feature/x") > t.index("Son datos")
    assert "a.py" in t
