import asyncio
import subprocess
import pytest



def test_exec_de_claude_bloqueado(anti_herdr):
    with pytest.raises(AssertionError):
        subprocess.run(["claude", "-p", "hola"])
    with pytest.raises(AssertionError):
        subprocess.run(["sh", "-c", "/home/x/.local/bin/claude --resume x"])
    assert len(anti_herdr) == 2
    anti_herdr.clear()


def test_rutas_con_claude_en_el_medio_no_se_bloquean():
    assert subprocess.run(["true", "/tmp/claude-1000/x", "claude_projects"]).returncode == 0


def test_exec_of_herdr_is_blocked_and_recorded(anti_herdr):
    with pytest.raises(AssertionError):
        asyncio.run(asyncio.create_subprocess_exec("herdr", "api", "snapshot"))
    with pytest.raises(AssertionError):
        asyncio.run(asyncio.create_subprocess_exec("/home/x/.local/bin/herdr", "pane", "get", "a"))
    assert len(anti_herdr) == 2
    anti_herdr.clear()


def test_subprocess_of_herdr_is_blocked_and_recorded(anti_herdr):
    with pytest.raises(AssertionError):
        subprocess.run(["herdr", "pane", "list"])
    with pytest.raises(AssertionError):
        subprocess.Popen("herdr api snapshot", shell=True)
    assert len(anti_herdr) == 2
    anti_herdr.clear()


def test_other_programs_still_run():
    assert subprocess.run(["true"]).returncode == 0


def test_indirect_launches_are_blocked_too(anti_herdr):
    with pytest.raises(AssertionError):
        subprocess.run(["sh", "-c", "cd / && herdr pane run w1:p1 ls"])
    with pytest.raises(AssertionError):
        subprocess.run(["env", "X=1", "/opt/herdr-0.9/herdr", "api", "snapshot"])
    with pytest.raises(AssertionError):
        asyncio.run(asyncio.create_subprocess_shell("herdr pane send-keys w1:p1 enter"))
    import os
    with pytest.raises(AssertionError):
        os.system("herdr api snapshot")
    with pytest.raises(AssertionError):
        os.posix_spawnp("herdr", ["herdr", "api", "snapshot"], dict(os.environ))
    assert len(anti_herdr) == 5
    anti_herdr.clear()


def test_the_app_client_points_nowhere(client):
    assert type(client.app.state.enchufe).__name__ == "FakeTerminales"
