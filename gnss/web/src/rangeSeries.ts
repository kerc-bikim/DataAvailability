import type { StationRow } from './types.ts'

export const SERIES_COMPLETE = '완전'
export const SERIES_PARTIAL = '부분'
export const SERIES_GAP = 'Gap'

export type RangePoint = {
  x: string
  y: [number, number]
  value: number | null
}

export type RangeSeriesModel = {
  name: string
  data: RangePoint[]
}

function clip(start: number, end: number, winStart: number, winEnd: number): [number, number] | null {
  const left = Math.max(start, winStart)
  const right = Math.min(end, winEnd)
  if (!(right > left)) return null
  return [left, right]
}

function merge(intervals: [number, number][]): [number, number][] {
  const sorted = [...intervals].sort((left, right) => left[0] - right[0] || left[1] - right[1])
  const merged: [number, number][] = []
  for (const interval of sorted) {
    const last = merged[merged.length - 1]
    if (!last || interval[0] > last[1]) merged.push([interval[0], interval[1]])
    else last[1] = Math.max(last[1], interval[1])
  }
  return merged
}

function uncovered(covered: [number, number][], winStart: number, winEnd: number): [number, number][] {
  const gaps: [number, number][] = []
  let cursor = winStart
  for (const [start, end] of merge(covered)) {
    if (start > cursor) gaps.push([cursor, start])
    cursor = Math.max(cursor, end)
  }
  if (cursor < winEnd) gaps.push([cursor, winEnd])
  return gaps
}

/** Range bars for one row per station: complete, partial, and the uncovered gap. */
export function buildRangeSeries(rows: StationRow[], startMs: number, endMs: number): RangeSeriesModel[] {
  const complete: RangePoint[] = []
  const partial: RangePoint[] = []
  const gap: RangePoint[] = []
  if (!(endMs > startMs)) {
    return [
      { name: SERIES_COMPLETE, data: complete },
      { name: SERIES_PARTIAL, data: partial },
      { name: SERIES_GAP, data: gap },
    ]
  }

  for (const row of rows) {
    const covered: [number, number][] = []
    for (const span of row.timespans) {
      if (span.value === 0) continue
      const clipped = clip(Date.parse(span.start), Date.parse(span.end), startMs, endMs)
      if (!clipped) continue
      covered.push(clipped)
      const point: RangePoint = { x: row.station, y: clipped, value: span.value }
      if (span.quality === 'P') partial.push(point)
      else complete.push(point)
    }
    for (const [start, end] of uncovered(covered, startMs, endMs)) {
      gap.push({ x: row.station, y: [start, end], value: null })
    }
  }

  return [
    { name: SERIES_COMPLETE, data: complete },
    { name: SERIES_PARTIAL, data: partial },
    { name: SERIES_GAP, data: gap },
  ]
}
