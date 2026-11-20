import { useEffect, useRef } from 'react'
import ApexCharts from 'apexcharts/client'
import type { ApexOptions } from 'apexcharts'
import { formatDateDoy, formatValue } from '../format.ts'
import { buildRangeSeries } from '../rangeSeries.ts'
import type { RangePoint } from '../rangeSeries.ts'
import type { StationRow } from '../types.ts'

const COLORS = ['#22c55e', '#f59e0b', '#ef4444']

type AvailabilityChartProps = {
  rows: StationRow[]
  start: string
  end: string
  onSelect: (station: string) => void
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function seriesData(series: ApexOptions['series'], index: number): unknown[] | null {
  const item = series?.[index]
  if (item == null || typeof item !== 'object' || !('data' in item) || !Array.isArray(item.data)) return null
  return item.data
}

function isPoint(value: unknown): value is RangePoint {
  if (value == null || typeof value !== 'object') return false
  const point = value as { x?: unknown; y?: unknown }
  return typeof point.x === 'string' && Array.isArray(point.y) && point.y.length >= 2
}

function tooltipHtml(name: string, point: RangePoint): string {
  const value =
    point.value == null ? '' : `<div>저장값 ${escapeHtml(formatValue(point.value))}</div>`
  return (
    `<div class="apexcharts-tooltip-rangebar">` +
    `<div><strong>${escapeHtml(name)} · ${escapeHtml(point.x)}</strong></div>` +
    `<div>시작: ${escapeHtml(formatDateDoy(point.y[0], true))}</div>` +
    `<div>종료: ${escapeHtml(formatDateDoy(point.y[1], true))}</div>` +
    value +
    `</div>`
  )
}

export function AvailabilityChart({ rows, start, end, onSelect }: AvailabilityChartProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const startMs = Date.parse(start)
  const endMs = Date.parse(end)
  const seriesKey = JSON.stringify(buildRangeSeries(rows, startMs, endMs))

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || !(endMs > startMs)) return
    const series = JSON.parse(seriesKey) as ReturnType<typeof buildRangeSeries>
    const options: ApexOptions = {
      series,
      colors: COLORS,
      chart: {
        type: 'rangeBar',
        height: Math.max(300, Math.max(rows.length, 1) * 28),
        toolbar: { show: true },
        zoom: { enabled: true },
        animations: { enabled: false },
        fontFamily: 'Segoe UI, sans-serif',
        events: {
          dataPointSelection(_event, _chart, config) {
            if (config == null) return
            const point = seriesData(config.w.config.series, config.seriesIndex)?.[config.dataPointIndex]
            if (isPoint(point)) onSelectRef.current(point.x)
          },
        },
      },
      plotOptions: {
        bar: {
          horizontal: true,
          rangeBarGroupRows: true,
          barHeight: '70%',
        },
      },
      stroke: { width: 0 },
      dataLabels: { enabled: false },
      xaxis: {
        type: 'datetime',
        min: startMs,
        max: endMs,
        labels: {
          datetimeUTC: true,
          format: 'yyyy-MM-dd HH:mm',
          hideOverlappingLabels: true,
        },
      },
      yaxis: {
        labels: { maxWidth: 140 },
      },
      legend: { show: true, position: 'top' },
      grid: { borderColor: '#e2e8f0', padding: { left: 16, right: 0 } },
      tooltip: {
        custom: ({ seriesIndex, dataPointIndex, w }) => {
          const item = w.config.series?.[seriesIndex]
          const point = seriesData(w.config.series, seriesIndex)?.[dataPointIndex]
          const name = item != null && typeof item === 'object' && 'name' in item ? String(item.name) : ''
          if (!isPoint(point)) return ''
          return tooltipHtml(name, point)
        },
      },
    }
    const chart = new ApexCharts(host, options)
    void chart.render().catch((error: unknown) => {
      console.error(error)
    })
    return () => {
      chart.destroy()
    }
  }, [endMs, rows.length, seriesKey, startMs])

  if (rows.length === 0) return null
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || !(endMs > startMs)) {
    return <p className="note">기간이 올바르지 않습니다.</p>
  }
  return <div ref={hostRef} className="availability-range" />
}
