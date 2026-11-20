import { formatHours, formatUtc } from '../format.ts'
import { instantDoy } from '../time.ts'
import type { StationRow } from '../types.ts'

type GapPanelProps = {
  row: StationRow
  onClose: () => void
}

export function GapPanel({ row, onClose }: GapPanelProps) {
  return (
    <section className="step-panel" aria-label={`${row.station} 갭`}>
      <div className="panel-head">
        <h2>{row.station} 갭</h2>
        <span>{row.gap_count}건</span>
        <button className="btn btn-secondary" type="button" onClick={onClose}>
          닫기
        </button>
      </div>
      {row.gaps.length === 0 ? (
        <p className="note">이 구간에 기록 공백이 없습니다.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">시작 (UTC)</th>
                <th scope="col">종료 (UTC)</th>
                <th scope="col">시간</th>
              </tr>
            </thead>
            <tbody>
              {row.gaps.map((gap) => (
                <tr key={`${gap.start}-${gap.end}`}>
                  <td>
                    <span>{formatUtc(gap.start)}</span>
                    <span className="sub">{instantDoy(gap.start)}</span>
                  </td>
                  <td>
                    <span>{formatUtc(gap.end)}</span>
                    <span className="sub">{instantDoy(gap.end)}</span>
                  </td>
                  <td>{formatHours(gap.hours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
