/** Availability JSON returned by the read API. Values are stored percents, not recomputed. */

export type Quality = 'C' | 'P'

export type OrderBy = 'station' | 'value' | 'gaps'

export type ViewMode = 'query' | 'extent'

export type TimeSpan = {
  start: string
  end: string
  quality: Quality
  hours: number
  /** Stored value for this bar. Null when an extent bar mixes values. */
  value: number | null
}

export type Gap = {
  start: string
  end: string
  hours: number
}

export type StationRow = {
  station: string
  value_min: number | null
  value_max: number | null
  gap_count: number
  longest_gap_s: number
  timespans: TimeSpan[]
  gaps: Gap[]
}

export type AvailabilitySummary = {
  station_count: number
  stations_with_data: number
  stations_below_threshold: number
  gap_count: number
}

export type QueryParams = {
  sta: string
  start: string
  end: string
  threshold: number
  orderby: OrderBy
}

export type Draft = {
  sta: string
  start: string
  end: string
  threshold: number
  orderby: OrderBy
}
