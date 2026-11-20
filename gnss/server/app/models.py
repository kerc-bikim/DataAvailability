"""JSON contract for the availability endpoints."""

from typing import Literal

from pydantic import BaseModel, Field


class TimeSpan(BaseModel):
    start: str = Field(description="UTC start of the bar, inclusive")
    end: str = Field(description="UTC end of the bar, exclusive")
    quality: Literal["C", "P"] = Field(
        description="C when the stored value is >= threshold, otherwise P"
    )
    hours: int = Field(description="Hourly slots covered by this bar")
    value: float | None = Field(
        description="Stored value for this bar. Null when an extent bar mixes values"
    )


class Gap(BaseModel):
    start: str
    end: str
    hours: int


class StationAvailability(BaseModel):
    station: str
    value_min: float | None = None
    value_max: float | None = None
    gap_count: int = 0
    longest_gap_s: int = 0
    timespans: list[TimeSpan] = Field(default_factory=list)
    gaps: list[Gap] = Field(default_factory=list)


class AvailabilityResponse(BaseModel):
    start: str
    end: str
    threshold: float
    slot_seconds: int
    orderby: str
    stations: list[StationAvailability]


class SummaryResponse(BaseModel):
    start: str
    end: str
    threshold: float
    station_count: int
    stations_with_data: int
    stations_below_threshold: int
    gap_count: int
