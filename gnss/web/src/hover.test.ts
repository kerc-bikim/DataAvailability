import { describe, expect, it } from 'vitest'
import { DEMO_END, DEMO_START, HDBG_FULL, HDBG_MISSING_HOUR, HDBG_VALUE_50 } from './fixtures.ts'
import { hoverAt } from './hover.ts'

const windowMs = { start: Date.parse(DEMO_START), end: Date.parse(DEMO_END) }

describe('hover', () => {
  it('describes the all-100 HDBG bar with UTC, DOY, hours, and stored value', () => {
    const hover = hoverAt(HDBG_FULL, Date.parse('2026-10-27T12:00:00Z'), false, windowMs)
    expect(hover).toMatchObject({
      kind: 'span',
      hours: 24,
      doyLabel: 'DOY 300',
      valueLabel: '100%',
      quality: 'C',
    })
  })

  it('calls a missing hour 기록 없음 instead of 0%', () => {
    const hover = hoverAt(HDBG_MISSING_HOUR, Date.parse('2026-10-27T02:30:00Z'), false, windowMs)
    expect(hover).toMatchObject({ kind: 'empty', doyLabel: 'DOY 300' })
  })

  it('keeps the stored 50 on its own span', () => {
    const partial = hoverAt(HDBG_VALUE_50, Date.parse('2026-10-27T05:30:00Z'), false, windowMs)
    const complete = hoverAt(HDBG_VALUE_50, Date.parse('2026-10-27T01:00:00Z'), false, windowMs)
    expect(partial).toMatchObject({ kind: 'span', valueLabel: '50%', quality: 'P', hours: 1 })
    expect(complete).toMatchObject({ kind: 'span', valueLabel: '100%', quality: 'C' })
  })

  it('shows min~max on a mixed extent bar', () => {
    const mixed = {
      ...HDBG_VALUE_50,
      timespans: [
        {
          start: DEMO_START,
          end: DEMO_END,
          quality: 'P' as const,
          hours: 24,
          value: null,
        },
      ],
    }
    const hover = hoverAt(mixed, Date.parse('2026-10-27T12:00:00Z'), true, windowMs)
    expect(hover).toMatchObject({ kind: 'span', valueLabel: '50% ~ 100%', hours: 24 })
  })
})
