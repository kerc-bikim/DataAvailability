"""Group stored hourly values into bars and gaps.

The reception percent is the stored `value`. This module does not recompute it.
"""

from app.contract import ORDER_GAPS, ORDER_STATION, ORDER_VALUE, QUALITY_COMPLETE, QUALITY_PARTIAL
from app.models import AvailabilityResponse, Gap, StationAvailability, SummaryResponse, TimeSpan
from app.stations import station_pattern
from app.timeutil import as_unix, format_time


def quality_of(value: float, threshold: float) -> str:
    if value >= threshold:
        return QUALITY_COMPLETE
    return QUALITY_PARTIAL


def normalize_orderby(orderby: str | None) -> str:
    key = (orderby or ORDER_STATION).strip().lower()
    aliases = {
        "station": ORDER_STATION,
        "sta": ORDER_STATION,
        "code": ORDER_STATION,
        "value": ORDER_VALUE,
        "rate": ORDER_VALUE,
        "reception": ORDER_VALUE,
        "gaps": ORDER_GAPS,
        "gap": ORDER_GAPS,
        "gap_count": ORDER_GAPS,
    }
    if key not in aliases:
        raise ValueError("orderby must be station, value, or gaps")
    return aliases[key]


def build_rows(
    stations: list[str],
    points: dict[str, list[tuple[int, float]]],
    *,
    sta: str,
    threshold: float,
    slot_seconds: int,
    orderby: str,
    extent: bool,
    window_start: int,
    window_end: int,
) -> list[StationAvailability]:
    pattern = station_pattern(sta)
    names = set(stations)
    names.update(points)
    if pattern is not None:
        names = {name for name in names if pattern.fullmatch(name)}
    rows = [
        _station_row(
            name,
            points.get(name, []),
            threshold=threshold,
            slot_seconds=slot_seconds,
            extent=extent,
            window_start=window_start,
            window_end=window_end,
        )
        for name in names
    ]
    return _sort_rows(rows, orderby)


def availability_response(
    rows: list[StationAvailability],
    *,
    start: str,
    end: str,
    threshold: float,
    slot_seconds: int,
    orderby: str,
) -> AvailabilityResponse:
    return AvailabilityResponse(
        start=start,
        end=end,
        threshold=threshold,
        slot_seconds=slot_seconds,
        orderby=orderby,
        stations=rows,
    )


def summarize(
    rows: list[StationAvailability],
    *,
    start: str,
    end: str,
    threshold: float,
) -> SummaryResponse:
    return SummaryResponse(
        start=start,
        end=end,
        threshold=threshold,
        station_count=len(rows),
        stations_with_data=sum(row.value_min is not None for row in rows),
        stations_below_threshold=sum(
            row.value_min is not None and row.value_min < threshold for row in rows
        ),
        gap_count=sum(row.gap_count for row in rows),
    )


def _station_row(
    station: str,
    points: list[tuple[int, float]],
    *,
    threshold: float,
    slot_seconds: int,
    extent: bool,
    window_start: int,
    window_end: int,
) -> StationAvailability:
    slots = _index_slots(points, slot_seconds, window_start, window_end)
    if not slots:
        return StationAvailability(station=station)
    timespans, missing = _walk(slots, threshold, slot_seconds)
    gaps = _reception_gaps(timespans, missing, slot_seconds)
    values = list(slots.values())
    value_min = min(values)
    value_max = max(values)
    if extent:
        timespans = [_extent_span(slots, threshold, slot_seconds)]
    longest = max((gap.hours * slot_seconds for gap in gaps), default=0)
    return StationAvailability(
        station=station,
        value_min=value_min,
        value_max=value_max,
        gap_count=len(gaps),
        longest_gap_s=longest,
        timespans=timespans,
        gaps=gaps,
    )


