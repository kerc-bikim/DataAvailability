"""Read contract for telegraf.Data_availability.

The ingest script is not part of this service. Points are already stored as:

    Data_availability,station=<CODE> value=<percent> <unix-ns>

This module freezes that line protocol as the query contract.

- database: telegraf
- measurement: Data_availability
- tag: station (station code only; no network, channel, or quality tag)
- field: value, reception percent already computed upstream (100.00 means 100%)
- timestamp: UTC hour, nanoseconds on write, one point every 3600 seconds
- a point at hour T covers [T, T+3600)
- the API returns the stored value unchanged; it does not recompute a rate

Merge rules for the read path:

- Compare stored values with exact equality. 99.5 and 100.0 are different bars.
- Only consecutive hourly slots that share that same value join one timespan.
- A missing hour between the first and last point in the window is a gap.
  Hours before the first point or after the last point are not gap records,
  and a station with no points is an empty lane (gap_count 0).
- Missing hours are never filled with 0.
- A stored value of 0 is a real point. It stays on its timespan so the rate
  average includes it, and it is also a gap. Adjacent missing hours and 0%
  hours are one gap. It is quality P and it splits neighbors whose stored
  value is not also 0.
- Quality C means stored value >= threshold (default 99). Quality P is below
  that, including 0.
"""

MEASUREMENT = "Data_availability"
TAG_STATION = "station"
FIELD_VALUE = "value"

DEFAULT_INFLUX_URL = "http://210.98.8.98:8086"
DEFAULT_DATABASE = "telegraf"
DEFAULT_THRESHOLD = 99.0
DEFAULT_SLOT_SECONDS = 3600

# Stored value >= threshold is a complete hour (green). Anything below, including
# a stored 0, is partial (yellow). A missing hour is not a value of 0.
QUALITY_COMPLETE = "C"
QUALITY_PARTIAL = "P"

ORDER_STATION = "station"
ORDER_VALUE = "value"
ORDER_GAPS = "gaps"
ORDER_BY = (ORDER_STATION, ORDER_VALUE, ORDER_GAPS)
