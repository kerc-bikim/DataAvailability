"""HTTP API. The browser never talks to InfluxDB directly."""

import math
from dataclasses import dataclass
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from app.config import Settings, get_settings
from app.groups import GroupStore, StationGroupDocument, default_groups_path
from app.influx import InfluxQLClient, InfluxQueryError, list_all_stations, load_window
from app.models import AvailabilityResponse, SummaryResponse
from app.service import (
    availability_response,
    build_rows,
    normalize_orderby,
    summarize,
)
from app.timeutil import as_unix, format_time, parse_window

router = APIRouter()


@dataclass(frozen=True)
class Filters:
    sta: str
    start: datetime
    end: datetime
    threshold: float
    orderby: str


def get_influx() -> InfluxQLClient:
    return InfluxQLClient(get_settings())


def get_group_store() -> GroupStore:
    return GroupStore(default_groups_path())


def get_filters(
    sta: str = "",
    start: str = Query(..., description="Window start, UTC"),
    end: str = Query(..., description="Window end, UTC, exclusive"),
    threshold: float | None = None,
    orderby: str = "station",
    settings: Settings = Depends(get_settings),
) -> Filters:
    try:
        start_dt, end_dt = parse_window(start, end)
        chosen = settings.threshold if threshold is None else float(threshold)
        if not math.isfinite(chosen):
            raise ValueError("threshold must be a finite number")
        order = normalize_orderby(orderby)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Filters(sta=sta, start=start_dt, end=end_dt, threshold=chosen, orderby=order)


@router.get("/api/stations")
def list_stations(client: InfluxQLClient = Depends(get_influx)) -> dict[str, list[str]]:
    try:
        return {"stations": list_all_stations(client, get_settings())}
    except InfluxQueryError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/api/station-groups", response_model=StationGroupDocument)
def read_groups(store: GroupStore = Depends(get_group_store)) -> StationGroupDocument:
    try:
        return store.load()
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.put("/api/station-groups", response_model=StationGroupDocument)
def write_groups(
    document: StationGroupDocument,
    store: GroupStore = Depends(get_group_store),
) -> StationGroupDocument:
    try:
        return store.save(document)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/api/availability/query", response_model=AvailabilityResponse)
def availability_query(
    filters: Filters = Depends(get_filters),
    settings: Settings = Depends(get_settings),
    client: InfluxQLClient = Depends(get_influx),
) -> AvailabilityResponse:
    return _respond(filters, settings, client, extent=False)


@router.get("/api/availability/extent", response_model=AvailabilityResponse)
def availability_extent(
    filters: Filters = Depends(get_filters),
    settings: Settings = Depends(get_settings),
    client: InfluxQLClient = Depends(get_influx),
) -> AvailabilityResponse:
    return _respond(filters, settings, client, extent=True)


@router.get("/api/availability/summary", response_model=SummaryResponse)
def availability_summary(
    filters: Filters = Depends(get_filters),
    settings: Settings = Depends(get_settings),
    client: InfluxQLClient = Depends(get_influx),
) -> SummaryResponse:
    rows = _rows(filters, settings, client, extent=False)
    return summarize(
        rows,
        start=format_time(filters.start),
        end=format_time(filters.end),
        threshold=filters.threshold,
    )


def _respond(
    filters: Filters,
    settings: Settings,
    client: InfluxQLClient,
    *,
    extent: bool,
) -> AvailabilityResponse:
    rows = _rows(filters, settings, client, extent=extent)
    return availability_response(
        rows,
        start=format_time(filters.start),
        end=format_time(filters.end),
        threshold=filters.threshold,
        slot_seconds=settings.slot_seconds,
        orderby=filters.orderby,
    )


def _rows(
    filters: Filters,
    settings: Settings,
    client: InfluxQLClient,
    *,
    extent: bool,
):
    try:
        stations, points = load_window(
            client, settings, filters.sta, filters.start, filters.end
        )
        return build_rows(
            stations,
            points,
            sta=filters.sta,
            threshold=filters.threshold,
            slot_seconds=settings.slot_seconds,
            orderby=filters.orderby,
            extent=extent,
            window_start=as_unix(filters.start),
            window_end=as_unix(filters.end),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except InfluxQueryError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
