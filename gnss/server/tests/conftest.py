"""Fixtures that never open a socket to InfluxDB."""

import pytest
from fastapi.testclient import TestClient

from app.api import get_influx
from app.main import app

ENV_KEYS = (
    "INFLUX_URL",
    "INFLUX_DATABASE",
    "INFLUX_DB",
    "INFLUX_MEASUREMENT",
    "INFLUX_USER",
    "INFLUX_PASSWORD",
    "AVAILABILITY_THRESHOLD",
    "AVAILABILITY_SLOT_SECONDS",
)


class FakeInflux:
    """Stand-in for InfluxQLClient.query."""

    def __init__(self, stations: list[str], points: dict[str, list[list[float]]]) -> None:
        self.stations = stations
        self.points = points
        self.queries: list[str] = []

    def query(self, influxql: str) -> dict:
        self.queries.append(influxql)
        if "SHOW TAG VALUES" in influxql.upper():
            return {
                "results": [
                    {
                        "series": [
                            {
                                "name": "Data_availability",
                                "columns": ["key", "value"],
                                "values": [["station", name] for name in self.stations],
                            }
                        ]
                    }
                ]
            }
        return {
            "results": [
                {
                    "series": [
                        {
                            "name": "Data_availability",
                            "tags": {"station": name},
                            "columns": ["time", "value"],
                            "values": values,
                        }
                        for name, values in self.points.items()
                    ]
                }
            ]
        }


@pytest.fixture(autouse=True)
def clear_influx_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


@pytest.fixture
def api():
    def _make(stations: list[str], points: dict[str, list[list[float]]]):
        fake = FakeInflux(stations, points)
        app.dependency_overrides[get_influx] = lambda: fake
        return TestClient(app), fake

    yield _make
    app.dependency_overrides.clear()