def _index_slots(
    points: list[tuple[int, float]],
    slot_seconds: int,
    window_start: int,
    window_end: int,
) -> dict[int, float]:
    chosen: dict[int, tuple[int, float]] = {}
    for timestamp, value in points:
        if timestamp < window_start or timestamp >= window_end:
            continue
        slot = timestamp - (timestamp % slot_seconds)
        previous = chosen.get(slot)
        if previous is None or timestamp >= previous[0]:
            chosen[slot] = (timestamp, value)
    return {slot: value for slot, (_, value) in chosen.items()}


def _walk(
    slots: dict[int, float], threshold: float, slot_seconds: int
) -> tuple[list[TimeSpan], list[Gap]]:
    first = min(slots)
    last = max(slots)
    spans: list[TimeSpan] = []
    gaps: list[Gap] = []
    span_start: int | None = None
    span_value: float | None = None
    span_hours = 0
    gap_start: int | None = None
    gap_hours = 0

    def finish_span() -> None:
        nonlocal span_start, span_value, span_hours
        if span_start is None or span_value is None:
            return
        spans.append(
            TimeSpan(
                start=format_time(span_start),
                end=format_time(span_start + span_hours * slot_seconds),
                quality=quality_of(span_value, threshold),
                hours=span_hours,
                value=span_value,
            )
        )
        span_start = None
        span_value = None
        span_hours = 0

    def finish_gap() -> None:
        nonlocal gap_start, gap_hours
        if gap_start is None:
            return
        gaps.append(
            Gap(
                start=format_time(gap_start),
                end=format_time(gap_start + gap_hours * slot_seconds),
                hours=gap_hours,
            )
        )
        gap_start = None
        gap_hours = 0

    moment = first
    while moment <= last:
        if moment in slots:
            finish_gap()
            value = slots[moment]
            if span_start is not None and value == span_value:
                span_hours += 1
            else:
                finish_span()
                span_start = moment
                span_value = value
                span_hours = 1
        else:
            finish_span()
            if gap_start is None:
                gap_start = moment
                gap_hours = 1
            else:
                gap_hours += 1
        moment += slot_seconds
    finish_span()
    finish_gap()
    return spans, gaps


def _reception_gaps(
    timespans: list[TimeSpan], missing: list[Gap], slot_seconds: int
) -> list[Gap]:
    """Missing hours and stored 0% hours, joined when they touch.

    A stored 0 stays on its timespan so the rate average still includes it.
    The gap list matches the chart, which draws that hour as a gap.
    """
    intervals: list[tuple[int, int]] = []
    for gap in missing:
        intervals.append((as_unix(gap.start), as_unix(gap.end)))
    for span in timespans:
        if span.value == 0:
            intervals.append((as_unix(span.start), as_unix(span.end)))
    merged: list[tuple[int, int]] = []
    for start, end in sorted(intervals):
        if end <= start:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    gaps: list[Gap] = []
    for start, end in merged:
        hours = (end - start) // slot_seconds
        if hours <= 0:
            continue
        gaps.append(
            Gap(start=format_time(start), end=format_time(end), hours=hours)
        )
    return gaps


def _extent_span(slots: dict[int, float], threshold: float, slot_seconds: int) -> TimeSpan:
    first = min(slots)
    last = max(slots)
    value_min = min(slots.values())
    value_max = max(slots.values())
    hours = ((last - first) // slot_seconds) + 1
    return TimeSpan(
        start=format_time(first),
        end=format_time(last + slot_seconds),
        quality=quality_of(value_min, threshold),
        hours=hours,
        value=value_min if value_min == value_max else None,
    )


def _sort_rows(rows: list[StationAvailability], orderby: str) -> list[StationAvailability]:
    if orderby == ORDER_VALUE:
        return sorted(
            rows,
            key=lambda row: (
                row.value_min is None,
                row.value_min if row.value_min is not None else 0.0,
                row.value_max if row.value_max is not None else 0.0,
                row.station,
            ),
        )
    if orderby == ORDER_GAPS:
        return sorted(rows, key=lambda row: (row.gap_count, row.longest_gap_s, row.station))
    return sorted(rows, key=lambda row: row.station)
