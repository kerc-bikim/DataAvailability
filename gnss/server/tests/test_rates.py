"""Reception-rate table from stored hours. No live InfluxDB."""

from app.api import get_group_store
from app.groups import GroupStore
from app.main import app

from test_availability import hourly

START = "2026-10-27T00:00:00Z"
END = "2026-10-28T00:00:00Z"


def test_quarter_mean_includes_zero_and_skips_empty_months(api, tmp_path) -> None:
    client, _fake = api(["HDBG"], {"HDBG": hourly([0.0, 100.0])})
    store = GroupStore(tmp_path / "groups.json")
    app.dependency_overrides[get_group_store] = lambda: store
    client.put(
        "/api/station-groups",
        json={"groups": [{"id": "west", "name": "서해", "stations": ["HDBG"]}]},
    )
    response = client.get("/api/availability/rates", params={"year": 2026, "period": "4", "group": "west"})
    assert response.status_code == 200
    body = response.json()
    assert body["columns"] == ["10월", "11월", "12월", "Q4"]
    assert body["periodTitle"] == "그룹 평균 분기 수신율"
    assert body["groupName"] == "서해"
    station = body["stations"][0]
    assert station["cells"][0] == 50
    assert station["cells"][1] is None
    assert station["cells"][2] is None
    assert station["cells"][3] == 50
    assert body["groupAverage"] == 50
    assert any(span["value"] == 0 for span in station["timespans"])


def test_missing_hour_is_left_out_of_the_mean(api) -> None:
    client, _fake = api(["HDBG"], {"HDBG": hourly([100.0, None, 100.0])})
    response = client.get("/api/availability/rates", params={"start": START, "end": END, "sta": "HDBG"})
    assert response.status_code == 200
    body = response.json()
    assert body["columns"] == ["10월", "구간"]
    assert body["periodTitle"] == "그룹 평균 수신율"
    assert body["stations"][0]["cells"] == [100, 100]
    assert body["year"] is None
    assert body["group"] is None


def test_period_and_range_together_are_rejected(api) -> None:
    client, _fake = api(["HDBG"], {})
    response = client.get(
        "/api/availability/rates",
        params={"year": 2026, "period": "4", "start": START, "end": END, "sta": "HDBG"},
    )
    assert response.status_code == 400
