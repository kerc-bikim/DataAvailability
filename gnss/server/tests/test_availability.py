"""Availability bars from stored hourly values. No live InfluxDB."""

from datetime import datetime, timezone

import httpx

from app.config import get_settings
from app.contract import QUALITY_COMPLETE, QUALITY_PARTIAL
from app.influx import InfluxQLClient, InfluxQueryError
from app.main import app
from app.service import quality_of
from app.stations import station_influx_regex, station_pattern
from app.api import get_influx
from fastapi.testclient import TestClient

EPOCH = 1793059200
START = "2026-10-27T00:00:00Z"
END = "2026-10-28T00:00:00Z"
SLOT = 3600


def hourly(values: list[float | None], start: int = EPOCH) -> list[list[float]]:
    rows: list[list[float]] = []
    for index, value in enumerate(values):
        if value is None:
            continue
        rows.append([start + index * SLOT, value])
    return rows


def window_params(**extra: str) -> dict[str, str]:
    params = {"start": START, "end": END}
    params.update(extra)
    return params


def test_sample_epoch_is_2026_doy_300() -> None:
    stamp = int(datetime(2026, 10, 27, tzinfo=timezone.utc).timestamp())
    assert stamp == EPOCH


def test_station_regex_matches_the_plan() -> None:
    assert station_influx_regex("HDBG,SUWN") == "/^(HDBG|SUWN)$/"
    assert station_influx_regex("H*") == "/^(H.*)$/"
    assert station_influx_regex("") is None
    assert station_influx_regex("*") is None
    pattern = station_pattern("H*")
    assert pattern is not None
    assert pattern.fullmatch("HDBG")
    assert pattern.fullmatch("SUWN") is None


def test_quality_uses_threshold_on_the_stored_value() -> None:
    assert quality_of(100, 99) == QUALITY_COMPLETE
    assert quality_of(99, 99) == QUALITY_COMPLETE
    assert quality_of(50, 99) == QUALITY_PARTIAL
    assert quality_of(0, 99) == QUALITY_PARTIAL
    assert quality_of(50, 50) == QUALITY_COMPLETE


def test_hdbg_full_day_is_one_green_span(api) -> None:
    client, fake = api(["HDBG"], {"HDBG": hourly([100.00] * 24)})
    response = client.get("/api/availability/query", params=window_params(sta="HDBG"))
    assert response.status_code == 200
    body = response.json()
    assert body["threshold"] == 99
    assert body["slot_seconds"] == 3600
    assert body["orderby"] == "station"
    assert body["start"] == START
    assert body["end"] == END
    assert body["stations"] == [
        {
            "station": "HDBG",
            "value_min": 100.0,
            "value_max": 100.0,
            "gap_count": 0,
            "longest_gap_s": 0,
            "timespans": [
                {
                    "start": "2026-10-27T00:00:00Z",
                    "end": "2026-10-28T00:00:00Z",
                    "quality": "C",
                    "hours": 24,
                    "value": 100.0,
                }
            ],
            "gaps": [],
        }
    ]
    select = next(query for query in fake.queries if query.startswith("SELECT"))
    assert select == (
        "SELECT value FROM Data_availability "
        "WHERE time >= '2026-10-27T00:00:00Z' AND time < '2026-10-28T00:00:00Z' "
        "AND station =~ /^(HDBG)$/ GROUP BY station"
    )
    lowered = select.lower()
    for forbidden in ("mean(", "sum(", "count(", "stddev(", "percentile("):
        assert forbidden not in lowered
    show = next(query for query in fake.queries if query.startswith("SHOW"))
    assert show == (
        'SHOW TAG VALUES FROM Data_availability WITH KEY = "station" '
        "WHERE station =~ /^(HDBG)$/"
    )


def test_missing_hour_is_a_gap_and_not_zero(api) -> None:
    values: list[float | None] = [100.00] * 24
    values[2] = None
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    response = client.get("/api/availability/query", params=window_params(sta="HDBG"))
    row = response.json()["stations"][0]
    assert row["value_min"] == 100
    assert row["value_max"] == 100
    assert row["gap_count"] == 1
    assert row["longest_gap_s"] == 3600
    assert row["timespans"] == [
        {
            "start": "2026-10-27T00:00:00Z",
            "end": "2026-10-27T02:00:00Z",
            "quality": "C",
            "hours": 2,
            "value": 100.0,
        },
        {
            "start": "2026-10-27T03:00:00Z",
            "end": "2026-10-28T00:00:00Z",
            "quality": "C",
            "hours": 21,
            "value": 100.0,
        },
    ]
    assert row["gaps"] == [
        {
            "start": "2026-10-27T02:00:00Z",
            "end": "2026-10-27T03:00:00Z",
            "hours": 1,
        }
    ]
    assert all(span["value"] != 0 for span in row["timespans"])
    summary = client.get("/api/availability/summary", params=window_params(sta="HDBG"))
    assert summary.status_code == 200
    assert summary.json() == {
        "start": START,
        "end": END,
        "threshold": 99.0,
        "station_count": 1,
        "stations_with_data": 1,
        "stations_below_threshold": 0,
        "gap_count": 1,
    }


