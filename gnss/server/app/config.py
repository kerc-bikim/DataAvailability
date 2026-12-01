"""Process environment for the InfluxDB 1.x read API."""

import math
import os
import re
from dataclasses import dataclass

from app.contract import (
    DEFAULT_DATABASE,
    DEFAULT_INFLUX_URL,
    DEFAULT_SLOT_SECONDS,
    DEFAULT_THRESHOLD,
    MEASUREMENT,
)
from app.env import load_env_files


def _optional(name: str) -> str | None:
    if name not in os.environ:
        return None
    value = os.environ[name]
    if value == "":
        return None
    return value


def _identifier(value: str, label: str) -> str:
    if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", value) is None:
        raise RuntimeError(f"{label} must be an identifier")
    return value


@dataclass(frozen=True)
class Settings:
    influx_url: str
    database: str
    measurement: str
    user: str | None
    password: str | None
    threshold: float
    slot_seconds: int

    @property
    def auth(self) -> tuple[str, str] | None:
        if self.user and self.password:
            return (self.user, self.password)
        return None


def get_settings() -> Settings:
    load_env_files()
    url = (os.environ.get("INFLUX_URL") or DEFAULT_INFLUX_URL).strip().rstrip("/")
    database = os.environ.get("INFLUX_DATABASE") or os.environ.get("INFLUX_DB") or DEFAULT_DATABASE
    measurement = _identifier(os.environ.get("INFLUX_MEASUREMENT") or MEASUREMENT, "INFLUX_MEASUREMENT")
    threshold = _finite_float("AVAILABILITY_THRESHOLD", DEFAULT_THRESHOLD)
    slot_seconds = _positive_int("AVAILABILITY_SLOT_SECONDS", DEFAULT_SLOT_SECONDS)
    return Settings(
        influx_url=url,
        database=database.strip() or DEFAULT_DATABASE,
        measurement=measurement,
        user=_optional("INFLUX_USER"),
        password=_optional("INFLUX_PASSWORD"),
        threshold=threshold,
        slot_seconds=slot_seconds,
    )


def _finite_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw)
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a number") from exc
    if not math.isfinite(value):
        raise RuntimeError(f"{name} must be a finite number")
    return value


def _positive_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise RuntimeError(f"{name} must be an integer") from exc
    if value <= 0:
        raise RuntimeError(f"{name} must be positive")
    return value
