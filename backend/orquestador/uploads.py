import asyncio
import os
import re
import secrets
import shutil
import time
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Optional

from python_multipart.multipart import MultipartParser, parse_options_header

from .dominio import TraspasoError

MAX_UPLOAD = 20 * 1024 * 1024
MAX_VIDEO = 200 * 1024 * 1024
MAX_BODY_OVERHEAD = 64 * 1024
RETENTION_DAYS = 30
UPLOAD_ID_RE = re.compile(r"^\d{8}-\d{6}-[a-z0-9-]{1,70}\.[a-z0-9]{2,4}$")
IMAGE_EXT = {"png", "jpg", "jpeg", "webp", "gif", "heic"}
TEXT_EXT = {"txt", "md", "log", "json", "csv", "yaml", "yml"}
VIDEO_EXT = {"mp4", "mov", "webm"}
# QuickTime viejo (y algunos .mov de iPhone) arranca con otro átomo antes del ftyp.
MOV_ATOMS = {b"wide", b"moov", b"mdat", b"free", b"skip"}
HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}
MEDIA_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp",
               "gif": "image/gif", "heic": "image/heic", "pdf": "application/pdf",
               "mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm"}
SLUG_MAX = 60


def kind_of(ext: str) -> Optional[str]:
    if ext in IMAGE_EXT:
        return "image"
    if ext == "pdf":
        return "pdf"
    if ext in VIDEO_EXT:
        return "video"
    return "text" if ext in TEXT_EXT else None


def _image_ok(ext: str, head: bytes) -> bool:
    if ext == "png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in ("jpg", "jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == "gif":
        return head[:6] in (b"GIF87a", b"GIF89a")
    if ext == "webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    return head[4:8] == b"ftyp" and head[8:12] in HEIC_BRANDS


def limite_de(ext: str) -> int:
    return MAX_VIDEO if ext in VIDEO_EXT else MAX_UPLOAD


def _video_ok(ext: str, head: bytes) -> bool:
    if ext == "webm":
        return head.startswith(b"\x1a\x45\xdf\xa3")
    if head[4:8] == b"ftyp":
        return head[8:12] not in HEIC_BRANDS
    return ext == "mov" and head[4:8] in MOV_ATOMS


def content_ok(path: Path, ext: str) -> bool:
    kind = kind_of(ext)
    if kind == "text":
        with path.open("rb") as fh:
            data = fh.read()
        try:
            data.decode("utf-8")
        except UnicodeDecodeError:
            return False
        return b"\x00" not in data
    with path.open("rb") as fh:
        head = fh.read(16)
    if kind == "video":
        return _video_ok(ext, head)
    return head.startswith(b"%PDF-") if kind == "pdf" else _image_ok(ext, head)


def clean_name(raw: str) -> str:
    name = unicodedata.normalize("NFC", raw.replace("\\", "/").rsplit("/", 1)[-1])
    return re.sub(r"[\x00-\x1f\x7f-\x9f]", "", name).strip()[:120]


def make_id(name: str, now: Optional[datetime] = None) -> str:
    stem, _, ext = name.rpartition(".")
    ascii_stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_stem.lower()).strip("-")[:SLUG_MAX].strip("-") or "archivo"
    return f"{(now or datetime.now()).strftime('%Y%m%d-%H%M%S')}-{slug}.{ext.lower()}"


def upload_path(base: Path, ident: str) -> Optional[Path]:
    if not UPLOAD_ID_RE.match(ident):
        return None
    root = base.resolve()
    if (root / ident).is_symlink():
        return None
    path = (root / ident).resolve()
    return path if path.parent == root and path.is_file() else None


def _ext(path: Path) -> str:
    return path.name.rsplit(".", 1)[-1].lower()


def resolve_adjuntos(base: Optional[Path], idents) -> list:
    from .video_carpeta import leer_estado

    paths = []
    for ident in idents:
        path = upload_path(base, ident) if base is not None and isinstance(ident, str) else None
        if path is None or path.stat().st_size > limite_de(_ext(path)):
            raise TraspasoError(400, f"adjunto inexistente: {str(ident)[:80]}")
        if _ext(path) in VIDEO_EXT:
            estado = (leer_estado(path) or {}).get("estado")
            if estado == "error":
                raise TraspasoError(409, "el video no se pudo preparar")
            if estado != "listo":
                raise TraspasoError(409, "el video todavía se está preparando")
        paths.append(path)
    return paths


def _detalle_video(path: Path) -> str:
    """Lo que Claude necesita para ver el video: dónde están los cuadros y la transcripción.

    Va entre corchetes, sin paréntesis, para que la pantalla lo saque y siga leyendo el adjunto como siempre.
    """
    from .video_carpeta import TRANSCRIPCION, carpeta_de, leer_estado, nombre_cuadro

    estado = leer_estado(path) or {}
    cuadros = estado.get("cuadros") or []
    if not cuadros:
        return ""
    carpeta = carpeta_de(path)
    n = len(cuadros)
    partes = [f"{n} cuadro{'s' if n != 1 else ''} en {carpeta}/, el nombre dice el segundo, "
              f"{nombre_cuadro(cuadros[-1])} es el segundo {cuadros[-1]}"]
    if not estado.get("audio"):
        partes.append("el video no tiene audio")
    elif estado.get("sin_transcripcion"):
        partes.append(f"sin transcripción: {estado['sin_transcripcion']}")
    else:
        partes.append(f"transcripción con marcas de tiempo en {carpeta / TRANSCRIPCION}")
    return " [video: " + "; ".join(partes) + "]"


