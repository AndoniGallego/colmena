"""`/` y `!` en la caja del chat: comandos y skills disponibles para la sesión, y los últimos `!` corridos desde Colmena."""
import asyncio
import json

import pytest

from conftest import make_snapshot
from orquestador import comandos_sesion as cs
from terminales_support import aplicar_snapshot

PANE = "w1:p1"


def _skill(base, nombre, desc, carpeta=None, extra=""):
    d = base / (carpeta or nombre)
    d.mkdir(parents=True, exist_ok=True)
    (d / "SKILL.md").write_text(f"---\nname: {nombre}\ndescription: {desc}\n{extra}---\n\n# Cuerpo secreto\nNO DEBE SALIR\n")


def _cmd(base, archivo, desc):
    base.mkdir(parents=True, exist_ok=True)
    (base / archivo).write_text(f"---\ndescription: {desc}\n---\nCuerpo secreto NO DEBE SALIR\n")


def listar(home, cwd, **kw):
    return asyncio.run(cs.listar(str(home), str(cwd), **kw))


def _por_nombre(items):
    return {i["nombre"]: i for i in items}


def test_lista_skills_y_comandos_de_usuario_y_proyecto(tmp_path):
    home, proy = tmp_path / "home", tmp_path / "proy"
    _skill(home / ".claude/skills", "diagramas", "Explica con diagramas")
    _cmd(home / ".claude/commands", "deploy.md", "Despliega")
    _skill(proy / ".claude/skills", "local", "Skill del proyecto")
    _cmd(proy / ".claude/commands", "limpiar.md", "Limpia")
    por = _por_nombre(listar(home, proy)["comandos"])
    assert por["diagramas"] == {"nombre": "diagramas", "descripcion": "Explica con diagramas", "origen": "usuario"}
    assert por["deploy"]["origen"] == "usuario" and por["deploy"]["descripcion"] == "Despliega"
    assert por["local"]["origen"] == "proyecto" and por["limpiar"]["origen"] == "proyecto"


def test_nunca_sale_el_cuerpo(tmp_path):
    home = tmp_path / "home"
    _skill(home / ".claude/skills", "x", "Hace x")
    _cmd(home / ".claude/commands", "y.md", "Hace y")
    assert "NO DEBE SALIR" not in json.dumps(listar(home, tmp_path / "p"))


def test_descripcion_multilinea_y_recorte(tmp_path):
    home = tmp_path / "home"
    d = home / ".claude/skills/largo"
    d.mkdir(parents=True)
    (d / "SKILL.md").write_text("---\nname: largo\ndescription: >\n  primera linea\n  segunda linea\n---\n")
    _skill(home / ".claude/skills", "enorme", "a" * 1000)
    _skill(home / ".claude/skills", "comillas", '"entre comillas"')
    por = _por_nombre(listar(home, tmp_path / "p")["comandos"])
    assert por["largo"]["descripcion"] == "primera linea segunda linea"
    assert len(por["enorme"]["descripcion"]) <= cs.MAX_DESC
    assert por["comillas"]["descripcion"] == "entre comillas"


def test_sin_frontmatter_usa_la_carpeta_y_sin_descripcion(tmp_path):
    home = tmp_path / "home"
    d = home / ".claude/skills/sola"
    d.mkdir(parents=True)
    (d / "SKILL.md").write_text("# solo cuerpo\n")
    assert _por_nombre(listar(home, tmp_path / "p")["comandos"])["sola"]["descripcion"] == ""


def test_nombres_raros_se_descartan(tmp_path):
    home = tmp_path / "home"
    _cmd(home / ".claude/commands", "ok-1.md", "bueno")
    _cmd(home / ".claude/commands", "mal nombre.md", "malo")
    _cmd(home / ".claude/commands", "x;rm.md", "malo")
    _cmd(home / ".claude/commands", ".oculto.md", "malo")
    assert list(_por_nombre(listar(home, tmp_path / "p")["comandos"])) == ["ok-1"]


