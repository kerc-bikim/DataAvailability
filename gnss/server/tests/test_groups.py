"""Station catalog and saved groups. No live InfluxDB."""

from app.api import get_group_store
from app.groups import GroupStore
from app.main import app


def test_station_catalog_lists_every_tag(api) -> None:
    client, fake = api(["SUWN", "HDBG", "HDBG"], {})
    response = client.get("/api/stations")
    assert response.status_code == 200
    assert response.json() == {"stations": ["HDBG", "SUWN"]}
    assert 'SHOW TAG VALUES FROM Data_availability WITH KEY = "station"' in fake.queries[0]
    assert "WHERE" not in fake.queries[0]


def test_groups_round_trip(api, tmp_path) -> None:
    client, _fake = api([], {})
    store = GroupStore(tmp_path / "groups.json")
    app.dependency_overrides[get_group_store] = lambda: store
    try:
        assert client.get("/api/station-groups").json() == {"groups": []}
        saved = client.put(
            "/api/station-groups",
            json={
                "groups": [
                    {"id": "west", "name": "서해", "stations": ["HDBG", "HDBG", "SUWN"]},
                ]
            },
        )
        assert saved.status_code == 200
        body = saved.json()
        assert body["groups"][0]["stations"] == ["HDBG", "SUWN"]
        assert client.get("/api/station-groups").json() == body
        rejected = client.put(
            "/api/station-groups",
            json={"groups": [{"id": "bad id", "name": "x", "stations": ["HDBG"]}]},
        )
        assert rejected.status_code == 422
    finally:
        app.dependency_overrides.clear()
