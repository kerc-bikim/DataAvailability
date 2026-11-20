"""UTC parsing and formatting for hourly availability windows."""

from datetime import datetime, timezone


def parse_time(value: str) -> datetime:
    text = value.strip()
    if not text:
        raise ValueError("start and end are required")
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise ValueError(f"invalid time: {value}") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def parse_window(start: str, end: str) -> tuple[datetime, datetime]:
    start_dt = parse_time(start)
    end_dt = parse_time(end)
    if end_dt <= start_dt:
        raise ValueError("end must be after start")
    return start_dt, end_dt


def format_time(value: datetime | int) -> str:
    if isinstance(value, int):
        moment = datetime.fromtimestamp(value, tz=timezone.utc)
    else:
        moment = value.astimezone(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def as_unix(value: datetime | int | float | str) -> int:
    if isinstance(value, bool):
        raise ValueError("invalid timestamp")
    if isinstance(value, datetime):
        return int(value.timestamp())
    if isinstance(value, (int, float)):
        return int(value)
    if isinstance(value, str):
        text = value.strip()
        if text.lstrip("-").isdigit():
            return int(text)
        return int(parse_time(text).timestamp())
    raise ValueError("invalid timestamp")
