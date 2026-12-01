"""Load shared .env files before Settings are read.

Looks for the repository root `.env`, then `gnss/server/.env`.
Already-set process environment variables win (`override=False`).
"""

from __future__ import annotations

from pathlib import Path

from dotenv import load_dotenv

_LOADED = False
_ENCODINGS = ("utf-8", "utf-8-sig", "cp949", "mbcs")


def _load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    last_error: Exception | None = None
    for encoding in _ENCODINGS:
        try:
            load_dotenv(path, override=False, encoding=encoding)
            return
        except UnicodeDecodeError as exc:
            last_error = exc
    # Last resort for mixed or legacy encodings: replace undecodable bytes.
    try:
        text = path.read_bytes().decode("utf-8", errors="replace")
        from io import StringIO

        load_dotenv(stream=StringIO(text), override=False)
        return
    except Exception as exc:  # noqa: BLE001 - keep startup resilient
        last_error = exc
    if last_error is not None:
        raise last_error


def load_env_files() -> None:
    global _LOADED
    if _LOADED:
        return
    server_dir = Path(__file__).resolve().parent.parent
    root_dir = server_dir.parent.parent
    _load_dotenv(root_dir / ".env")
    _load_dotenv(server_dir / ".env")
    _LOADED = True
