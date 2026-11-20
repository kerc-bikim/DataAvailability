import { describe, expect, it } from 'vitest'
import { DEMO_QUERY_ROWS } from './fixtures.ts'
import { buildRateTable, storedMean } from './rateTable.ts'

describe('buildRateTable', () => {
  it('averages stored hourly values and leaves a missing hour out', () => {
    const table = buildRateTable(DEMO_QUERY_ROWS, '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z')
    expect(table.columns.map((column) => column.label)).toEqual(['10월', '구간'])
    expect(table.periodTitle).toBe('그룹 평균 수신율')

    const hdbg = table.stations.find((station) => station.station === 'HDBG')
    const suwn = table.stations.find((station) => station.station === 'SUWN')
    const part = table.stations.find((station) => station.station === 'PART')
    expect(hdbg?.cells[0]).toBe(100)
    expect(suwn?.cells[0]).toBe(100)
    expect(part?.cells[0]).toBeCloseTo((23 * 100 + 50) / 24, 5)
    expect(table.groupAverage).toBeCloseTo((100 + 100 + (23 * 100 + 50) / 24) / 3, 5)
  })

  it('uses month columns and a quarter column for a full quarter', () => {
    const table = buildRateTable(DEMO_QUERY_ROWS, '2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z')
    expect(table.columns.map((column) => column.label)).toEqual(['10월', '11월', '12월', 'Q4'])
    expect(table.periodTitle).toBe('그룹 평균 분기 수신율')
    const hdbg = table.stations.find((station) => station.station === 'HDBG')
    expect(hdbg?.cells[0]).toBe(100)
    expect(hdbg?.cells[1]).toBeNull()
    expect(hdbg?.cells[3]).toBe(100)
  })

  it('uses every month and a year column for a full year', () => {
    const table = buildRateTable(DEMO_QUERY_ROWS, '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z')
    expect(table.columns.map((column) => column.label)).toEqual([
      '1월',
      '2월',
      '3월',
      '4월',
      '5월',
      '6월',
      '7월',
      '8월',
      '9월',
      '10월',
      '11월',
      '12월',
      '전체',
    ])
    expect(table.periodTitle).toBe('그룹 평균 연간 수신율')
  })

  it('does not treat a gap as zero', () => {
    const suwn = DEMO_QUERY_ROWS.find((row) => row.station === 'SUWN')
    expect(suwn).toBeTruthy()
    if (!suwn) return
    expect(storedMean(suwn, Date.parse('2026-10-27T00:00:00Z'), Date.parse('2026-10-28T00:00:00Z'))).toBe(100)
  })
})
