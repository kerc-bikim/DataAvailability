import type { StationRow } from './types.ts'

const DAY_MS = 86_400_000

/** UTC day-of-year. 2026-10-27 is 300. */
export function dayOfYear(ms: number): number {
  const date = new Date(ms)
  const start = Date.UTC(date.getUTCFullYear(), 0, 1)
  const current = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  return Math.floor((current - start) / DAY_MS) + 1
}

/** DOY of a half-open span. The end instant is exclusive. */
export function doyLabel(startIso: string, endIso: string): string {
  const startMs = Date.parse(startIso)
  const endMs = Date.parse(endIso)
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return ''
  const last = Math.max(startMs, endMs - 1)
  const startDoy = dayOfYear(startMs)
  const endDoy = dayOfYear(last)
  const startYear = new Date(startMs).getUTCFullYear()
  const endYear = new Date(last).getUTCFullYear()
  if (startYear === endYear && startDoy === endDoy) return `DOY ${startDoy}`
  if (startYear === endYear) return `DOY ${startDoy}–${endDoy}`
  return `${startYear} DOY ${startDoy} – ${endYear} DOY ${endDoy}`
}

export function instantDoy(iso: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  return `DOY ${dayOfYear(ms)}`
}

export function toUtcInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/** Treat the datetime-local value as UTC and return an ISO instant. */
export function fromUtcInput(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00Z`
  if (Number.isNaN(Date.parse(iso))) return null
  return iso
}

export function rangeEndingNow(hours: number, now = Date.now()): { start: string; end: string } {
  return {
    start: toUtcInput(now - hours * 3_600_000),
    end: toUtcInput(now),
  }
}

export type Quarter = 1 | 2 | 3 | 4

export type Period = Quarter | 'all'

/** Year of a UTC filter input. Empty or invalid input falls back to 2026. */
export function yearFromStart(start: string): number {
  const match = /^(\d{4})-/.exec(start)
  if (!match) return 2026
  const year = Number(match[1])
  return Number.isInteger(year) ? year : 2026
}

/** Calendar quarter containing a UTC filter input, or null when the month is missing. */
export function quarterContaining(start: string): Quarter | null {
  const match = /^\d{4}-(\d{2})-/.exec(start)
  if (!match) return null
  const month = Number(match[1])
  if (month < 1 || month > 12) return null
  return (Math.floor((month - 1) / 3) + 1) as Quarter
}

/** UTC year and quarter that contain `now`. November is Q4. */
export function currentQuarter(now = Date.now()): { year: number; quarter: Quarter } {
  const date = new Date(now)
  return {
    year: date.getUTCFullYear(),
    quarter: (Math.floor(date.getUTCMonth() / 3) + 1) as Quarter,
  }
}

/** Years shown in the period selector: seven years back through two years ahead. */
export function yearOptions(now = Date.now()): number[] {
  const year = new Date(now).getUTCFullYear()
  const years: number[] = []
  for (let value = year - 7; value <= year + 2; value += 1) years.push(value)
  return years
}

/** Half-open UTC calendar quarter. End is exclusive: Q4 ends at next 1 January. */
export function quarterRange(year: number, quarter: Quarter): { start: string; end: string } {
  const startMonth = (quarter - 1) * 3
  return {
    start: toUtcInput(Date.UTC(year, startMonth, 1)),
    end: toUtcInput(Date.UTC(year, startMonth + 3, 1)),
  }
}

/** Half-open UTC calendar year. End is exclusive: next 1 January. */
export function yearRange(year: number): { start: string; end: string } {
  return {
    start: toUtcInput(Date.UTC(year, 0, 1)),
    end: toUtcInput(Date.UTC(year + 1, 0, 1)),
  }
}

export function periodRange(year: number, period: Period): { start: string; end: string } {
  if (period === 'all') return yearRange(year)
  return quarterRange(year, period)
}

/** Year and quarter when the filter inputs are exactly that calendar quarter. */
export function rangeQuarter(start: string, end: string): { year: number; quarter: Quarter } | null {
  const quarter = quarterContaining(start)
  if (quarter == null) return null
  const year = yearFromStart(start)
  const range = quarterRange(year, quarter)
  if (range.start !== start || range.end !== end) return null
  return { year, quarter }
}

/** Quarter, or the whole year, when the inputs match that window exactly. */
export function rangePeriod(start: string, end: string): { year: number; period: Period } | null {
  const quarter = rangeQuarter(start, end)
  if (quarter) return { year: quarter.year, period: quarter.quarter }
  const year = yearFromStart(start)
  const range = yearRange(year)
  if (range.start === start && range.end === end) return { year, period: 'all' }
  return null
}

export function coverage(row: StationRow): { first: string | null; last: string | null } {
  if (row.timespans.length === 0) return { first: null, last: null }
  let first = row.timespans[0]?.start ?? null
  let last = row.timespans[0]?.end ?? null
  let firstMs = first == null ? Number.POSITIVE_INFINITY : Date.parse(first)
  let lastMs = last == null ? Number.NEGATIVE_INFINITY : Date.parse(last)
  for (const span of row.timespans) {
    const startMs = Date.parse(span.start)
    const endMs = Date.parse(span.end)
    if (startMs < firstMs) {
      firstMs = startMs
      first = span.start
    }
    if (endMs > lastMs) {
      lastMs = endMs
      last = span.end
    }
  }
  return { first, last }
}
