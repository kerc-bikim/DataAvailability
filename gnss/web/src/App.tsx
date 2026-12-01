import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { errorMessage, fetchGroups, fetchQuery, fetchStations, saveGroups, toQuery } from './api.ts'
import { ChartModal } from './components/ChartModal.tsx'
import { periodRateLabel, roundStoredRate, StationRateModal } from './components/StationRateModal.tsx'
import { EmptyState } from './components/EmptyState.tsx'
import { Filters } from './components/Filters.tsx'
import { GroupSettings } from './components/GroupSettings.tsx'
import { StationTable } from './components/StationTable.tsx'
import {
  DEMO_END,
  DEMO_END_INPUT,
  DEMO_QUERY_ROWS,
  DEMO_START,
  DEMO_START_INPUT,
} from './fixtures.ts'
import { downloadGapWorkbook, downloadRateWorkbook, gapRows } from './excel.ts'
import { stationsInGroups, type StationGroup } from './groups.ts'
import { orderRows } from './orderRows.ts'
import { buildRateTable } from './rateTable.ts'
import { currentQuarter, fromUtcInput, periodRange, rangePeriod, toUtcInput } from './time.ts'
import type { Draft, StationRow } from './types.ts'

function readDemoFlag(): boolean {
  return new URLSearchParams(window.location.search).get('demo') === '1'
}

function makeDraft(now = Date.now()): Draft {
  const current = currentQuarter(now)
  const range = periodRange(current.year, current.quarter)
  return {
    sta: '',
    start: range.start,
    end: range.end,
    threshold: 99,
    orderby: 'station',
  }
}

