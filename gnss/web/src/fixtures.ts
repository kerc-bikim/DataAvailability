import type { AvailabilitySummary, StationRow } from './types.ts'

/** 2026-10-27T00:00:00Z = DOY 300 = unix 1793059200. */
export const DEMO_START = '2026-10-27T00:00:00Z'
export const DEMO_END = '2026-10-28T00:00:00Z'
export const DEMO_START_INPUT = '2026-10-27T00:00'
export const DEMO_END_INPUT = '2026-10-28T00:00'

/** HDBG DOY 300, every hour stored as 100. One complete bar. */
export const HDBG_FULL: StationRow = {
  station: 'HDBG',
  value_min: 100,
  value_max: 100,
  gap_count: 0,
  longest_gap_s: 0,
  timespans: [
    {
      start: DEMO_START,
      end: DEMO_END,
      quality: 'C',
      hours: 24,
      value: 100,
    },
  ],
  gaps: [],
}

/** Same day with the 02:00 slot missing. The bar splits; the gap is not a zero. */
export const HDBG_MISSING_HOUR: StationRow = {
  station: 'HDBG',
  value_min: 100,
  value_max: 100,
  gap_count: 1,
  longest_gap_s: 3600,
  timespans: [
    {
      start: '2026-10-27T00:00:00Z',
      end: '2026-10-27T02:00:00Z',
      quality: 'C',
      hours: 2,
      value: 100,
    },
    {
      start: '2026-10-27T03:00:00Z',
      end: DEMO_END,
      quality: 'C',
      hours: 21,
      value: 100,
    },
  ],
  gaps: [
    {
      start: '2026-10-27T02:00:00Z',
      end: '2026-10-27T03:00:00Z',
      hours: 1,
    },
  ],
}

/** Stored 50 at 05:00 is its own partial bar. Neighbors stay 100. */
export const HDBG_VALUE_50: StationRow = {
  station: 'HDBG',
  value_min: 50,
  value_max: 100,
  gap_count: 0,
  longest_gap_s: 0,
  timespans: [
    {
      start: '2026-10-27T00:00:00Z',
      end: '2026-10-27T05:00:00Z',
      quality: 'C',
      hours: 5,
      value: 100,
    },
    {
      start: '2026-10-27T05:00:00Z',
      end: '2026-10-27T06:00:00Z',
      quality: 'P',
      hours: 1,
      value: 50,
    },
    {
      start: '2026-10-27T06:00:00Z',
      end: DEMO_END,
      quality: 'C',
      hours: 18,
      value: 100,
    },
  ],
  gaps: [],
}

export const DEMO_QUERY_ROWS: StationRow[] = [
  HDBG_FULL,
  { ...HDBG_MISSING_HOUR, station: 'SUWN' },
  { ...HDBG_VALUE_50, station: 'PART' },
]

export const DEMO_EXTENT_ROWS: StationRow[] = [
  HDBG_FULL,
  {
    station: 'SUWN',
    value_min: 100,
    value_max: 100,
    gap_count: 1,
    longest_gap_s: 3600,
    timespans: [
      {
        start: DEMO_START,
        end: DEMO_END,
        quality: 'C',
        hours: 24,
        value: 100,
      },
    ],
    gaps: HDBG_MISSING_HOUR.gaps,
  },
  {
    station: 'PART',
    value_min: 50,
    value_max: 100,
    gap_count: 0,
    longest_gap_s: 0,
    timespans: [
      {
        start: DEMO_START,
        end: DEMO_END,
        quality: 'P',
        hours: 24,
        value: null,
      },
    ],
    gaps: [],
  },
]

export const DEMO_SUMMARY: AvailabilitySummary = {
  station_count: 3,
  stations_with_data: 3,
  stations_below_threshold: 1,
  gap_count: 1,
}
