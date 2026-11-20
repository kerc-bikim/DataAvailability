import { formatStored, formatValue } from './format.ts'
import { dayOfYear, doyLabel } from './time.ts'
import type { Quality, StationRow } from './types.ts'

const HOUR = 3_600_000

export type HoverInfo =
  | {
      kind: 'span'
      station: string
      start: string
      end: string
      hours: number
      doyLabel: string
      valueLabel: string
      quality: Quality
    }
  | {
      kind: 'empty'
      station: string
      start: string
      end: string
      doyLabel: string
    }

export function hoverAt(
  row: StationRow,
  timeMs: number,
  extent: boolean,
  windowMs: { start: number; end: number },
): HoverInfo | null {
  if (timeMs < windowMs.start || timeMs >= windowMs.end) return null
  for (const span of row.timespans) {
    const startMs = Date.parse(span.start)
    const endMs = Date.parse(span.end)
    if (timeMs < startMs || timeMs >= endMs) continue
    return {
      kind: 'span',
      station: row.station,
      start: span.start,
      end: span.end,
      hours: span.hours,
      doyLabel: doyLabel(span.start, span.end),
      valueLabel:
        extent || span.value == null
          ? formatStored(row.value_min, row.value_max)
          : formatValue(span.value),
      quality: span.quality,
    }
  }
  const slot = Math.floor(timeMs / HOUR) * HOUR
  const slotEnd = slot + HOUR
  if (slotEnd <= windowMs.start || slot >= windowMs.end) return null
  return {
    kind: 'empty',
    station: row.station,
    start: new Date(slot).toISOString(),
    end: new Date(slotEnd).toISOString(),
    doyLabel: `DOY ${dayOfYear(slot)}`,
  }
}