export default function App() {
  const [seed] = useState(() => {
    const demo = readDemoFlag()
    const draft = makeDraft()
    if (demo) {
      draft.start = DEMO_START_INPUT
      draft.end = DEMO_END_INPUT
    }
    return { demo, draft }
  })
  const [demo, setDemo] = useState(seed.demo)
  const [draft, setDraft] = useState<Draft>(seed.draft)
  const [applied, setApplied] = useState<Draft>(seed.draft)
  const [rows, setRows] = useState<StationRow[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'query' | 'groups'>('query')
  const [groups, setGroups] = useState<StationGroup[]>([])
  const [savedGroups, setSavedGroups] = useState<StationGroup[]>([])
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([])
  const [catalog, setCatalog] = useState<string[]>([])
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [groupStatus, setGroupStatus] = useState<string | null>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [savingGroups, setSavingGroups] = useState(false)
  const [chart, setChart] = useState<{
    title: string
    start: string
    end: string
    station: string | null
  } | null>(null)
  const [stationRate, setStationRate] = useState<{
    title: string
    groupName: string
    periodLabel: string
    legend: string
    categories: string[]
    values: Array<number | null>
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchGroups(controller.signal)
      .then((loaded) => {
        setGroups(loaded)
        setSavedGroups(loaded)
        setSelectedGroupIds(loaded.map((group) => group.id))
      })
      .catch(() => {
        setGroupStatus(null)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (demo || !searched) return
    const parsed = toQuery(applied)
    if (!parsed.ok) {
      setLoading(false)
      setError(parsed.message)
      setRows([])
      return
    }
    const controller = new AbortController()
    setRows([])
    setLoading(true)
    setError(null)
    const params = parsed.params
    void (async () => {
      try {
        const rowResult = await fetchQuery(params, controller.signal)
        if (controller.signal.aborted) return
        setRows(rowResult)
        setError(null)
      } catch (reason: unknown) {
        if (controller.signal.aborted) return
        setRows([])
        setError(errorMessage(reason) || '조회에 실패했습니다.')
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    })()
    return () => controller.abort()
  }, [applied, demo, searched])

  const shownRows = useMemo(
    () => (demo ? orderRows(DEMO_QUERY_ROWS, draft.orderby) : rows),
    [demo, draft.orderby, rows],
  )
  const startIso = demo ? DEMO_START : fromUtcInput(applied.start)
  const endIso = demo ? DEMO_END : fromUtcInput(applied.end)
  const showResults = shownRows.length > 0 && Boolean(startIso && endIso)

  function onSearch() {
    const stations = stationsInGroups(groups, selectedGroupIds)
    if (stations.length === 0) {
      setDemo(false)
      setLoading(false)
      setRows([])
      setChart(null)
      setError('조회할 그룹을 선택하세요. 그룹이 없으면 그룹 설정에서 먼저 등록하세요.')
      return
    }
    const next = { ...draft, sta: stations.join(',') }
    setDraft(next)
    setSearched(true)
    setApplied(next)
    setDemo(false)
    setSelected(null)
    setChart(null)
  }

  function selectedGroupLabel(): string {
    const names = groups
      .filter((group) => selectedGroupIds.includes(group.id))
      .map((group) => group.name)
    return names.length > 0 ? names.join(', ') : '전체'
  }

  function openStationRate() {
    if (!startIso || !endIso || shownRows.length === 0) return
    const table = buildRateTable(shownRows, startIso, endIso)
    const period = rangePeriod(toUtcInput(Date.parse(startIso)), toUtcInput(Date.parse(endIso)))
    const named = period ? periodRateLabel(period.year, period.period) : null
    const fallback = table.columns[table.columns.length - 1]?.label ?? '구간'
    const last = Math.max(table.columns.length - 1, 0)
    setStationRate({
      title: `${selectedGroupLabel()} · ${named?.periodLabel ?? fallback} 관측소별 수신율`,
      groupName: selectedGroupLabel(),
      periodLabel: named?.periodLabel ?? fallback,
      legend: named?.legend ?? `${fallback} 수신율`,
      categories: table.stations.map((row) => row.station),
      values: table.stations.map((row) => roundStoredRate(row.cells[last] ?? null)),
    })
  }

  function openChart(target: { station: string | null; columnIndex: number }) {
    if (!startIso || !endIso) return
    const column = buildRateTable(shownRows, startIso, endIso).columns[target.columnIndex]
    if (!column) return
    const period = rangePeriod(toUtcInput(column.startMs), toUtcInput(column.endMs))
    const periodMark = period == null ? null : period.period === 'all' ? '전체' : `Q${period.period}`
    const title =
      period != null && periodMark != null && target.station == null
        ? `${selectedGroupLabel()} · ${period.year} ${periodMark} 가용성`
        : target.station
          ? `${target.station} · ${column.label} 가용성`
          : `${column.label} 가용성`
    setChart({
      title,
      start: new Date(column.startMs).toISOString(),
      end: new Date(column.endMs).toISOString(),
      station: target.station,
    })
    setSelected(target.station)
  }

  function exportExcel() {
    if (!startIso || !endIso || shownRows.length === 0) return
    const table = buildRateTable(shownRows, startIso, endIso)
    const period = rangePeriod(toUtcInput(Date.parse(startIso)), toUtcInput(Date.parse(endIso)))
    const stamp = period
      ? `${period.year}_${period.period === 'all' ? '전체' : `Q${period.period}`}`
      : startIso.slice(0, 10)
    const names = groups.filter((group) => selectedGroupIds.includes(group.id)).map((group) => group.name)
    downloadRateWorkbook(`GNSS수신율_${stamp}.xls`, {
      title: names.length > 0 ? `${table.periodTitle} (${names.join(', ')})` : table.periodTitle,
      columns: table.columns.map((column) => column.label),
      average: table.average,
      stations: table.stations,
    })
  }

  function exportGaps() {
    if (!startIso || !endIso || shownRows.length === 0) return
    const period = rangePeriod(toUtcInput(Date.parse(startIso)), toUtcInput(Date.parse(endIso)))
    const stamp = period
      ? `${period.year}_${period.period === 'all' ? '전체' : `Q${period.period}`}`
      : startIso.slice(0, 10)
    downloadGapWorkbook(`GNSS공백_${stamp}.xls`, gapRows(shownRows))
  }

  function changeGroups(next: StationGroup[]) {
    setGroups(next)
    setSelectedGroupIds((current) => current.filter((id) => next.some((group) => group.id === id)))
    setGroupStatus(null)
  }

  function reloadCatalog() {
    const controller = new AbortController()
    setLoadingCatalog(true)
    setCatalogError(null)
    void fetchStations(controller.signal)
      .then((stations) => {
        setCatalog(stations)
        setCatalogError(stations.length === 0 ? 'InfluxDB에 관측소 태그가 없습니다.' : null)
      })
      .catch((reason: unknown) => setCatalogError(errorMessage(reason) || '관측소 목록을 불러오지 못했습니다.'))
      .finally(() => setLoadingCatalog(false))
  }

  function reloadGroups() {
    const controller = new AbortController()
    void fetchGroups(controller.signal)
      .then((loaded) => {
        setGroups(loaded)
        setSavedGroups(loaded)
        setGroupStatus('서버에서 그룹 설정을 불러왔습니다.')
      })
      .catch((reason: unknown) => setGroupStatus(errorMessage(reason) || '그룹 설정을 불러오지 못했습니다.'))
  }

  function persistGroups() {
    setSavingGroups(true)
    void saveGroups(groups)
      .then((saved) => {
        setGroups(saved)
        setSavedGroups(saved)
        setGroupStatus('그룹 설정을 저장했습니다.')
      })
      .catch((reason: unknown) => setGroupStatus(errorMessage(reason) || '그룹 설정을 저장하지 못했습니다.'))
      .finally(() => setSavingGroups(false))
  }

  const groupsDirty = JSON.stringify(groups) !== JSON.stringify(savedGroups)

  return (
    <div className="container">
      <div className="app-shell-top mode-gnss">
        <header className="app-header">
          <h1>관측 가용성</h1>
          <p className="subtitle">지진/공중음파와 GNSS 수신율 조회합니다.</p>
        </header>
        <nav className="product-nav" aria-label="관측 종류">
          <a className="product-link product-link-fdsn" href="/">
            지진/공중음파
          </a>
          <a className="product-link product-link-gnss active" href="/gnss/" aria-current="page">
            GNSS
          </a>
          <a className="product-link product-link-api" href="/?tab=api">
            API 작성
          </a>
        </nav>
        <nav className="app-tabs" role="tablist" aria-label="주요 메뉴">
          <button
            type="button"
            role="tab"
            className={tab === 'query' ? 'app-tab active' : 'app-tab'}
            aria-selected={tab === 'query'}
            onClick={() => setTab('query')}
          >
            분기 수신율
          </button>
          <button
            type="button"
            role="tab"
            className={tab === 'groups' ? 'app-tab app-tab-aside active' : 'app-tab app-tab-aside'}
            aria-selected={tab === 'groups'}
            onClick={() => setTab('groups')}
          >
            그룹 설정
          </button>
        </nav>
      </div>
      {tab === 'groups' ? (
        <GroupSettings
          groups={groups}
          catalog={catalog}
          catalogError={catalogError}
          status={groupStatus}
          dirty={groupsDirty}
          loadingCatalog={loadingCatalog}
          saving={savingGroups}
          onReloadCatalog={reloadCatalog}
          onChange={changeGroups}
          onSave={persistGroups}
          onReload={reloadGroups}
        />
      ) : (
        <Filters
          draft={draft}
          demo={demo}
          loading={loading}
          groups={groups}
          selectedGroupIds={selectedGroupIds}
          onDraft={setDraft}
          onToggleGroup={(id, checked) =>
            setSelectedGroupIds((current) =>
              checked ? [...current, id] : current.filter((item) => item !== id),
            )
          }
          onSelectGroups={setSelectedGroupIds}
          onSearch={onSearch}
          canExport={shownRows.length > 0 && Boolean(startIso && endIso)}
          onExport={exportExcel}
          onExportGaps={exportGaps}
        />
      )}
      {tab === 'query' && error && <p className="error">{error}</p>}
      {tab === 'query' && loading && <p className="status">조회 중…</p>}
      {tab === 'query' && !showResults && <EmptyState onOpenGroups={() => setTab('groups')} />}
      {tab === 'query' && showResults && startIso && endIso && (
        <div className="results">
          <StationTable
            rows={shownRows}
            start={startIso}
            end={endIso}
            selected={selected}
            onOpenChart={openChart}
            onOpenStationRate={openStationRate}
          />
        </div>
      )}
      {stationRate && (
        <StationRateModal
          title={stationRate.title}
          groupName={stationRate.groupName}
          periodLabel={stationRate.periodLabel}
          legend={stationRate.legend}
          categories={stationRate.categories}
          values={stationRate.values}
          onClose={() => setStationRate(null)}
        />
      )}
      {chart && (
        <ChartModal
          title={chart.title}
          rows={chart.station ? shownRows.filter((row) => row.station === chart.station) : shownRows}
          start={chart.start}
          end={chart.end}
          onHighlight={setSelected}
          onClose={() => setChart(null)}
        />
      )}
    </div>
  )
}