def test_stored_value_50_is_its_own_partial_span(api) -> None:
    values = [100.00] * 24
    values[5] = 50.0
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    response = client.get(
        "/api/availability/query",
        params=window_params(sta="HDBG", threshold="99"),
    )
    row = response.json()["stations"][0]
    assert row["gaps"] == []
    assert row["value_min"] == 50
    assert row["value_max"] == 100
    assert row["timespans"] == [
        {
            "start": "2026-10-27T00:00:00Z",
            "end": "2026-10-27T05:00:00Z",
            "quality": "C",
            "hours": 5,
            "value": 100.0,
        },
        {
            "start": "2026-10-27T05:00:00Z",
            "end": "2026-10-27T06:00:00Z",
            "quality": "P",
            "hours": 1,
            "value": 50.0,
        },
        {
            "start": "2026-10-27T06:00:00Z",
            "end": "2026-10-28T00:00:00Z",
            "quality": "C",
            "hours": 18,
            "value": 100.0,
        },
    ]
    summary = client.get("/api/availability/summary", params=window_params(sta="HDBG"))
    assert summary.json()["stations_below_threshold"] == 1
    assert summary.json()["gap_count"] == 0

    lowered = client.get(
        "/api/availability/query",
        params=window_params(sta="HDBG", threshold="50"),
    )
    partial = lowered.json()["stations"][0]["timespans"][1]
    assert partial["value"] == 50
    assert partial["quality"] == "C"


def test_stored_zero_is_a_gap_and_stays_in_the_rate_span(api) -> None:
    values = [100.00] * 24
    values[5] = 0.0
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    row = client.get("/api/availability/query", params=window_params(sta="HDBG")).json()[
        "stations"
    ][0]
    assert row["gap_count"] == 1
    assert row["gaps"] == [
        {
            "start": "2026-10-27T05:00:00Z",
            "end": "2026-10-27T06:00:00Z",
            "hours": 1,
        }
    ]
    assert row["value_min"] == 0
    assert row["value_max"] == 100
    assert row["timespans"][1] == {
        "start": "2026-10-27T05:00:00Z",
        "end": "2026-10-27T06:00:00Z",
        "quality": "P",
        "hours": 1,
        "value": 0.0,
    }


def test_zero_hour_joins_a_neighboring_missing_hour(api) -> None:
    values: list[float | None] = [100.00] * 24
    values[4] = None
    values[5] = 0.0
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    row = client.get("/api/availability/query", params=window_params(sta="HDBG")).json()[
        "stations"
    ][0]
    assert row["gaps"] == [
        {
            "start": "2026-10-27T04:00:00Z",
            "end": "2026-10-27T06:00:00Z",
            "hours": 2,
        }
    ]
    assert row["timespans"][1]["value"] == 0.0


def test_extent_hides_internal_gap_without_filling_zero(api) -> None:
    values: list[float | None] = [100.00] * 24
    values[2] = None
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    row = client.get("/api/availability/extent", params=window_params(sta="HDBG")).json()[
        "stations"
    ][0]
    assert row["timespans"] == [
        {
            "start": "2026-10-27T00:00:00Z",
            "end": "2026-10-28T00:00:00Z",
            "quality": "C",
            "hours": 24,
            "value": 100.0,
        }
    ]
    assert row["value_min"] == 100
    assert row["value_max"] == 100
    assert row["gap_count"] == 1
    assert row["gaps"][0]["hours"] == 1


def test_extent_mixed_values_report_min_max(api) -> None:
    values = [100.00] * 24
    values[5] = 50.0
    client, _fake = api(["HDBG"], {"HDBG": hourly(values)})
    row = client.get("/api/availability/extent", params=window_params(sta="HDBG")).json()[
        "stations"
    ][0]
    assert len(row["timespans"]) == 1
    assert row["timespans"][0]["value"] is None
    assert row["timespans"][0]["quality"] == "P"
    assert row["timespans"][0]["start"] == START
    assert row["timespans"][0]["end"] == END
    assert row["value_min"] == 50
    assert row["value_max"] == 100


