"""HTTP API. The browser never talks to InfluxDB directly."""

import math
from dataclasses import dataclass
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from app.config import Settings, get_settings
from app.gaps import gap_list_response, period_window
from app.groups import GroupStore, StationGroupDocument, default_groups_path
from app.influx import InfluxQLClient, InfluxQueryError, list_all_stations, load_window
from app.models import AvailabilityResponse, GapListResponse, SummaryResponse
from app.rates import build_rate_table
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


@router.get("/api/availability/gaps", response_model=GapListResponse)
def availability_gaps(
    year: int | None = None,
    period: str | None = None,
    start: str | None = None,
    end: str | None = None,
    sta: str = "",
    group: str = "",
    settings: Settings = Depends(get_settings),
    client: InfluxQLClient = Depends(get_influx),
    store: GroupStore = Depends(get_group_store),
) -> GapListResponse:
    try:
        window, chosen_year, chosen_period = _gap_window(year, period, start, end)
        stations, group_id, group_name = _gap_stations(store, sta, group)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if stations == "" and group_id is not None:
        rows = []
    else:
        filters = Filters(
            sta=stations,
            start=window[0],
            end=window[1],
            threshold=settings.threshold,
            orderby="station",
        )
        rows = _rows(filters, settings, client, extent=False)
    return gap_list_response(
        rows,
        start=window[0],
        end=window[1],
        year=chosen_year,
        period=chosen_period,
        group=group_id,
        group_name=group_name,
    )


def _gap_window(
    year: int | None, period: str | None, start: str | None, end: str | None
) -> tuple[tuple[datetime, datetime], int | None, str | None]:
    has_period = year is not None or (period is not None and period != "")
    has_range = bool(start or end)
    if has_period and has_range:
        raise ValueError("year와 period, 또는 start와 end 중 하나만 보내세요.")
    if has_period:
        if year is None or period is None or period == "":
            raise ValueError("year와 period가 모두 필요합니다.")
        start_dt, end_dt, chosen = period_window(year, period)
        return (start_dt, end_dt), year, chosen
    if start and end:
        return parse_window(start, end), None, None
    raise ValueError("year와 period, 또는 start와 end가 필요합니다.")


def _gap_stations(store: GroupStore, sta: str, group: str) -> tuple[str, str | None, str | None]:
    chosen_sta = sta.strip()
    chosen_group = group.strip()
    if chosen_sta and chosen_group:
        raise ValueError("group 또는 sta 중 하나만 보내세요.")
    if chosen_group:
        document = store.load()
        match = next((item for item in document.groups if item.id == chosen_group), None)
        if match is None:
            raise LookupError("그룹을 찾지 못했습니다.")
        if not match.stations:
            return "", match.id, match.name
        return ",".join(match.stations), match.id, match.name
    if not chosen_sta:
        raise ValueError("group 또는 sta가 필요합니다.")
    return chosen_sta, None, None


@router.get("/api/availability/rates")
def availability_rates(
    year: int | None = None,
    period: str | None = None,
    start: str | None = None,
    end: str | None = None,
    sta: str = "",
    group: str = "",
    settings: Settings = Depends(get_settings),
    client: InfluxQLClient = Depends(get_influx),
    store: GroupStore = Depends(get_group_store),
) -> dict:
    try:
        window, chosen_year, chosen_period = _gap_window(year, period, start, end)
        stations, group_id, group_name = _gap_stations(store, sta, group)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if stations == "" and group_id is not None:
        rows = []
    else:
        filters = Filters(
            sta=stations,
            start=window[0],
            end=window[1],
            threshold=settings.threshold,
            orderby="station",
        )
        rows = _rows(filters, settings, client, extent=False)
    table = build_rate_table(rows, window[0], window[1])
    name = group_name if group_name is not None else (sta.strip() or None)
    return {
        "year": chosen_year,
        "period": chosen_period,
        "group": group_id,
        "groupName": name,
        "start": format_time(window[0]),
        "end": format_time(window[1]),
        "columns": table["columns"],
        "columnRanges": [
            {
                "label": item["label"],
                "start": format_time(item["start"]),
                "end": format_time(item["end"]),
            }
            for item in table["columnRanges"]
        ],
        "periodTitle": table["periodTitle"],
        "average": table["average"],
        "groupAverage": table["groupAverage"],
        "stations": [
            {
                "station": row.station,
                "cells": cells,
                "timespans": [span.model_dump() for span in row.timespans],
            }
            for row, cells in zip(table["stations"], table["cells"], strict=True)
        ],
    }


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
