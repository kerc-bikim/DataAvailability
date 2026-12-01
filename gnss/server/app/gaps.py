"""Flat gap rows for the public /api/gaps response. Times stay UTC without a suffix."""

from datetime import datetime, timezone

from app.models import FlatGap, GapListResponse, StationAvailability
from app.timeutil import parse_time


def period_window(year: int, period: str) -> tuple[datetime, datetime, str]:
    if year < 1970 or year > 2100:
        raise ValueError("year는 1970부터 2100까지입니다.")
    text = period.strip().lower()
    if text == "all":
        return (
            datetime(year, 1, 1, tzinfo=timezone.utc),
            datetime(year + 1, 1, 1, tzinfo=timezone.utc),
            "all",
        )
    if text not in {"1", "2", "3", "4"}:
        raise ValueError("period는 1, 2, 3, 4 또는 all 입니다.")
    start_month = (int(text) - 1) * 3 + 1
    start = datetime(year, start_month, 1, tzinfo=timezone.utc)
    if start_month == 10:
        end = datetime(year + 1, 1, 1, tzinfo=timezone.utc)
    else:
        end = datetime(year, start_month + 3, 1, tzinfo=timezone.utc)
    return start, end, text


def format_plain(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")


def flat_gaps(rows: list[StationAvailability]) -> list[FlatGap]:
    items: list[FlatGap] = []
    for row in rows:
        for gap in row.gaps:
            start = parse_time(gap.start)
            end = parse_time(gap.end)
            seconds = round((end - start).total_seconds())
            if seconds <= 0:
                continue
            items.append(
                FlatGap(
                    station=row.station,
                    channel="",
                    start=format_plain(start),
                    end=format_plain(end),
                    seconds=seconds,
                )
            )
    items.sort(key=lambda item: (item.station, item.channel, item.start))
    return items


def gap_list_response(
    rows: list[StationAvailability],
    *,
    start: datetime,
    end: datetime,
    year: int | None,
    period: str | None,
    group: str | None,
    group_name: str | None,
) -> GapListResponse:
    return GapListResponse(
        year=year,
        period=period,
        group=group,
        groupName=group_name,
        start=format_plain(start),
        end=format_plain(end),
        gaps=flat_gaps(rows),
    )