def test_symlink_que_sale_de_la_carpeta_no_se_sigue(tmp_path):
    home = tmp_path / "home"
    afuera = tmp_path / "afuera"
    _skill(afuera, "robada", "No debería verse")
    (home / ".claude/skills").mkdir(parents=True)
    (home / ".claude/skills/robada").symlink_to(afuera / "robada")
    cmds = home / ".claude/commands"
    _cmd(afuera, "ajeno.md", "No debería verse")
    cmds.mkdir(parents=True)
    (cmds / "ajeno.md").symlink_to(afuera / "ajeno.md")
    d = home / ".claude/skills/archivo-link"
    d.mkdir()
    (d / "SKILL.md").symlink_to(afuera / "robada/SKILL.md")
    assert listar(home, tmp_path / "p")["comandos"] == []


def test_el_proyecto_pisa_al_usuario_con_el_mismo_nombre(tmp_path):
    home, proy = tmp_path / "home", tmp_path / "proy"
    _skill(home / ".claude/skills", "dup", "del usuario")
    _skill(proy / ".claude/skills", "dup", "del proyecto")
    por = listar(home, proy)["comandos"]
    assert [c for c in por if c["nombre"] == "dup"] == [{"nombre": "dup", "descripcion": "del proyecto", "origen": "proyecto"}]


def _plugin(home, clave, nombre_dir, version="1.0"):
    inst = home / ".claude/plugins/cache" / nombre_dir / version
    inst.mkdir(parents=True, exist_ok=True)
    ip = home / ".claude/plugins/installed_plugins.json"
    datos = json.loads(ip.read_text()) if ip.exists() else {"version": 2, "plugins": {}}
    datos["plugins"].setdefault(clave, []).append({"scope": "user", "installPath": str(inst), "version": version})
    ip.parent.mkdir(parents=True, exist_ok=True)
    ip.write_text(json.dumps(datos))
    return inst


def _habilitar(home, **hab):
    p = home / ".claude/settings.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"enabledPlugins": hab}))


def test_plugins_habilitados_con_prefijo(tmp_path):
    home = tmp_path / "home"
    inst = _plugin(home, "superpowers@oficial", "oficial/superpowers")
    _skill(inst / "skills", "brainstorming", "Pensar antes")
    _cmd(inst / "commands", "plan.md", "Planea")
    off = _plugin(home, "apagado@oficial", "oficial/apagado")
    _skill(off / "skills", "nada", "No")
    _habilitar(home, **{"superpowers@oficial": True, "apagado@oficial": False})
    por = _por_nombre(listar(home, tmp_path / "p")["comandos"])
    assert por["superpowers:brainstorming"]["origen"] == "plugin"
    assert por["superpowers:plan"]["descripcion"] == "Planea"
    assert not any(n.startswith("apagado:") for n in por)


def test_plugin_con_ruta_fuera_de_plugins_se_ignora(tmp_path):
    home = tmp_path / "home"
    fuera = tmp_path / "otro"
    _skill(fuera / "skills", "intruso", "No")
    ip = home / ".claude/plugins/installed_plugins.json"
    ip.parent.mkdir(parents=True)
    ip.write_text(json.dumps({"plugins": {"mal@m": [{"installPath": str(fuera)}]}}))
    _habilitar(home, **{"mal@m": True})
    assert listar(home, tmp_path / "p")["comandos"] == []


def test_json_roto_de_plugins_no_rompe(tmp_path):
    home = tmp_path / "home"
    (home / ".claude/plugins").mkdir(parents=True)
    (home / ".claude/plugins/installed_plugins.json").write_text("{no es json")
    _skill(home / ".claude/skills", "ok", "sigue")
    assert [c["nombre"] for c in listar(home, tmp_path / "p")["comandos"]] == ["ok"]


