import { buildRateTable } from '../rateTable.ts'
import type { StationRow } from '../types.ts'

type StationTableProps = {
  rows: StationRow[]
  start: string
  end: string
  selected: string | null
  onOpenChart: (target: { station: string | null; columnIndex: number }) => void
  onOpenStationRate: () => void
}

function formatRate(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return (Math.round(value * 100) / 100).toFixed(2)
}

function rateClass(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return ''
  if (value < 90) return 'rate-cell-low'
  if (value < 98) return 'rate-cell-mid'
  return 'rate-cell-high'
}

function RateCell({
  value,
  title,
  onClick,
}: {
  value: number | null
  title: string
  onClick: () => void
}) {
  const label = formatRate(value)
  const className = ['rate-click', rateClass(value)].filter(Boolean).join(' ')
  if (value == null || !Number.isFinite(value)) {
    return <td className={className}>{label}</td>
  }
  return (
    <td className={className}>
      <button type="button" className="rate-link" title={title} onClick={onClick}>
        {label}
      </button>
    </td>
  )
}

export function StationTable({
  rows,
  start,
  end,
  selected,
  onOpenChart,
  onOpenStationRate,
}: StationTableProps) {
  const table = buildRateTable(rows, start, end)

  return (
    <section className="quarterly-results" aria-label="관측소별 수신율">
      <article className="quarterly-group-card">
        <div className="quarterly-group-avg-row">
          <p className="quarterly-group-avg">
            {table.periodTitle}: <strong>{formatRate(table.groupAverage)} %</strong>
          </p>
          <button
            className="btn btn-secondary station-rate-chart-btn"
            type="button"
            onClick={onOpenStationRate}
          >
            관측소별 차트
          </button>
        </div>
        <div className="summary-container">
          <table className="summary-table">
            <thead>
              <tr>
                <th scope="col">관측소</th>
                {table.columns.map((column) => (
                  <th key={column.key} scope="col">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="rate-avg-row">
                <th scope="row">평균</th>
                {table.average.map((value, index) => (
                  <RateCell
                    key={table.columns[index]?.key ?? index}
                    value={value}
                    title="해당 기간 가용성 차트"
                    onClick={() => onOpenChart({ station: null, columnIndex: index })}
                  />
                ))}
              </tr>
              {table.stations.map((station) => (
                <tr key={station.station} data-selected={selected === station.station}>
                  <td>{station.station}</td>
                  {station.cells.map((value, index) => (
                    <RateCell
                      key={table.columns[index]?.key ?? index}
                      value={value}
                      title="가용성 차트 보기"
                      onClick={() => onOpenChart({ station: station.station, columnIndex: index })}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      <p className="hint quarterly-hint">
        숫자를 누르면 해당 기간의 가용성 차트가 열립니다. 관측소별 차트 버튼은 수신율 막대 차트입니다.
      </p>
    </section>
  )
}
