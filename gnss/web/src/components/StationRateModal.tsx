import { useEffect, useRef, useState } from 'react'
import ApexCharts from 'apexcharts/client'
import type { ApexOptions } from 'apexcharts'

type StationRateModalProps = {
  title: string
  groupName: string
  periodLabel: string
  legend: string
  categories: string[]
  values: Array<number | null>
  onClose: () => void
}

type RateOptions = {
  legend: string
  yMin: string
  yMax: string
  labels: boolean
}

function roundRate(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function buildOptions(
  categories: string[],
  values: Array<number | null>,
  groupName: string,
  legendName: string,
  yMin: number,
  yMax: number,
  showDataLabels: boolean,
): ApexOptions {
  const min = Number.isFinite(yMin) ? yMin : 0
  let max = Number.isFinite(yMax) ? yMax : 100
  if (max <= min) max = min + 1
  const seriesName = legendName.trim() || '수신율'
  const data = values.map((value) => (value == null || !Number.isFinite(value) ? null : value))
  return {
    series: [{ name: seriesName, data }],
    chart: {
      type: 'bar',
      height: Math.max(360, Math.min(720, 120 + categories.length * 28)),
      fontFamily: 'Segoe UI, sans-serif',
      toolbar: {
        show: true,
        tools: {
          download: true,
          selection: false,
          zoom: false,
          zoomin: false,
          zoomout: false,
          pan: false,
          reset: false,
        },
        export: {
          csv: { filename: `관측소별수신율_${groupName}` },
          svg: { filename: `관측소별수신율_${groupName}` },
          png: { filename: `관측소별수신율_${groupName}` },
        },
      },
      animations: { enabled: false },
    },
    plotOptions: {
      bar: {
        horizontal: false,
        columnWidth: categories.length > 20 ? '80%' : '55%',
        borderRadius: 3,
        dataLabels: {
          position: 'top',
          orientation: 'vertical',
          hideOverflowingLabels: false,
        },
      },
    },
    colors: ['#1d4ed8'],
    dataLabels: {
      enabled: showDataLabels,
      formatter: (val) => (typeof val === 'number' && Number.isFinite(val) ? val.toFixed(2) : ''),
      offsetY: ((context: { seriesIndex: number; dataPointIndex: number; w: { config: ApexOptions; globals?: { gridHeight?: number } } }) => {
        try {
          const series = context.w.config.series?.[context.seriesIndex]
          const raw =
            series != null && typeof series === 'object' && 'data' in series
              ? series.data?.[context.dataPointIndex]
              : null
          const val = typeof raw === 'number' ? raw : Number.NaN
          if (!Number.isFinite(val)) return -18
          const span = max - min || 1
          const gridHeight = context.w.globals?.gridHeight || 280
          const barPx = Math.max(0, ((val - min) / span) * gridHeight)
          return -Math.max(14, Math.round(barPx * 0.12))
        } catch {
          return -20
        }
      }) as unknown as number,
      offsetX: 0,
      textAnchor: 'middle',
      style: {
        fontSize: '11px',
        fontWeight: 700,
        colors: ['#0f172a'],
      },
      background: {
        enabled: true,
        foreColor: '#0f172a',
        borderRadius: 3,
        padding: 3,
        opacity: 0.92,
        borderWidth: 0,
        backgroundColor: '#ffffff',
      },
      dropShadow: {
        enabled: true,
        top: 1,
        left: 0,
        blur: 2,
        color: '#0f172a',
        opacity: 0.25,
      },
    },
    xaxis: {
      categories,
      labels: {
        rotate: -90,
        rotateAlways: true,
        trim: false,
        hideOverlappingLabels: false,
        maxHeight: 160,
      },
    },
    yaxis: {
      min,
      max,
      title: { text: '수신율 (%)' },
      labels: {
        formatter: (val) => (Number.isFinite(val) ? Number(val).toFixed(0) : ''),
      },
    },
    legend: {
      show: true,
      position: 'top',
      horizontalAlign: 'left',
    },
    tooltip: {
      y: {
        formatter: (val) => (typeof val === 'number' && Number.isFinite(val) ? `${val.toFixed(2)} %` : '—'),
      },
    },
    grid: { padding: { top: 28 } },
  }
}

export function StationRateModal({
  title,
  groupName,
  periodLabel,
  legend,
  categories,
  values,
  onClose,
}: StationRateModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ApexCharts | null>(null)
  const [draft, setDraft] = useState<RateOptions>({ legend, yMin: '0', yMax: '100', labels: true })
  const [applied, setApplied] = useState<RateOptions>(draft)
  const [axisError, setAxisError] = useState<string | null>(null)

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const yMin = Number(applied.yMin)
    const yMax = Number(applied.yMax)
    const chart = new ApexCharts(
      host,
      buildOptions(categories, values, groupName, applied.legend, yMin, yMax, applied.labels),
    )
    chartRef.current = chart
    void chart.render().catch((error: unknown) => {
      console.error(error)
    })
    return () => {
      chartRef.current = null
      chart.destroy()
    }
  }, [applied, categories, groupName, values])

  function apply(next: RateOptions) {
    const yMin = Number(next.yMin)
    const yMax = Number(next.yMax)
    if (!(Number.isFinite(yMin) && Number.isFinite(yMax) && yMax > yMin)) {
      setAxisError('Y축 최대값은 최소값보다 커야 합니다.')
      return
    }
    setAxisError(null)
    setDraft(next)
    setApplied(next)
  }

  async function saveImage() {
    const chart = chartRef.current
    if (!chart) return
    const result = await chart.dataURI({ scale: 2 })
    const uri = 'imgURI' in result ? result.imgURI : null
    if (!uri) return
    const anchor = document.createElement('a')
    const safeName = groupName.replace(/[\\/:*?"<>|]/g, '_')
    anchor.href = uri
    anchor.download = `관측소별수신율_${safeName}_${periodLabel.replace(/\s+/g, '_')}.png`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  return (
    <div className="modal">
      <div className="modal-backdrop" onClick={onClose} />
      <div
        className="modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="station-rate-title"
      >
        <div className="modal-header">
          <h2 id="station-rate-title">{title}</h2>
          <button ref={closeRef} type="button" className="modal-close" aria-label="닫기" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="chart-controls field-row">
          <label className="field field-inline">
            범례
            <input
              className="station-rate-legend"
              type="text"
              maxLength={80}
              autoComplete="off"
              value={draft.legend}
              onChange={(event) => setDraft({ ...draft, legend: event.target.value })}
            />
          </label>
          <label className="field field-inline">
            Y축 최소
            <input
              type="number"
              step="0.1"
              value={draft.yMin}
              onChange={(event) => setDraft({ ...draft, yMin: event.target.value })}
            />
          </label>
          <label className="field field-inline">
            Y축 최대
            <input
              type="number"
              step="0.1"
              value={draft.yMax}
              onChange={(event) => setDraft({ ...draft, yMax: event.target.value })}
            />
          </label>
          <label className="field field-inline chart-toggle">
            <input
              type="checkbox"
              checked={draft.labels}
              onChange={(event) => {
                const next = { ...draft, labels: event.target.checked }
                apply(next)
              }}
            />
            데이터 레이블
          </label>
          <button className="btn btn-secondary" type="button" onClick={() => apply(draft)}>
            적용
          </button>
          <button className="btn btn-primary" type="button" onClick={() => void saveImage()}>
            이미지 저장
          </button>
        </div>
        {axisError && <p className="error">{axisError}</p>}
        <div ref={hostRef} className="chart-container modal-chart station-rate-chart" />
      </div>
    </div>
  )
}

export function periodRateLabel(year: number, period: number | 'all'): { periodLabel: string; legend: string } {
  if (period === 'all') return { periodLabel: `${year} 전체`, legend: '전체 수신율' }
  return { periodLabel: `${year} Q${period}`, legend: `Q${period} 수신율` }
}

export function roundStoredRate(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null
  return roundRate(value)
}
