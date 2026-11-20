import { useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { formatHours, formatStored, formatUtc, formatValue } from '../format.ts'
import { hoverAt } from '../hover.ts'
import type { HoverInfo } from '../hover.ts'
import {
  CHART_WIDTH_FALLBACK,
  COLOR_C,
  COLOR_GRID,
  COLOR_P,
  COLOR_SELECTED,
  COLOR_TRACK,
  LANE_AXIS_H,
  LANE_LABEL_W,
  LANE_ROW_H,
  axisTicks,
  barBox,
  plotWidth,
  tickText,
  xToTime,
} from '../laneGeometry.ts'
import type { StationRow } from '../types.ts'

const VIRTUAL_AFTER = 40
const VIEW_H = 520

type LaneChartProps = {
  rows: StationRow[]
  start: string
  end: string
  extent: boolean
  threshold: number
  selected: string | null
  onSelect: (station: string) => void
}

type Tip = { hover: HoverInfo; x: number; y: number }

export function LaneChart({ rows, start, end, extent, threshold, selected, onSelect }: LaneChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(CHART_WIDTH_FALLBACK)
  const [scrollTop, setScrollTop] = useState(0)
  const [tip, setTip] = useState<Tip | null>(null)
  const startMs = Date.parse(start)
  const endMs = Date.parse(end)

  useLayoutEffect(() => {
    const element = wrapRef.current
    if (!element) return
    const apply = () => {
      const next = Math.floor(element.clientWidth)
      if (next > 200) setWidth((prev) => (prev === next ? prev : next))
    }
    apply()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(apply)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  if (rows.length === 0) return null
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return <p className="note">기간이 올바르지 않습니다.</p>
  }

  const virtual = rows.length > VIRTUAL_AFTER
  const startIndex = virtual ? Math.max(0, Math.floor(scrollTop / LANE_ROW_H) - 2) : 0
  const visible = virtual ? Math.ceil(VIEW_H / LANE_ROW_H) + 4 : rows.length
  const endIndex = Math.min(rows.length, startIndex + visible)
  const slice = rows.slice(startIndex, endIndex)
  const ticks = axisTicks(startMs, endMs)
  const track = plotWidth(width)

  function timeFromEvent(event: MouseEvent<SVGRectElement>): number | null {
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return null
    const bounds = svg.getBoundingClientRect()
    if (bounds.width <= 0) return null
    const x = ((event.clientX - bounds.left) / bounds.width) * width
    return xToTime(x, startMs, endMs, width)
  }

  function showTip(event: MouseEvent<SVGRectElement>, row: StationRow) {
    const timeMs = timeFromEvent(event)
    if (timeMs == null) {
      setTip(null)
      return
    }
    const hover = hoverAt(row, timeMs, extent, { start: startMs, end: endMs })
    if (!hover) {
      setTip(null)
      return
    }
    const x = Math.max(8, Math.min(event.clientX + 14, window.innerWidth - 280))
    const y = Math.max(8, Math.min(event.clientY + 16, window.innerHeight - 160))
    setTip({ hover, x, y })
  }

  return (
    <div className="lane-chart" ref={wrapRef}>
      <p className="legend">
        <span>
          <i className="swatch" style={{ background: COLOR_C }} />
          완전 · {formatValue(threshold)} 이상
        </span>
        <span>
          <i className="swatch" style={{ background: COLOR_P }} />
          부분 · {formatValue(threshold)} 미만
        </span>
        <span>
          <i className="swatch swatch-empty" />
          기록 없음
        </span>
      </p>
      <div
        className={virtual ? 'lane-scroll' : undefined}
        onScroll={
          virtual
            ? (event) => {
                setScrollTop(event.currentTarget.scrollTop)
              }
            : undefined
        }
      >
        <svg className={virtual ? 'lane-axis is-sticky' : 'lane-axis'} width={width} height={LANE_AXIS_H}>
          <text x={10} y={28} fill="#64748b" fontSize={12}>
            국 · UTC
          </text>
          {ticks.map((tick) => {
            const x = LANE_LABEL_W + ((tick.ms - startMs) / (endMs - startMs)) * track
            const label = tickText(tick.ms, tick.step)
            const anchor = x > width - 72 ? 'end' : x < LANE_LABEL_W + 48 ? 'start' : 'middle'
            return (
              <g key={tick.ms}>
                <line x1={x} x2={x} y1={36} y2={LANE_AXIS_H} stroke={COLOR_GRID} />
                <text x={x} y={14} textAnchor={anchor} fill="#64748b" fontSize={11}>
                  <tspan x={x} dy="0">
                    {label.primary}
                  </tspan>
                  <tspan x={x} dy="13">
                    {label.secondary}
                  </tspan>
                </text>
              </g>
            )
          })}
        </svg>
        <div style={{ position: 'relative', height: rows.length * LANE_ROW_H }}>
          <svg
            role="img"
            aria-label="관측소별 수신율 막대"
            width={width}
            height={slice.length * LANE_ROW_H}
            style={{ position: 'absolute', top: startIndex * LANE_ROW_H, left: 0 }}
            onMouseLeave={() => setTip(null)}
          >
            {slice.map((row, local) => {
              const y = local * LANE_ROW_H
              const global = startIndex + local
              const valueText = formatStored(row.value_min, row.value_max)
              const background =
                row.station === selected ? COLOR_SELECTED : global % 2 === 0 ? '#ffffff' : '#f6f8fb'
              return (
                <g key={row.station} data-station={row.station} onClick={() => onSelect(row.station)}>
                  <rect x={0} y={y} width={width} height={LANE_ROW_H} fill={background} />
                  <text
                    x={10}
                    y={y + LANE_ROW_H / 2}
                    dominantBaseline="middle"
                    fontSize={13}
                    fontFamily="Consolas, ui-monospace, monospace"
                    fill="#0f172a"
                  >
                    {row.station}
                  </text>
                  {valueText !== '—' && (
                    <text
                      x={62}
                      y={y + LANE_ROW_H / 2}
                      dominantBaseline="middle"
                      fontSize={12}
                      fill="#64748b"
                    >
                      {valueText}
                    </text>
                  )}
                  <rect
                    data-testid="lane-track"
                    x={LANE_LABEL_W}
                    y={y + 8}
                    width={track}
                    height={LANE_ROW_H - 16}
                    rx={3}
                    fill={COLOR_TRACK}
                  />
                  {ticks.map((tick) => {
                    const x = LANE_LABEL_W + ((tick.ms - startMs) / (endMs - startMs)) * track
                    return (
                      <line
                        key={`${row.station}-${tick.ms}`}
                        x1={x}
                        x2={x}
                        y1={y}
                        y2={y + LANE_ROW_H}
                        stroke={COLOR_GRID}
                      />
                    )
                  })}
                  {[...row.timespans]
                    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
                    .map((span) => {
                      const box = barBox(Date.parse(span.start), Date.parse(span.end), startMs, endMs, width)
                      if (!box) return null
                      return (
                        <rect
                          key={`${span.start}-${span.end}-${span.value ?? 'mix'}`}
                          data-testid="lane-bar"
                          data-quality={span.quality}
                          data-value={span.value == null ? '' : String(span.value)}
                          data-start={span.start}
                          data-end={span.end}
                          x={box.x}
                          y={y + 8}
                          width={box.width}
                          height={LANE_ROW_H - 16}
                          rx={3}
                          fill={span.quality === 'C' ? COLOR_C : COLOR_P}
                        />
                      )
                    })}
                  <rect
                    className="lane-hit"
                    x={0}
                    y={y}
                    width={width}
                    height={LANE_ROW_H}
                    fill="transparent"
                    onMouseMove={(event) => showTip(event, row)}
                  />
                </g>
              )
            })}
          </svg>
        </div>
      </div>
      {tip && (
        <div className="lane-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <TooltipBody hover={tip.hover} />
        </div>
      )}
    </div>
  )
}

function TooltipBody({ hover }: { hover: HoverInfo }) {
  if (hover.kind === 'empty') {
    return (
      <>
        <strong>{hover.station}</strong>
        <div>기록 없음</div>
        <div>
          UTC {formatUtc(hover.start)} – {formatUtc(hover.end)}
        </div>
        <div>{hover.doyLabel}</div>
      </>
    )
  }
  return (
    <>
      <strong>{hover.station}</strong>
      <div>
        UTC {formatUtc(hover.start)} – {formatUtc(hover.end)}
      </div>
      <div>{hover.doyLabel}</div>
      <div>{formatHours(hover.hours)}</div>
      <div>저장값 {hover.valueLabel}</div>
      <div>{hover.quality === 'C' ? '완전' : '부분'}</div>
    </>
  )
}