def test_tag_without_points_is_an_empty_lane(api) -> None:
    client, _fake = api(["HDBG", "SUWN"], {"HDBG": hourly([100.00] * 24)})
    body = client.get("/api/availability/query", params=window_params()).json()
    by_station = {row["station"]: row for row in body["stations"]}
    assert set(by_station) == {"HDBG", "SUWN"}
    assert by_station["SUWN"]["timespans"] == []
    assert by_station["SUWN"]["gaps"] == []
    assert by_station["SUWN"]["value_min"] is None
    assert by_station["SUWN"]["value_max"] is None
    assert by_station["SUWN"]["gap_count"] == 0
    summary = client.get("/api/availability/summary", params=window_params()).json()
    assert summary["station_count"] == 2
    assert summary["stations_with_data"] == 1
    assert summary["stations_below_threshold"] == 0
    assert summary["gap_count"] == 0


def test_wildcard_and_order(api) -> None:
    points = {
        "HDBG": hourly([100.00] * 24),
        "SUWN": [[EPOCH, 50.0], [EPOCH + 2 * SLOT, 50.0]],
        "AAAA": [[EPOCH, 100.0]],
    }
    client, fake = api(["AAAA", "HDBG", "SUWN"], points)
    wildcard = client.get("/api/availability/query", params=window_params(sta="H*")).json()
    assert [row["station"] for row in wildcard["stations"]] == ["HDBG"]
    select = next(query for query in fake.queries if query.startswith("SELECT"))
    assert "station =~ /^(H.*)$/" in select

    by_station = client.get(
        "/api/availability/query", params=window_params(orderby="station")
    ).json()
    assert [row["station"] for row in by_station["stations"]] == ["AAAA", "HDBG", "SUWN"]

    by_value = client.get(
        "/api/availability/query", params=window_params(orderby="value")
    ).json()
    assert [row["station"] for row in by_value["stations"]] == ["SUWN", "AAAA", "HDBG"]

    by_gaps = client.get(
        "/api/availability/query", params=window_params(orderby="gaps")
    ).json()
    gaps = {row["station"]: row["gap_count"] for row in by_gaps["stations"]}
    assert gaps["SUWN"] == 1
    assert gaps["AAAA"] == 0
    assert [row["station"] for row in by_gaps["stations"]] == ["AAAA", "HDBG", "SUWN"]


def test_rejects_bad_window_and_order(api) -> None:
    client, fake = api(["HDBG"], {"HDBG": hourly([100.00])})
    backwards = client.get(
        "/api/availability/query",
        params={"sta": "HDBG", "start": END, "end": START},
    )
    assert backwards.status_code == 400
    assert fake.queries == []
    invalid = client.get(
        "/api/availability/query",
        params=window_params(orderby="network"),
    )
    assert invalid.status_code == 400
    bad_time = client.get(
        "/api/availability/query",
        params={"start": "yesterday", "end": END},
    )
    assert bad_time.status_code == 400


def test_multi_station_regex_matches_the_plan(api) -> None:
    client, fake = api(
        ["HDBG", "SUWN"],
        {"HDBG": [[EPOCH, 100.00]], "SUWN": [[EPOCH, 100.00]]},
    )
    response = client.get(
        "/api/availability/query", params=window_params(sta="HDBG,SUWN")
    )
    assert response.status_code == 200
    assert [row["station"] for row in response.json()["stations"]] == ["HDBG", "SUWN"]
    select = next(query for query in fake.queries if query.startswith("SELECT"))
    assert "station =~ /^(HDBG|SUWN)$/" in select


def test_influx_error_is_502() -> None:
    class Boom:
        def query(self, _influxql: str) -> dict:
            raise InfluxQueryError("database not found")

    app.dependency_overrides[get_influx] = lambda: Boom()
    try:
        client = TestClient(app)
        response = client.get("/api/availability/query", params=window_params())
        assert response.status_code == 502
        assert response.json()["detail"] == "database not found"
    finally:
        app.dependency_overrides.clear()


def test_query_uses_defaults_and_auth_only_when_both_set(monkeypatch) -> None:
    captured: dict = {}

    class Dummy:
        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"results": [{}]}

    def fake_get(url, params, auth, timeout):
        captured["url"] = url
        captured["params"] = params
        captured["auth"] = auth
        captured["timeout"] = timeout
        return Dummy()

    monkeypatch.setattr(httpx, "get", fake_get)
    InfluxQLClient(get_settings()).query("SELECT value FROM Data_availability")
    assert captured["url"] == "http://210.98.8.98:8086/query"
    assert captured["params"]["db"] == "telegraf"
    assert captured["params"]["epoch"] == "s"
    assert captured["auth"] is None

    monkeypatch.setenv("INFLUX_USER", "reader")
    InfluxQLClient(get_settings()).query("SELECT value FROM Data_availability")
    assert captured["auth"] is None

    monkeypatch.setenv("INFLUX_PASSWORD", "secret")
    InfluxQLClient(get_settings()).query("SELECT value FROM Data_availability")
    assert captured["auth"] == ("reader", "secret")
