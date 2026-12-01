"""Flat gap list. No live InfluxDB."""

from app.api import get_group_store
from app.groups import GroupStore
from app.main import app

from test_availability import EPOCH, SLOT, hourly

START = "2026-10-27T00:00:00Z"
END = "2026-10-28T00:00:00Z"


def test_period_query_returns_one_missing_hour(api, tmp_path) -> None:
    client, _fake = api(["HDBG"], {"HDBG": hourly([100.0, 100.0, None, 100.0])})
    store = GroupStore(tmp_path / "groups.json")
    app.dependency_overrides[get_group_store] = lambda: store
    client.put(
        "/api/station-groups",
        json={"groups": [{"id": "west", "name": "서해", "stations": ["HDBG"]}]},
    )
    response = client.get("/api/availability/gaps", params={"year": 2026, "period": "4", "group": "west"})
    assert response.status_code == 200
    body = response.json()
    assert body["year"] == 2026
    assert body["period"] == "4"
    assert body["group"] == "west"
    assert body["groupName"] == "서해"
    assert body["start"] == "2026-10-01T00:00:00"
    assert body["end"] == "2027-01-01T00:00:00"
    assert body["gaps"] == [
        {
            "station": "HDBG",
            "channel": "",
            "start": "2026-10-27T02:00:00",
            "end": "2026-10-27T03:00:00",
            "seconds": 3600,
        }
    ]
    assert EPOCH + 2 * SLOT == 1793059200 + 7200


def test_explicit_window_and_station(api) -> None:
    client, _fake = api(["HDBG", "SUWN"], {"HDBG": hourly([100.0, None, 100.0]), "SUWN": hourly([100.0, 100.0, 100.0])})
    response = client.get("/api/availability/gaps", params={"start": START, "end": END, "sta": "HDBG"})
    assert response.status_code == 200
    body = response.json()
    assert body["year"] is None
    assert body["group"] is None
    assert [row["station"] for row in body["gaps"]] == ["HDBG"]
    assert body["gaps"][0]["seconds"] == 3600
    assert "Z" not in body["gaps"][0]["start"]


def test_period_and_range_together_are_rejected(api) -> None:
    client, _fake = api(["HDBG"], {})
    response = client.get(
        "/api/availability/gaps",
        params={"year": 2026, "period": "4", "start": START, "end": END, "sta": "HDBG"},
    )
    assert response.status_code == 400


def test_unknown_group_is_404(api, tmp_path) -> None:
    client, _fake = api(["HDBG"], {})
    app.dependency_overrides[get_group_store] = lambda: GroupStore(tmp_path / "groups.json")
    response = client.get("/api/availability/gaps", params={"year": 2026, "period": "1", "group": "missing"})
    assert response.status_code == 404