def _item(path: Path) -> str:
    return f"{path}{_detalle_video(path)}" if _ext(path) in VIDEO_EXT else str(path)


def con_adjuntos(text: str, paths: list) -> str:
    if not paths:
        return text
    if not text.strip():
        return "Te paso " + ", ".join(_item(p) for p in paths)
    return text + "".join(f" (Adjunto: {_item(p)})" for p in paths)


def media_type(ident: str) -> str:
    return MEDIA_TYPES.get(ident.rsplit(".", 1)[-1], "text/plain; charset=utf-8")


def cleanup(base: Path, days: int = RETENTION_DAYS) -> None:
    if not base.is_dir():
        return
    limit = time.time() - days * 86400
    for entry in base.iterdir():
        try:
            if entry.is_symlink() or entry.lstat().st_mtime >= limit:
                continue
            if entry.is_file():
                entry.unlink()
            elif entry.is_dir() and entry.name.endswith(".video"):
                shutil.rmtree(entry)
        except OSError:
            continue


class _Part:
    def __init__(self, base: Path, limit: Optional[int] = None, label: str = "el archivo supera los 20 MB",
                 por_tipo: bool = False):
        self.base = base
        self.por_tipo = por_tipo
        self.limit = limit
        self.label = label
        self.ctype = ""
        self.tmp: Optional[Path] = None
        self.fh = None
        self.size = 0
        self.name = ""
        self.files = 0
        self._field = b""
        self._value = b""
        self._headers: dict = {}
        self._current = ""

    def begin(self):
        self._headers = {}

    def header_field(self, data, start, end):
        self._field += data[start:end]

    def header_value(self, data, start, end):
        self._value += data[start:end]

    def header_end(self):
        self._headers[self._field.lower()] = self._value
        self._field = b""
        self._value = b""

    def headers_done(self):
        _, params = parse_options_header(self._headers.get(b"content-disposition", b""))
        filename = params.get(b"filename")
        if filename is None:
            self._current = ""
            return
        self.files += 1
        if self.files > 1:
            raise TraspasoError(400, "un archivo por pedido")
        self.name = clean_name(filename.decode("utf-8", "replace"))
        if self.por_tipo:
            ext = self.name.rpartition(".")[2].lower() if "." in self.name else ""
            self.limit = limite_de(ext)
            self.label = "el video supera los 200 MB" if ext in VIDEO_EXT else "el archivo supera los 20 MB"
        self.ctype = self._headers.get(b"content-type", b"").decode("latin-1").split(";")[0].strip().lower()
        self.base.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(self.base, 0o700)
        self.tmp = self.base / f".tmp-{secrets.token_hex(8)}"
        self.fh = os.fdopen(os.open(self.tmp, os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "wb")
        self._current = "file"

    def data(self, data, start, end):
        if self._current != "file":
            return
        self.size += end - start
        if self.size > (self.limit if self.limit is not None else MAX_UPLOAD):
            raise TraspasoError(413, self.label)
        self.fh.write(data[start:end])

    def end(self):
        if self.fh:
            self.fh.close()
            self.fh = None

    def discard(self):
        if self.fh:
            self.fh.close()
        if self.tmp:
            self.tmp.unlink(missing_ok=True)


async def read_multipart(stream, content_type: str, part: _Part, max_total: int) -> None:
    kind_header, params = parse_options_header(content_type.encode("latin-1", "ignore"))
    boundary = params.get(b"boundary")
    if kind_header != b"multipart/form-data" or not boundary:
        raise TraspasoError(400, "se esperaba multipart/form-data")
    parser = MultipartParser(boundary, {
        "on_part_begin": part.begin, "on_header_field": part.header_field, "on_header_value": part.header_value,
        "on_header_end": part.header_end, "on_headers_finished": part.headers_done, "on_part_data": part.data,
        "on_part_end": part.end,
    })
    total = 0
    async for chunk in stream:
        total += len(chunk)
        if total > max_total:
            raise TraspasoError(413, part.label)
        parser.write(chunk)
    parser.finalize()


async def save_upload(stream, content_type: str, base: Path) -> dict:
    part = _Part(base, por_tipo=True)
    try:
        await read_multipart(stream, content_type, part, max(MAX_UPLOAD, MAX_VIDEO) + MAX_BODY_OVERHEAD)
        if part.tmp is None or not part.name:
            raise TraspasoError(400, "falta el archivo")
        ext = part.name.rpartition(".")[2].lower() if "." in part.name else ""
        kind = kind_of(ext)
        if kind is None or part.size == 0:
            raise TraspasoError(415, "tipo de archivo no permitido")
        if not await asyncio.to_thread(content_ok, part.tmp, ext):
            raise TraspasoError(415, "el contenido no coincide con el tipo del archivo")
        ident = make_id(part.name)
        final = base / ident
        while final.exists():
            ident = make_id(part.name).replace(f".{ext}", f"-{secrets.token_hex(2)}.{ext}")
            final = base / ident
        os.replace(part.tmp, final)
        return {"id": ident, "name": part.name, "size": part.size, "kind": kind}
    except TraspasoError:
        part.discard()
        raise
    except Exception:
        part.discard()
        raise TraspasoError(400, "pedido multipart inválido")