def test_tope_de_resultados(tmp_path):
    home = tmp_path / "home"
    for i in range(cs.MAX_TOTAL + 20):
        _cmd(home / ".claude/commands", f"c{i:04d}.md", "x")
    out = listar(home, tmp_path / "p")
    assert len(out["comandos"]) == cs.MAX_TOTAL and out["recortado"] is True


def test_cache_corta():
    t = [0.0]
    c = cs._Cache(clock=lambda: t[0])
    c.put("k", [1])
    assert c.get("k") == [1]
    t[0] = cs.TTL + 1
    assert c.get("k") is None


# ---------- los `!` corridos desde Colmena ----------

def _audit(authed, **kw):
    e = {"ts": "2026-12-06T10:00:00+00:00", "accion": "comando_libre", "pane_id": PANE, "cwd": "/tmp/x", "comando": "ls", "ok": True}
    e.update(kw)
    authed.app.state.tacciones.audit.write(e)


def test_corridos_mas_recientes_primero_sin_duplicados_de_esa_carpeta(authed):
    for c in ("a", "b", "a", "c"):
        _audit(authed, comando=c)
    _audit(authed, comando="otra-carpeta", cwd="/tmp/y")
    _audit(authed, comando="fallo", ok=False, accion="rechazo")
    _audit(authed, comando="de-sesion", accion="comando_sesion")
    out = asyncio.run(cs.corridos(authed.app.state.tacciones.audit, "/tmp/x"))
    assert out == ["c", "a", "b"]


def test_corridos_no_muestra_los_redactados_y_tiene_tope(authed):
    _audit(authed, comando="curl -H 'Authorization: Bearer «oculto»'")
    for i in range(30):
        _audit(authed, comando=f"cmd {i}")
    out = asyncio.run(cs.corridos(authed.app.state.tacciones.audit, "/tmp/x"))
    assert len(out) == cs.MAX_CORRIDOS and all("«oculto»" not in c for c in out)
    assert out[0] == "cmd 29"


@pytest.mark.parametrize("secreto", [
    "DB_PASS=abc ./run.sh",
    "export API_TOKEN=xyz && make",
    "MY_SECRET=1 node a.js",
    "AWS_KEY=zzz aws s3 ls",
    "BASIC_AUTH=u:p curl x",
    "DBPW=1 ./x",
    "curl -H 'Authorization: Basic dTpw' https://x",
    "curl -H \"Cookie: sid=abc\" https://x",
    "curl -H 'X-Api-Token: abc' https://x",
    "curl -H 'x-secret-key: abc' https://x",
    "mysql -uroot -psecreto db",
    "mysqldump -pclave db",
    "curl https://usuario:clave@host.com/x",
    "glab auth login --token abcd1234efgh",
    "curl --api-key abc123xyz https://x",
    "docker login -u me -p hunter22",
    "redis-cli -a s3cretpw",
    "npm config set //registry.npmjs.org/:_authToken abcd1234",
    "GH_AUTH=abc gh x",
    "AUTH_TOKEN=abc ./x",
])
def test_corridos_descarta_los_que_parecen_llevar_secretos(authed, secreto):
    _audit(authed, comando=secreto)
    _audit(authed, comando="ls -la")
    assert asyncio.run(cs.corridos(authed.app.state.tacciones.audit, "/tmp/x")) == ["ls -la"]


def test_corridos_no_descarta_comandos_inocentes(authed):
    for c in ("mysql -p db", "git log --oneline", "curl -H 'Accept: json' https://x.com/a", "echo keyboard", "make KEYBOARD", "git log --author=ando"):
        _audit(authed, comando=c)
    out = asyncio.run(cs.corridos(authed.app.state.tacciones.audit, "/tmp/x"))
    assert len(out) == 6


def test_corridos_con_carpeta_de_mas_de_200_caracteres(authed):
    larga = "/tmp/" + "/".join(["d" * 40] * 6)
    assert len(larga) > 200
    _audit(authed, comando="make test", cwd=larga[:200])
    assert asyncio.run(cs.corridos(authed.app.state.tacciones.audit, larga)) == ["make test"]


