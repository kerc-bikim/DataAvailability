import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DEMO_END, DEMO_START, HDBG_FULL, HDBG_MISSING_HOUR, HDBG_VALUE_50 } from '../fixtures.ts'
import { COLOR_C, COLOR_P } from '../laneGeometry.ts'
import type { StationRow } from '../types.ts'
import { LaneChart } from './LaneChart.tsx'

function draw(rows: StationRow[], extent = false) {
  return render(
    <LaneChart
      rows={rows}
      start={DEMO_START}
      end={DEMO_END}
      extent={extent}
      threshold={99}
      selected={null}
      onSelect={() => {}}
    />,
  )
}

function bars(container: HTMLElement, station = 'HDBG') {
  return [...container.querySelectorAll(`[data-station="${station}"] [data-testid="lane-bar"]`)]
}

describe('lane chart', () => {
  it('draws HDBG 2026-10-27 all-100 as one green bar', () => {
    const { container } = draw([HDBG_FULL])
    const rects = bars(container)
    const track = container.querySelector('[data-station="HDBG"] [data-testid="lane-track"]')
    expect(rects).toHaveLength(1)
    expect(rects[0]?.getAttribute('fill')).toBe(COLOR_C)
    expect(rects[0]?.getAttribute('data-quality')).toBe('C')
    expect(rects[0]?.getAttribute('data-value')).toBe('100')
    expect(Number(rects[0]?.getAttribute('x'))).toBeCloseTo(Number(track?.getAttribute('x')), 4)
    expect(Number(rects[0]?.getAttribute('width'))).toBeCloseTo(Number(track?.getAttribute('width')), 4)
    expect(container.querySelector('polyline')).toBeNull()
    expect(container.querySelector('path')).toBeNull()
  })

  it('splits bars around a missing hour and does not draw the gap', () => {
    const { container } = draw([HDBG_MISSING_HOUR])
    const rects = bars(container)
    expect(rects).toHaveLength(2)
    expect(rects[0]?.getAttribute('data-end')).toBe('2026-10-27T02:00:00Z')
    expect(rects[1]?.getAttribute('data-start')).toBe('2026-10-27T03:00:00Z')
    expect(rects[0]?.getAttribute('fill')).toBe(COLOR_C)
    expect(rects[1]?.getAttribute('fill')).toBe(COLOR_C)
    const first = Number(rects[0]?.getAttribute('width'))
    const secondX = Number(rects[1]?.getAttribute('x'))
    const firstEnd = Number(rects[0]?.getAttribute('x')) + first
    const gap = secondX - firstEnd
    const second = Number(rects[1]?.getAttribute('width'))
    const plot = first + gap + second
    expect(first / plot).toBeCloseTo(2 / 24, 5)
    expect(gap / plot).toBeCloseTo(1 / 24, 5)
    expect(second / plot).toBeCloseTo(21 / 24, 5)
  })

  it('draws stored 50 as a yellow bar', () => {
    const { container } = draw([HDBG_VALUE_50])
    const partial = bars(container).find((rect) => rect.getAttribute('data-value') === '50')
    expect(partial?.getAttribute('fill')).toBe(COLOR_P)
    expect(partial?.getAttribute('data-quality')).toBe('P')
  })
})
