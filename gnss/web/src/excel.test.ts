import { describe, expect, it } from 'vitest'
import { buildGapWorkbook, buildRateWorkbook, gapRows } from './excel.ts'
import { HDBG_FULL, HDBG_MISSING_HOUR } from './fixtures.ts'

describe('buildRateWorkbook', () => {
  it('writes the on-screen rate table as SpreadsheetML', () => {
    const xml = buildRateWorkbook({
      title: '그룹 평균 분기 수신율',
      columns: ['10월', 'Q4'],
      average: [99.31, null],
      stations: [{ station: 'HDBG', cells: [100, 97.916] }],
    })
    expect(xml).toContain('<?mso-application progid="Excel.Sheet"?>')
    expect(xml).toContain('그룹 평균 분기 수신율')
    expect(xml).toContain('>10월<')
    expect(xml).toContain('>Q4<')
    expect(xml).toContain('>평균<')
    expect(xml).toContain('>HDBG<')
    expect(xml).toContain('>99.31<')
    expect(xml).toContain('>100.00<')
    expect(xml).toContain('>97.92<')
    expect(xml).toContain('<Row></Row>')
  })

  it('escapes station names', () => {
    const xml = buildRateWorkbook({
      title: 'A & B',
      columns: [],
      average: [],
      stations: [{ station: 'H<D>', cells: [] }],
    })
    expect(xml).toContain('A &amp; B')
    expect(xml).toContain('H&lt;D&gt;')
  })
})

describe('gap workbook', () => {
  it('lists each station gap as ISO 8601 start and end', () => {
    const rows = gapRows([
      { ...HDBG_MISSING_HOUR, station: 'SUWN' },
      HDBG_FULL,
      HDBG_MISSING_HOUR,
    ])
    expect(rows).toEqual([
      { station: 'HDBG', channel: '', start: '2026-10-27T02:00:00', end: '2026-10-27T03:00:00', seconds: 3600 },
      { station: 'SUWN', channel: '', start: '2026-10-27T02:00:00', end: '2026-10-27T03:00:00', seconds: 3600 },
    ])
    const xml = buildGapWorkbook(rows)
    expect(xml).toContain('ss:Name="공백"')
    expect(xml).toContain('>관측소명<')
    expect(xml).toContain('>채널명<')
    expect(xml).toContain('>공백시작시간<')
    expect(xml).toContain('>공백끝시간<')
    expect(xml).toContain('>공백기간(초)<')
    expect(xml).toContain('ss:Type="Number">3600<')
    expect(xml).toContain('>2026-10-27T02:00:00<')
    expect(xml).not.toContain('2026-10-27T02:00:00Z')
  })
})
