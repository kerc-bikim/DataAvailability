"""Month and period reception rates from stored hourly bars.

The mean matches the GNSS table: hours with a stored value count, including 0%.
Hours with no point are left out. A missing month stays null.
"""

from dataclasses import dataclass
from datetime import datetime, timezone

from app.models import StationAvailability, TimeSpan
from app.timeutil import parse_time


@dataclass(frozen=True)
class RateColumn:
    label: str
    start: datetime
    end: datetime


def column_specs(start: datetime, end: datetime) -> tuple[list[RateColumn], str]:
    specs: list[RateColumn] = []
    cursor = datetime(start.year, start.month, 1, tzinfo=timezone.utc)
    while cursor < end:
        if cursor.month == 12:
            nxt = datetime(cursor.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            nxt = datetime(cursor.year, cursor.month + 1, 1, tzinfo=timezone.utc)
        col_start = max(cursor, start)
        col_end = min(nxt, end)
        if col_end > col_start:
            specs.append(RateColumn(f"{cursor.month}월", col_start, col_end))
        cursor = nxt
    label, title = period_label(start, end)
    specs.append(RateColumn(label, start, end))
    return specs, title


def period_label(start: datetime, end: datetime) -> tuple[str, str]:
    start = start.astimezone(timezone.utc)
    end = end.astimezone(timezone.utc)
    year_start = datetime(start.year, 1, 1, tzinfo=timezone.utc)
    year_end = datetime(start.year + 1, 1, 1, tzinfo=timezone.utc)
    if start == year_start and end == year_end:
        return "전체", "그룹 평균 연간 수신율"
    for quarter in (1, 2, 3, 4):
        month = (quarter - 1) * 3 + 1
        quarter_start = datetime(start.year, month, 1, tzinfo=timezone.utc)
        if month == 10:
            quarter_end = datetime(start.year + 1, 1, 1, tzinfo=timezone.utc)
        else:
            quarter_end = datetime(start.year, month + 3, 1, tzinfo=timezone.utc)
        if start == quarter_start and end == quarter_end:
            return f"Q{quarter}", "그룹 평균 분기 수신율"
    return "구간", "그룹 평균 수신율"


def stored_mean(spans: list[TimeSpan], start: datetime, end: datetime) -> float | None:
    start_s = start.timestamp()
    end_s = end.timestamp()
    weight = 0.0
    total = 0.0
    for span in spans:
        if span.value is None:
            continue
        span_start = parse_time(span.start).timestamp()
        span_end = parse_time(span.end).timestamp()
        overlap = max(0.0, min(span_end, end_s) - max(span_start, start_s))
        if overlap <= 0:
            continue
        total += span.value * overlap
        weight += overlap
    if weight <= 0:
        return None
    return total / weight


def mean_of(values: list[float | None]) -> float | None:
    present = [value for value in values if value is not None]
    if not present:
        return None
    return sum(present) / len(present)


def build_rate_table(
    rows: list[StationAvailability], start: datetime, end: datetime
) -> dict:
    specs, title = column_specs(start, end)
    ordered = sorted(rows, key=lambda row: row.station)
    cell_rows: list[list[float | None]] = []
    for row in ordered:
        cell_rows.append([stored_mean(row.timespans, spec.start, spec.end) for spec in specs])
    average = [mean_of([cells[index] for cells in cell_rows]) for index in range(len(specs))]
    return {
        "columns": [spec.label for spec in specs],
        "columnRanges": [
            {"label": spec.label, "start": spec.start, "end": spec.end} for spec in specs
        ],
        "periodTitle": title,
        "stations": ordered,
        "cells": cell_rows,
        "average": average,
        "groupAverage": average[-1] if average else None,
    }
