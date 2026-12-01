import { formatIso8601 } from './format.ts'
import type { StationRow } from './types.ts'

export type RateSheet = {
  title: string
  columns: string[]
  average: Array<number | null>
  stations: { station: string; cells: Array<number | null> }[]
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function cell(value: string | number | null, kind: 'string' | 'number'): string {
  if (kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return '<Cell><Data ss:Type="String"></Data></Cell>'
    }
    return `<Cell ss:StyleID="Rate"><Data ss:Type="Number">${value.toFixed(2)}</Data></Cell>`
  }
  return `<Cell><Data ss:Type="String">${xmlEscape(value == null ? '' : String(value))}</Data></Cell>`
}

export type GapRow = {
  station: string
  channel: string
  start: string
  end: string
  seconds: number
}

/** One row per stored gap in the queried window, ordered by station then start. */
export function gapRows(stations: StationRow[]): GapRow[] {
  const rows: Array<GapRow & { startMs: number }> = []
  for (const station of stations) {
    for (const gap of station.gaps) {
      const start = formatIso8601(gap.start)
      const end = formatIso8601(gap.end)
      const startMs = Date.parse(gap.start)
      const endMs = Date.parse(gap.end)
      if (!start || !end || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue
      rows.push({
        station: station.station,
        channel: '',
        start,
        end,
        seconds: Math.round((endMs - startMs) / 1000),
        startMs,
      })
    }
  }
  rows.sort((a, b) => a.station.localeCompare(b.station) || a.channel.localeCompare(b.channel) || a.startMs - b.startMs)
  return rows.map(({ station, channel, start, end, seconds }) => ({ station, channel, start, end, seconds }))
}

function integerCell(value: number): string {
  if (!Number.isFinite(value)) return '<Cell><Data ss:Type="String"></Data></Cell>'
  return `<Cell><Data ss:Type="Number">${Math.round(value)}</Data></Cell>`
}

function workbook(sheetName: string, tableRows: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<?mso-application progid="Excel.Sheet"?>\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
    `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
    `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Styles>` +
    `<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Bottom"/></Style>` +
    `<Style ss:ID="Rate"><NumberFormat ss:Format="0.00"/></Style>` +
    `</Styles>` +
    `<Worksheet ss:Name="${xmlEscape(sheetName)}">` +
    `<Table>` +
    tableRows +
    `</Table>` +
    `</Worksheet>` +
    `</Workbook>`
  )
}

/** SpreadsheetML workbook. Excel opens it as .xls without an extra library. */
export function buildRateWorkbook(sheet: RateSheet): string {
  const header = cell('관측소', 'string') + sheet.columns.map((label) => cell(label, 'string')).join('')
  const average = cell('평균', 'string') + sheet.average.map((value) => cell(value, 'number')).join('')
  const rows = sheet.stations
    .map(
      (station) =>
        `<Row>${cell(station.station, 'string')}${station.cells.map((value) => cell(value, 'number')).join('')}</Row>`,
    )
    .join('')
  return workbook(
    '수신율',
    `<Row>${cell(sheet.title, 'string')}</Row>` +
      `<Row></Row>` +
      `<Row>${header}</Row>` +
      `<Row>${average}</Row>` +
      rows,
  )
}

export function buildGapWorkbook(rows: GapRow[]): string {
  const header =
    cell('관측소명', 'string') +
    cell('채널명', 'string') +
    cell('공백시작시간', 'string') +
    cell('공백끝시간', 'string') +
    cell('공백기간(초)', 'string')
  const body = rows
    .map(
      (row) =>
        `<Row>${cell(row.station, 'string')}${cell(row.channel || '', 'string')}${cell(row.start, 'string')}${cell(row.end, 'string')}${integerCell(row.seconds)}</Row>`,
    )
    .join('')
  return workbook('공백', `<Row>${header}</Row>${body}`)
}

function downloadWorkbook(filename: string, xml: string): void {
  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadRateWorkbook(filename: string, sheet: RateSheet): void {
  downloadWorkbook(filename, buildRateWorkbook(sheet))
}

export function downloadGapWorkbook(filename: string, rows: GapRow[]): void {
  downloadWorkbook(filename, buildGapWorkbook(rows))
}
