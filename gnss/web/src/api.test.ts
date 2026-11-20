import { describe, expect, it } from 'vitest'
import { availabilityUrl, parseRows, parseSummary } from './api.ts'
import { HDBG_FULL } from './fixtures.ts'

const params = {
  sta: 'H*,SUWN',
  start: '2026-10-27T00:00:00Z',
  end: '2026-10-28T00:00:00Z',
  threshold: 99,
  orderby: 'gaps' as const,
}

describe('availability URL', () => {
  it('calls the query, extent, and summary endpoints with the same filters', () => {
    for (const kind of ['query', 'extent', 'summary'] as const) {
      const url = new URL(availabilityUrl(kind, params), 'http://127.0.0.1:5173')
      expect(url.pathname).toBe(`/api/gnss/availability/${kind}`)
      expect(url.searchParams.get('sta')).toBe('H*,SUWN')
      expect(url.searchParams.get('start')).toBe('2026-10-27T00:00:00Z')
      expect(url.searchParams.get('end')).toBe('2026-10-28T00:00:00Z')
      expect(url.searchParams.get('threshold')).toBe('99')
      expect(url.searchParams.get('orderby')).toBe('gaps')
    }
  })
})

describe('response parsing', () => {
  it('reads stations and the summary counts without deriving a rate', () => {
    const rows = parseRows({
      start: '2026-10-27T00:00:00Z',
      end: '2026-10-28T00:00:00Z',
      threshold: 99,
      slot_seconds: 3600,
      orderby: 'station',
      stations: [HDBG_FULL],
    })
    expect(rows).toEqual([HDBG_FULL])
    expect(
      parseSummary({
        start: '2026-10-27T00:00:00Z',
        end: '2026-10-28T00:00:00Z',
        threshold: 99,
        station_count: 1,
        stations_with_data: 1,
        stations_below_threshold: 0,
        gap_count: 0,
      }),
    ).toEqual({
      station_count: 1,
      stations_with_data: 1,
      stations_below_threshold: 0,
      gap_count: 0,
    })
  })

  it('keeps a null extent value', () => {
    const rows = parseRows({
      stations: [
        {
          station: 'PART',
          value_min: 50,
          value_max: 100,
          gap_count: 0,
          longest_gap_s: 0,
          timespans: [
            {
              start: '2026-10-27T00:00:00Z',
              end: '2026-10-28T00:00:00Z',
              quality: 'P',
              hours: 24,
              value: null,
            },
          ],
          gaps: [],
        },
      ],
    })
    expect(rows[0]?.timespans[0]?.value).toBeNull()
  })
})
