import type { StationGroup } from '../groups.ts'
import type { Draft } from '../types.ts'
import {
  currentQuarter,
  periodRange,
  quarterContaining,
  rangePeriod,
  yearFromStart,
  yearOptions,
  type Period,
} from '../time.ts'

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: 1, label: 'Q1 (1–3월)' },
  { value: 2, label: 'Q2 (4–6월)' },
  { value: 3, label: 'Q3 (7–9월)' },
  { value: 4, label: 'Q4 (10–12월)' },
  { value: 'all', label: '전체 (1–12월)' },
]

function parsePeriod(value: string): Period | null {
  if (value === 'all') return 'all'
  if (value === '1' || value === '2' || value === '3' || value === '4') return Number(value) as Period
  return null
}

type FiltersProps = {
  draft: Draft
  demo: boolean
  loading: boolean
  groups: StationGroup[]
  selectedGroupIds: string[]
  onDraft: (draft: Draft) => void
  onToggleGroup: (id: string, checked: boolean) => void
  onSelectGroups: (ids: string[]) => void
  onSearch: () => void
  canExport: boolean
  onExport: () => void
  onExportGaps: () => void
}

export function Filters({
  draft,
  demo,
  loading,
  groups,
  selectedGroupIds,
  onDraft,
  onToggleGroup,
  onSelectGroups,
  onSearch,
  canExport,
  onExport,
  onExportGaps,
}: FiltersProps) {
  const matched = rangePeriod(draft.start, draft.end)
  const today = currentQuarter()
  const year = matched?.year ?? yearFromStart(draft.start)
  const period: Period = matched?.period ?? quarterContaining(draft.start) ?? today.quarter
  const listed = yearOptions()
  const years = listed.includes(year) ? listed : [...listed, year].sort((a, b) => a - b)

  function choose(nextYear: number, nextPeriod: Period) {
    const range = periodRange(nextYear, nextPeriod)
    onDraft({ ...draft, start: range.start, end: range.end })
  }

  return (
    <form
      className="workflow"
      onSubmit={(event) => {
        event.preventDefault()
        onSearch()
      }}
    >
      <section className="step-panel step-panel-compact toolbar-panel" aria-labelledby="quarterly-toolbar-title">
        <div className="compact-bar">
          <div className="compact-label">
            <span className="step-num" aria-hidden="true">
              Q
            </span>
            <h2 id="quarterly-toolbar-title">분기</h2>
          </div>
          <div className="compact-fields">
            <label className="field field-inline" htmlFor="year">
              연도
              <select
                id="year"
                value={year}
                onChange={(event) => {
                  const nextYear = Number(event.target.value)
                  if (!Number.isInteger(nextYear)) return
                  choose(nextYear, period)
                }}
              >
                {years.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="field field-inline" htmlFor="quarter">
              기간
              <select
                id="quarter"
                value={String(period)}
                onChange={(event) => {
                  const nextPeriod = parsePeriod(event.target.value)
                  if (nextPeriod == null) return
                  choose(year, nextPeriod)
                }}
              >
                {PERIOD_OPTIONS.map((option) => (
                  <option key={String(option.value)} value={String(option.value)}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-primary" type="submit" disabled={loading && !demo}>
              {loading && !demo ? '조회 중…' : '수신율 조회'}
            </button>
            <button className="btn btn-secondary" type="button" disabled={!canExport} onClick={onExport}>
              엑셀 다운로드
            </button>
            <button className="btn btn-secondary" type="button" disabled={!canExport} onClick={onExportGaps}>
              공백 다운로드
            </button>
          </div>
        </div>
        <div className="quarterly-group-picker" aria-labelledby="quarterly-group-picker-title">
          <div className="list-toolbar">
            <span id="quarterly-group-picker-title" className="picker-title">
              조회할 그룹
            </span>
            <div className="btn-row">
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => onSelectGroups(groups.map((group) => group.id))}
              >
                전체 선택
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => onSelectGroups([])}>
                전체 해제
              </button>
            </div>
          </div>
          {groups.length === 0 ? (
            <p className="hint">그룹이 없습니다. 그룹 설정 탭에서 먼저 등록하세요.</p>
          ) : (
            <div className="group-check-list" role="group" aria-label="조회할 그룹">
              {groups.map((group) => (
                <label key={group.id} className="group-check-item">
                  <input
                    type="checkbox"
                    checked={selectedGroupIds.includes(group.id)}
                    onChange={(event) => onToggleGroup(group.id, event.target.checked)}
                  />
                  {group.name}
                </label>
              ))}
            </div>
          )}
        </div>
      </section>
    </form>
  )
}
