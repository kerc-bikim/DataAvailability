"""Station groups saved on the API host. InfluxDB is not written."""

import json
import re
from pathlib import Path

from pydantic import BaseModel, Field, field_validator

_STATION = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class StationGroup(BaseModel):
    id: str
    name: str
    stations: list[str] = Field(default_factory=list)

    @field_validator("id")
    @classmethod
    def check_id(cls, value: str) -> str:
        text = value.strip()
        if _ID.fullmatch(text) is None:
            raise ValueError("group id is invalid")
        return text

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        text = value.strip()
        if not text or len(text) > 80:
            raise ValueError("group name is required")
        return text

    @field_validator("stations")
    @classmethod
    def check_stations(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for item in value:
            code = item.strip()
            if _STATION.fullmatch(code) is None:
                raise ValueError(f"invalid station code: {item}")
            if code not in seen:
                seen.add(code)
                cleaned.append(code)
        if len(cleaned) > 2000:
            raise ValueError("a group has too many stations")
        return cleaned


class StationGroupDocument(BaseModel):
    groups: list[StationGroup] = Field(default_factory=list)

    @field_validator("groups")
    @classmethod
    def unique_ids(cls, value: list[StationGroup]) -> list[StationGroup]:
        if len(value) > 100:
            raise ValueError("too many groups")
        ids = [group.id for group in value]
        if len(ids) != len(set(ids)):
            raise ValueError("group ids must be unique")
        return value


def default_groups_path() -> Path:
    return Path(__file__).resolve().parent.parent / "data" / "station-groups.json"


class GroupStore:
    def __init__(self, path: Path) -> None:
        self.path = path

    def load(self) -> StationGroupDocument:
        if not self.path.exists():
            return StationGroupDocument()
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise ValueError("saved groups could not be read") from exc
        return StationGroupDocument.model_validate(raw)

    def save(self, document: StationGroupDocument) -> StationGroupDocument:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = document.model_dump()
        self.path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return document
