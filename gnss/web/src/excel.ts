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
    `<Worksheet ss:Name="수신율">` +
    `<Table>` +
    `<Row>${cell(sheet.title, 'string')}</Row>` +
    `<Row></Row>` +
    `<Row>${header}</Row>` +
    `<Row>${average}</Row>` +
    rows +
    `</Table>` +
    `</Worksheet>` +
    `</Workbook>`
  )
}

export function downloadRateWorkbook(filename: string, sheet: RateSheet): void {
  const blob = new Blob([buildRateWorkbook(sheet)], { type: 'application/vnd.ms-excel;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
