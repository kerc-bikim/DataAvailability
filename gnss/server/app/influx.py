"""InfluxQL client for InfluxDB 1.11. Reads stored points; it does not write."""

import math
from datetime import datetime

import httpx

from app.config import Settings, get_settings
from app.contract import FIELD_VALUE, TAG_STATION
from app.stations import station_influx_regex
from app.timeutil import as_unix, format_time


class InfluxQueryError(Exception):
    """The database rejected the query or could not be reached."""


class InfluxQLClient:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def query(self, influxql: str) -> dict:
        url = self.settings.influx_url.rstrip("/") + "/query"
        params = {"db": self.settings.database, "q": influxql, "epoch": "s"}
        try:
            response = httpx.get(url, params=params, auth=self.settings.auth, timeout=30.0)
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            raise InfluxQueryError(f"InfluxDB returned HTTP {exc.response.status_code}") from exc
        except httpx.HTTPError as exc:
            raise InfluxQueryError("InfluxDB query failed") from exc
        try:
            payload = response.json()
        except ValueError as exc:
            raise InfluxQueryError("InfluxDB returned non-JSON") from exc
        if not isinstance(payload, dict):
            raise InfluxQueryError("InfluxDB returned non-JSON")
        for result in payload.get("results", []):
            if isinstance(result, dict) and result.get("error"):
                raise InfluxQueryError(str(result["error"]))
        return payload


def list_all_stations(client: InfluxQLClient, settings: Settings) -> list[str]:
    """Every station tag stored on the measurement, including hours outside the query window."""
    show = f'SHOW TAG VALUES FROM {settings.measurement} WITH KEY = "{TAG_STATION}"'
    return sorted(set(parse_stations(client.query(show))))


def load_window(
    client: InfluxQLClient,
    settings: Settings,
    sta: str,
    start: datetime,
    end: datetime,
) -> tuple[list[str], dict[str, list[tuple[int, float]]]]:
    regex = station_influx_regex(sta)
    measurement = settings.measurement
    start_text = format_time(start)
    end_text = format_time(end)
    where = f"time >= '{start_text}' AND time < '{end_text}'"
    if regex:
        where += f" AND {TAG_STATION} =~ {regex}"
    select = (
        f"SELECT {FIELD_VALUE} FROM {measurement} WHERE {where} GROUP BY {TAG_STATION}"
    )
    show = f'SHOW TAG VALUES FROM {measurement} WITH KEY = "{TAG_STATION}"'
    if regex:
        show += f" WHERE {TAG_STATION} =~ {regex}"
    stations = parse_stations(client.query(show))
    points = parse_points(client.query(select))
    return stations, points


def parse_stations(payload: dict) -> list[str]:
    stations: list[str] = []
    for result in payload.get("results", []):
        for series in result.get("series") or []:
            columns = series.get("columns") or []
            try:
                index = columns.index("value")
            except ValueError:
                continue
            for row in series.get("values") or []:
                if row[index] is not None:
                    stations.append(str(row[index]))
    return stations


def parse_points(payload: dict) -> dict[str, list[tuple[int, float]]]:
    grouped: dict[str, list[tuple[int, float]]] = {}
    for result in payload.get("results", []):
        for series in result.get("series") or []:
            station = (series.get("tags") or {}).get(TAG_STATION)
            if not station:
                continue
            columns = series.get("columns") or []
            try:
                time_index = columns.index("time")
                value_index = columns.index(FIELD_VALUE)
            except ValueError:
                continue
            bucket = grouped.setdefault(str(station), [])
            for row in series.get("values") or []:
                raw_value = row[value_index]
                if not _finite(raw_value):
                    continue
                bucket.append((as_unix(row[time_index]), float(raw_value)))
    return grouped


def _finite(value: object) -> bool:
    if isinstance(value, bool) or value is None:
        return False
    if isinstance(value, (int, float)):
        return math.isfinite(float(value))
    if isinstance(value, str):
        try:
            return math.isfinite(float(value))
        except ValueError:
            return False
    return False
