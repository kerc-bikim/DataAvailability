import { useMemo, useState } from 'react'
import { newGroupId, type StationGroup } from '../groups.ts'

type GroupSettingsProps = {
  groups: StationGroup[]
  catalog: string[]
  catalogError: string | null
  status: string | null
  dirty: boolean
  loadingCatalog: boolean
  saving: boolean
  onReloadCatalog: () => void
  onChange: (groups: StationGroup[]) => void
  onSave: () => void
  onReload: () => void
}

export function GroupSettings({
  groups,
  catalog,
  catalogError,
  status,
  dirty,
  loadingCatalog,
  saving,
  onReloadCatalog,
  onChange,
  onSave,
  onReload,
}: GroupSettingsProps) {
  const [filter, setFilter] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [targetId, setTargetId] = useState('')
  const [activeId, setActiveId] = useState('')
  const visible = useMemo(() => {
    const query = filter.trim().toUpperCase()
    if (!query) return catalog
    return catalog.filter((station) => station.toUpperCase().includes(query))
  }, [catalog, filter])
  const active = groups.find((group) => group.id === (activeId || groups[0]?.id)) ?? null
  const target = targetId || groups[0]?.id || ''

  function toggle(station: string) {
    setPicked((current) =>
      current.includes(station) ? current.filter((item) => item !== station) : [...current, station],
    )
  }

  function addGroup() {
    const id = newGroupId()
    onChange([...groups, { id, name: '새 그룹', stations: [] }])
    setActiveId(id)
    setTargetId(id)
  }

  function addPicked() {
    if (!target || picked.length === 0) return
    onChange(
      groups.map((group) => {
        if (group.id !== target) return group
        const seen = new Set(group.stations)
        const stations = [...group.stations]
        for (const station of picked) {
          if (!seen.has(station)) {
            seen.add(station)
            stations.push(station)
          }
        }
        return { ...group, stations }
      }),
    )
    setPicked([])
    setActiveId(target)
  }

  function rename(id: string, name: string) {
    onChange(groups.map((group) => (group.id === id ? { ...group, name } : group)))
  }

  function removeGroup(id: string) {
    onChange(groups.filter((group) => group.id !== id))
    if (activeId === id) setActiveId('')
    if (targetId === id) setTargetId('')
  }

  function removeStation(id: string, station: string) {
    onChange(
      groups.map((group) =>
        group.id === id ? { ...group, stations: group.stations.filter((item) => item !== station) } : group,
      ),
    )
  }

  return (
    <div className="workflow">
      <section className="step-panel" aria-label="관측소 목록에서 그룹에 추가">
        <div className="step-header step-header-tight">
          <span className="step-num">1</span>
          <div>
            <h2>관측소 목록에서 그룹에 추가</h2>
            <p className="step-desc">InfluxDB에 있는 관측소 태그를 모두 불러온 뒤, 필요한 것만 그룹에 넣습니다.</p>
          </div>
        </div>
        <div className="field-row">
          <label className="field field-inline" htmlFor="station-filter">
            관측소명
            <input
              id="station-filter"
              value={filter}
              placeholder="예: HD"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          <button className="btn btn-secondary" type="button" onClick={onReloadCatalog} disabled={loadingCatalog}>
            {loadingCatalog ? '불러오는 중…' : '관측소 목록 불러오기'}
          </button>
          <button className="btn btn-secondary" type="button" onClick={() => setPicked(visible)}>
            전체 선택
          </button>
          <button className="btn btn-secondary" type="button" onClick={() => setPicked([])}>
            전체 해제
          </button>
        </div>
        {catalogError && <p className="error">{catalogError}</p>}
        <div className="station-catalog" role="group" aria-label="관측소 목록">
          {visible.length === 0 ? (
            <p className="hint">관측소 목록 불러오기를 누르면 여기에 관측소가 표시됩니다.</p>
          ) : (
            visible.map((station) => (
              <label key={station} className="check-item">
                <input
                  type="checkbox"
                  checked={picked.includes(station)}
                  onChange={() => toggle(station)}
                />
                {station}
              </label>
            ))
          )}
        </div>
        <div className="field-row">
          <label className="field field-inline" htmlFor="target-group">
            추가할 그룹
            <select id="target-group" value={target} onChange={(event) => setTargetId(event.target.value)}>
              {groups.length === 0 && <option value="">그룹 없음</option>}
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-secondary" type="button" onClick={addPicked} disabled={!target || picked.length === 0}>
            선택 관측소 추가
          </button>
        </div>
      </section>

      <section className="step-panel" aria-label="그룹 목록">
        <div className="step-header step-header-tight">
          <span className="step-num">2</span>
          <div>
            <h2>그룹 목록</h2>
            <p className="step-desc">탭으로 그룹을 전환하고, 이름 수정·삭제 후 저장하세요.</p>
          </div>
          <div className="query-actions">
            <button className="btn btn-secondary" type="button" onClick={addGroup}>
              그룹 추가
            </button>
            <button className="btn btn-primary" type="button" onClick={onSave} disabled={saving}>
              {dirty ? '그룹 설정 저장 *' : '그룹 설정 저장'}
            </button>
            <button className="btn btn-secondary" type="button" onClick={onReload} disabled={saving}>
              다시 불러오기
            </button>
          </div>
        </div>
        {status && <p className="hint">{status}</p>}
        <div className="group-tabs" role="tablist" aria-label="그룹">
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              role="tab"
              className={active?.id === group.id ? 'app-tab active' : 'app-tab'}
              aria-selected={active?.id === group.id}
              onClick={() => setActiveId(group.id)}
            >
              {group.name} {group.stations.length}국
            </button>
          ))}
        </div>
        {active && (
          <div className="group-editor">
            <div className="field-row">
              <label className="field field-inline grow" htmlFor="group-name">
                그룹 이름
                <input
                  id="group-name"
                  value={active.name}
                  onChange={(event) => rename(active.id, event.target.value)}
                />
              </label>
              <span className="hint">{active.stations.length}개 관측소</span>
              <button className="btn btn-danger" type="button" onClick={() => removeGroup(active.id)}>
                그룹 삭제
              </button>
            </div>
            <div className="table-wrap">
              <table className="summary-table">
                <thead>
                  <tr>
                    <th scope="col">관측소</th>
                    <th scope="col"></th>
                  </tr>
                </thead>
                <tbody>
                  {active.stations.length === 0 ? (
                    <tr>
                      <td colSpan={2}>이 그룹에 관측소가 없습니다.</td>
                    </tr>
                  ) : (
                    active.stations.map((station) => (
                      <tr key={station}>
                        <td className="mono">{station}</td>
                        <td>
                          <button
                            className="btn btn-danger"
                            type="button"
                            onClick={() => removeStation(active.id, station)}
                          >
                            삭제
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
