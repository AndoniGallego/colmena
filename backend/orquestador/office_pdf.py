import concurrent.futures
import hashlib
import logging
import os
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import quote

log = logging.getLogger(__name__)

MSG_NO_OFFICE = "Para ver este archivo hace falta LibreOffice"
MSG_FAIL = "No pude abrir este archivo"
MSG_BUSY = "Estoy convirtiendo otro archivo, probá en un rato"
FAIL_TTL = 300.0
OFFICE_EXT = frozenset({"docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "ods", "odp"})
MAX_INPUT = 20 * 1024 * 1024
TIMEOUT = 60
MAX_FAILS = 200


class OfficeError(Exception):
    """El mensaje ya está listo para mostrarse."""


def run_soffice(argv: list, timeout: int) -> int:
    """Corre soffice en su propio grupo de procesos; si vence, mata el grupo entero (soffice deja un hijo)."""
    proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            start_new_session=True)
    try:
        return proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            proc.kill()
        proc.wait()
        raise TimeoutError("soffice venció")


class OfficeConverter:
    """Word, Excel y PowerPoint a PDF con LibreOffice.

    Cache por hash del contenido. Una sola conversión a la vez, en un hilo propio (no ocupa el pool por defecto):
    quien pide el mismo archivo mientras se convierte espera el mismo resultado; quien pide otro recibe un
    "probá en un rato" al instante. Un fallo se recuerda por hash unos minutos para no reintentar un archivo roto."""

    def __init__(self, data_dir: Path, runner: Optional[Callable] = None, which: Callable = shutil.which,
                 timeout: int = TIMEOUT, max_input: int = MAX_INPUT, clock: Callable = time.monotonic):
        self.cache = Path(data_dir) / "office-pdf"
        self.work = Path(data_dir) / "office-work"
        self.profile = Path(data_dir) / "office-profile"
        self.runner = runner or run_soffice
        self.which = which
        self.timeout = timeout
        self.max_input = max_input
        self.clock = clock
        self.guard = threading.Lock()
        self.inflight: dict = {}
        self.fails: dict = {}
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="office-pdf")

    def binary(self) -> Optional[str]:
        return self.which("soffice")

    def available(self) -> bool:
        return self.binary() is not None

    def convert(self, data: bytes, ext: str) -> Path:
        binary = self.binary()
        if binary is None:
            raise OfficeError(MSG_NO_OFFICE)
        if ext not in OFFICE_EXT or len(data) > self.max_input:
            raise OfficeError(MSG_FAIL)
        sha = hashlib.sha256(data).hexdigest()
        out = self.cache / (sha + ".pdf")
        with self.guard:
            if out.is_file():
                return out
            if self.fails.get(sha, 0.0) > self.clock():
                raise OfficeError(MSG_FAIL)
            fut = self.inflight.get(sha)
            if fut is None:
                if self.inflight:
                    raise OfficeError(MSG_BUSY)
                fut = self.pool.submit(self._job, binary, data, ext, sha, out)
                self.inflight[sha] = fut
        try:
            return fut.result(timeout=self.timeout + 15)
        except OfficeError:
            raise
        except Exception:
            self._remember_failure(sha)
            raise OfficeError(MSG_FAIL)

    def _remember_failure(self, sha: str) -> None:
        with self.guard:
            now = self.clock()
            if len(self.fails) >= MAX_FAILS:
                self.fails = {k: v for k, v in self.fails.items() if v > now}
            self.fails[sha] = now + FAIL_TTL

    def _job(self, binary: str, data: bytes, ext: str, sha: str, out: Path) -> Path:
        try:
            return self._convert(binary, data, ext, out)
        except OfficeError:
            self._remember_failure(sha)
            raise
        except Exception as exc:
            log.warning("conversión a pdf falló: %r", exc)
            self._remember_failure(sha)
            raise OfficeError(MSG_FAIL)
        finally:
            with self.guard:
                self.inflight.pop(sha, None)

    def _convert(self, binary: str, data: bytes, ext: str, out: Path) -> Path:
        for d in (self.cache, self.work, self.profile):
            d.mkdir(parents=True, exist_ok=True, mode=0o700)
        job = Path(tempfile.mkdtemp(prefix="job-", dir=self.work))
        try:
            src = job / f"in.{ext}"
            fd = os.open(src, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as fh:
                fh.write(data)
            argv = [binary, "--headless", "--norestore", f"-env:UserInstallation=file://{quote(str(self.profile))}",
                    "--convert-to", "pdf", "--outdir", str(job), str(src)]
            try:
                rc = self.runner(argv, self.timeout)
            except Exception as exc:
                log.warning("soffice no terminó: %r", exc)
                raise OfficeError(MSG_FAIL)
            pdf = job / "in.pdf"
            if rc != 0 or not pdf.is_file() or pdf.is_symlink() or pdf.read_bytes()[:5] != b"%PDF-":
                log.warning("soffice falló (rc=%s)", rc)
                raise OfficeError(MSG_FAIL)
            tmp = out.with_suffix(".tmp")
            shutil.copyfile(pdf, tmp)
            os.chmod(tmp, 0o600)
            os.replace(tmp, out)
            return out
        finally:
            shutil.rmtree(job, ignore_errors=True)
