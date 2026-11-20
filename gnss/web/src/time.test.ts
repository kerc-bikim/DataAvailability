import { describe, expect, it } from 'vitest'
import { DEMO_END, DEMO_START } from './fixtures.ts'
import { formatDuration, formatStored } from './format.ts'
import {
  currentQuarter,
  yearOptions,
  dayOfYear,
  doyLabel,
  fromUtcInput,
  periodRange,
  quarterRange,
  rangeEndingNow,
  rangePeriod,
  rangeQuarter,
} from './time.ts'

describe('UTC day of year', () => {
  it('maps 2026-10-27 to DOY 300 and the sample epoch', () => {
    const start = Date.parse(DEMO_START)
    expect(start / 1000).toBe(1793059200)
    expect(dayOfYear(start)).toBe(300)
    expect(dayOfYear(Date.parse('2026-10-27T23:00:00Z'))).toBe(300)
    expect(dayOfYear(Date.parse(DEMO_END))).toBe(301)
    expect(doyLabel(DEMO_START, DEMO_END)).toBe('DOY 300')
  })

  it('uses a 7 day window ending now', () => {
    const now = Date.parse('2026-11-16T07:39:00Z')
    expect(rangeEndingNow(24 * 7, now)).toEqual({
      start: '2026-11-09T07:39',
      end: '2026-11-16T07:39',
    })
  })

  it('maps calendar quarters to exclusive UTC bounds', () => {
    expect(quarterRange(2026, 1)).toEqual({ start: '2026-01-01T00:00', end: '2026-04-01T00:00' })
    expect(quarterRange(2026, 2)).toEqual({ start: '2026-04-01T00:00', end: '2026-07-01T00:00' })
    expect(quarterRange(2026, 3)).toEqual({ start: '2026-07-01T00:00', end: '2026-10-01T00:00' })
    expect(quarterRange(2026, 4)).toEqual({ start: '2026-10-01T00:00', end: '2027-01-01T00:00' })
    expect(fromUtcInput(quarterRange(2026, 4).start)).toBe('2026-10-01T00:00:00Z')
    expect(fromUtcInput(quarterRange(2026, 4).end)).toBe('2027-01-01T00:00:00Z')
    expect(rangeQuarter('2026-10-01T00:00', '2027-01-01T00:00')).toEqual({ year: 2026, quarter: 4 })
    expect(rangeQuarter('2026-10-27T00:00', '2026-10-28T00:00')).toBeNull()
    expect(currentQuarter(Date.parse('2026-11-19T07:34:00Z'))).toEqual({ year: 2026, quarter: 4 })
    expect(yearOptions(Date.parse('2026-11-19T07:34:00Z'))).toEqual([
      2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028,
    ])
    expect(currentQuarter(Date.parse('2026-01-01T00:00:00Z'))).toEqual({ year: 2026, quarter: 1 })
    expect(periodRange(2026, 'all')).toEqual({ start: '2026-01-01T00:00', end: '2027-01-01T00:00' })
    expect(rangePeriod('2026-01-01T00:00', '2027-01-01T00:00')).toEqual({ year: 2026, period: 'all' })
    expect(rangePeriod('2026-10-01T00:00', '2027-01-01T00:00')).toEqual({ year: 2026, period: 4 })
  })
})

describe('stored value labels', () => {
  it('shows one value or min~max and does not average gaps', () => {
    expect(formatStored(100, 100)).toBe('100%')
    expect(formatStored(50, 100)).toBe('50% ~ 100%')
    expect(formatStored(null, null)).toBe('—')
    expect(formatDuration(3600, 1)).toBe('1시간')
    expect(formatDuration(0, 0)).toBe('—')
  })
})
