import { describe, expect, it } from 'vitest'
import { buildRateWorkbook } from './excel.ts'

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
