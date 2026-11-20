import { describe, expect, it } from 'vitest'
import { formatDateDoy } from './format.ts'
import { DEMO_END, DEMO_START, HDBG_FULL, HDBG_MISSING_HOUR, HDBG_VALUE_50 } from './fixtures.ts'
import { SERIES_COMPLETE, SERIES_GAP, SERIES_PARTIAL, buildRangeSeries } from './rangeSeries.ts'

const start = Date.parse(DEMO_START)
const end = Date.parse(DEMO_END)

describe('formatDateDoy', () => {
  it('writes the calendar day and DOY, and adds the clock when the instant is not midnight', () => {
    expect(formatDateDoy(Date.parse('2026-10-27T00:00:00Z'))).toBe('2026-10-27 (DOY 300)')
    expect(formatDateDoy(Date.parse('2026-10-27T02:00:00Z'))).toBe('2026-10-27 02:00 (DOY 300)')
    expect(formatDateDoy(Date.parse('2026-10-27T00:00:00Z'), true)).toBe('2026-10-27 00:00 (DOY 300)')
  })
})

describe('buildRangeSeries', () => {
  it('draws a full stored day as one complete bar and no gap', () => {
    const series = buildRangeSeries([HDBG_FULL], start, end)
    expect(series.find((item) => item.name === SERIES_COMPLETE)?.data).toEqual([
      { x: 'HDBG', y: [start, end], value: 100 },
    ])
    expect(series.find((item) => item.name === SERIES_GAP)?.data).toEqual([])
  })

  it('paints a missing hour as a gap instead of a zero bar', () => {
    const series = buildRangeSeries([HDBG_MISSING_HOUR], start, end)
    const complete = series.find((item) => item.name === SERIES_COMPLETE)?.data ?? []
    const gap = series.find((item) => item.name === SERIES_GAP)?.data ?? []
    expect(complete).toHaveLength(2)
    expect(gap).toEqual([
      {
        x: 'HDBG',
        y: [Date.parse('2026-10-27T02:00:00Z'), Date.parse('2026-10-27T03:00:00Z')],
        value: null,
      },
    ])
  })

  it('keeps a stored 50 on the partial series', () => {
    const series = buildRangeSeries([HDBG_VALUE_50], start, end)
    const partial = series.find((item) => item.name === SERIES_PARTIAL)?.data ?? []
    expect(partial).toEqual([
      {
        x: 'HDBG',
        y: [Date.parse('2026-10-27T05:00:00Z'), Date.parse('2026-10-27T06:00:00Z')],
        value: 50,
      },
    ])
    expect(series.find((item) => item.name === SERIES_GAP)?.data).toEqual([])
  })
})