def test_corridos_con_carpeta_larga_no_mezcla_otra_distinta(authed):
    larga = "/tmp/" + "/".join(["d" * 40] * 6)
    _audit(authed, comando="make test", cwd="/tmp/otra")
    assert asyncio.run(cs.corridos(authed.app.state.tacciones.audit, larga)) == []


def test_symlink_de_claude_del_proyecto_hacia_afuera_no_se_sigue(tmp_path):
    home, proy, afuera = tmp_path / "home", tmp_path / "proy", tmp_path / "afuera"
    _skill(afuera / "skills", "robada", "No debería verse")
    proy.mkdir()
    (proy / ".claude").symlink_to(afuera)
    assert listar(home, proy)["comandos"] == []


def test_claude_del_proyecto_normal_sigue_funcionando(tmp_path):
    home, proy = tmp_path / "home", tmp_path / "proy"
    _skill(proy / ".claude/skills", "local", "ok")
    assert [c["nombre"] for c in listar(home, proy)["comandos"]] == ["local"]


def test_frontmatter_sin_cierre_no_toma_nada_del_cuerpo():
    texto = "---\nname: x\n" + "relleno\n" * 3 + "# cuerpo\ndescription: del cuerpo\n"
    assert cs.frontmatter(texto) == {}


def test_frontmatter_sin_cierre_en_los_primeros_8kb(tmp_path):
    cuerpo = "---\nname: x\n" + ("a: b\n" * 3000) + "---\ndescription: tarde\n"
    assert cs.frontmatter(cuerpo) == {}


def test_frontmatter_con_cierre_sigue_andando():
    assert cs.frontmatter("---\nname: x\ndescription: d\n---\nresto") == {"name": "x", "description": "d"}


def test_corridos_sin_nada_es_lista_vacia(authed):
    assert asyncio.run(cs.corridos(authed.app.state.tacciones.audit, "/tmp/x")) == []


# ---------- rutas ----------

def _con_cwd(enchufe, cwd):
    snap = make_snapshot()
    snap["agents"][0]["cwd"] = str(cwd)
    aplicar_snapshot(enchufe, snap)


def test_ruta_comandos(authed, enchufe, tmp_path):
    proy = tmp_path / "proy"
    _skill(proy / ".claude/skills", "local", "Skill del proyecto")
    _con_cwd(enchufe, proy)
    authed.app.state.comandos_sesion.home = tmp_path / "vacio"
    r = authed.get("/api/sesiones/comandos", params={"pane_id": PANE})
    assert r.status_code == 200, r.text
    assert r.json()["comandos"] == [{"nombre": "local", "descripcion": "Skill del proyecto", "origen": "proyecto"}]
    assert r.headers["cache-control"] == "no-store"


def test_ruta_corridos(authed, enchufe, tmp_path):
    _con_cwd(enchufe, "/tmp/x")
    _audit(authed, comando="make test")
    r = authed.get("/api/sesiones/comandos-corridos", params={"pane_id": PANE})
    assert r.status_code == 200, r.text
    assert r.json() == {"comandos": ["make test"]}


@pytest.mark.parametrize("ruta", ["/api/sesiones/comandos", "/api/sesiones/comandos-corridos"])
def test_rutas_rechazan_desconocido_y_protegido(authed, enchufe, tmp_path, ruta):
    _con_cwd(enchufe, tmp_path)
    assert authed.get(ruta, params={"pane_id": "w9:p9"}).status_code == 404
    authed.app.state.comandos_sesion.protected_panes = lambda: {PANE}
    assert authed.get(ruta, params={"pane_id": PANE}).status_code == 400


@pytest.mark.parametrize("ruta", ["/api/sesiones/comandos", "/api/sesiones/comandos-corridos"])
def test_rutas_exigen_login(client, ruta):
    assert client.get(ruta, params={"pane_id": PANE}).status_code == 401
