import { buildRateTable } from '../rateTable.ts'
import type { StationRow } from '../types.ts'

type StationTableProps = {
  rows: StationRow[]
  start: string
  end: string
  selected: string | null
  onOpenChart: (target: { station: string | null; columnIndex: number | null }) => void
}

function formatRate(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return (Math.round(value * 100) / 100).toFixed(2)
}

export function StationTable({ rows, start, end, selected, onOpenChart }: StationTableProps) {
  const table = buildRateTable(rows, start, end)

  return (
    <section className="rate-section" aria-label="관측소별 수신율">
      <div className="rate-head">
        <p className="rate-average">
          {table.periodTitle}: <strong>{formatRate(table.groupAverage)} %</strong>
        </p>
        <div className="query-actions">
          <button className="btn btn-secondary" type="button" onClick={() => onOpenChart({ station: null, columnIndex: null })}>
            관측소별 차트
          </button>
        </div>
      </div>
      <div className="table-wrap">
        <table className="summary-table rate-table">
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
                <td key={table.columns[index]?.key ?? index}>
                  {value == null ? (
                    '—'
                  ) : (
                    <button
                      type="button"
                      className="rate-value"
                      title="해당 기간 가용성 차트"
                      onClick={() => onOpenChart({ station: null, columnIndex: index })}
                    >
                      {formatRate(value)}
                    </button>
                  )}
                </td>
              ))}
            </tr>
            {table.stations.map((station) => (
              <tr key={station.station} data-selected={selected === station.station}>
                <th scope="row">{station.station}</th>
                {station.cells.map((value, index) => (
                  <td key={table.columns[index]?.key ?? index}>
                    {value == null ? (
                      '—'
                    ) : (
                      <button
                        type="button"
                        className="rate-value"
                        title="가용성 차트 보기"
                        onClick={() => onOpenChart({ station: station.station, columnIndex: index })}
                      >
                        {formatRate(value)}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">숫자 또는 관측소별 차트를 누르면 해당 기간의 가용성 차트가 열립니다.</p>
    </section>
  )
}
