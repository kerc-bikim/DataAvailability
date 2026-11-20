import { rangePeriod, toUtcInput } from './time.ts'
import type { StationRow } from './types.ts'

export type RateColumn = {
  key: string
  label: string
  startMs: number
  endMs: number
}

export type RateTableModel = {
  columns: RateColumn[]
  stations: { station: string; cells: Array<number | null> }[]
  average: Array<number | null>
  /** Mean of station values in the last column (quarter or whole window). */
  groupAverage: number | null
  periodTitle: string
}

/** Months inside the window, then the quarter (Q1–Q4) or the whole window. */
export function rateColumns(startIso: string, endIso: string): { columns: RateColumn[]; periodTitle: string } {
  const startMs = Date.parse(startIso)
  const endMs = Date.parse(endIso)
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || !(endMs > startMs)) {
    return { columns: [], periodTitle: '수신율' }
  }

  const columns: RateColumn[] = []
  let year = new Date(startMs).getUTCFullYear()
  let month = new Date(startMs).getUTCMonth()
  while (Date.UTC(year, month, 1) < endMs) {
    const monthStart = Date.UTC(year, month, 1)
    const monthEnd = Date.UTC(year, month + 1, 1)
    const colStart = Math.max(monthStart, startMs)
    const colEnd = Math.min(monthEnd, endMs)
    if (colEnd > colStart) {
      columns.push({
        key: `${year}-${month + 1}`,
        label: `${month + 1}월`,
        startMs: colStart,
        endMs: colEnd,
      })
    }
    month += 1
    if (month === 12) {
      month = 0
      year += 1
    }
  }

  const period = rangePeriod(toUtcInput(startMs), toUtcInput(endMs))
  const periodLabel = period?.period === 'all' ? '전체' : period ? `Q${period.period}` : '구간'
  const periodTitle =
    period?.period === 'all' ? '그룹 평균 연간 수신율' : period ? '그룹 평균 분기 수신율' : '그룹 평균 수신율'
  columns.push({ key: 'period', label: periodLabel, startMs, endMs })
  return {
    columns,
    periodTitle,
  }
}

/** Mean of stored values in the window. Hours with no point are left out. */
export function storedMean(row: StationRow, startMs: number, endMs: number): number | null {
  let weight = 0
  let sum = 0
  for (const span of row.timespans) {
    if (span.value == null) continue
    const spanStart = Date.parse(span.start)
    const spanEnd = Date.parse(span.end)
    if (Number.isNaN(spanStart) || Number.isNaN(spanEnd)) continue
    const overlap = Math.max(0, Math.min(spanEnd, endMs) - Math.max(spanStart, startMs))
    if (overlap <= 0) continue
    sum += span.value * overlap
    weight += overlap
  }
  if (weight <= 0) return null
  return sum / weight
}

function meanOf(values: Array<number | null>): number | null {
  const present = values.filter((value): value is number => value != null)
  if (present.length === 0) return null
  return present.reduce((total, value) => total + value, 0) / present.length
}

export function buildRateTable(rows: StationRow[], startIso: string, endIso: string): RateTableModel {
  const { columns, periodTitle } = rateColumns(startIso, endIso)
  const stations = rows.map((row) => ({
    station: row.station,
    cells: columns.map((column) => storedMean(row, column.startMs, column.endMs)),
  }))
  const average = columns.map((_, index) => meanOf(stations.map((station) => station.cells[index] ?? null)))
  return {
    columns,
    stations,
    average,
    groupAverage: average[average.length - 1] ?? null,
    periodTitle,
  }
}
