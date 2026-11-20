import type { StationGroup } from './groups.ts'
import { fromUtcInput } from './time.ts'
import type {
  AvailabilitySummary,
  Draft,
  Gap,
  Quality,
  QueryParams,
  StationRow,
  TimeSpan,
  ViewMode,
} from './types.ts'

/** Node proxies this prefix to the GNSS FastAPI, which still serves `/api/...`. */
export function apiRoot(): string {
  const configured = import.meta.env.VITE_API_ROOT
  if (typeof configured !== 'string') return '/api/gnss'
  const trimmed = configured.trim().replace(/\/$/, '')
  return trimmed === '' ? '/api/gnss' : trimmed
}

export function availabilityUrl(kind: ViewMode | 'summary', params: QueryParams): string {
  const query = new URLSearchParams()
  query.set('sta', params.sta.trim())
  query.set('start', params.start)
  query.set('end', params.end)
  query.set('threshold', String(params.threshold))
  query.set('orderby', params.orderby)
  return `${apiRoot()}/availability/${kind}?${query.toString()}`
}

export function toQuery(draft: Draft): { ok: true; params: QueryParams } | { ok: false; message: string } {
  const start = fromUtcInput(draft.start)
  const end = fromUtcInput(draft.end)
  if (!start || !end) return { ok: false, message: '시작·종료 시각 형식이 올바르지 않습니다.' }
  if (Date.parse(end) <= Date.parse(start)) {
    return { ok: false, message: '종료 시각은 시작 시각보다 뒤여야 합니다.' }
  }
  if (!Number.isFinite(draft.threshold) || draft.threshold < 0 || draft.threshold > 100) {
    return { ok: false, message: '임계값은 0에서 100 사이여야 합니다.' }
  }
  return {
    ok: true,
    params: {
      sta: draft.sta.trim(),
      start,
      end,
      threshold: draft.threshold,
      orderby: draft.orderby,
    },
  }
}

export async function fetchQuery(params: QueryParams, signal: AbortSignal): Promise<StationRow[]> {
  return parseRows(await getJson(availabilityUrl('query', params), signal))
}

export async function fetchExtent(params: QueryParams, signal: AbortSignal): Promise<StationRow[]> {
  return parseRows(await getJson(availabilityUrl('extent', params), signal))
}

export async function fetchSummary(params: QueryParams, signal: AbortSignal): Promise<AvailabilitySummary> {
  return parseSummary(await getJson(availabilityUrl('summary', params), signal))
}

export async function fetchStations(signal: AbortSignal): Promise<string[]> {
  const body = await getJson(`${apiRoot()}/stations`, signal)
  if (!isRecord(body) || !Array.isArray(body.stations)) {
    throw new Error('관측소 목록 응답이 올바르지 않습니다.')
  }
  return body.stations.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
}

export async function fetchGroups(signal: AbortSignal): Promise<StationGroup[]> {
  const body = await getJson(`${apiRoot()}/station-groups`, signal)
  return parseGroups(body)
}

export async function saveGroups(groups: StationGroup[], signal?: AbortSignal): Promise<StationGroup[]> {
  let response: Response
  try {
    response = await fetch(`${apiRoot()}/station-groups`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ groups }),
      signal,
    })
  } catch (error) {
    if (isAbort(error)) throw error
    throw new TypeError('API에 연결하지 못했습니다.')
  }
  const text = await response.text()
  const body = text ? (JSON.parse(text) as unknown) : null
  if (!response.ok) {
    const detail = isRecord(body) && typeof body.detail === 'string' ? body.detail : ''
    throw new Error(detail ? `그룹 저장 실패 (${response.status}): ${detail}` : `그룹 저장 실패 (${response.status})`)
  }
  return parseGroups(body)
}

function parseGroups(body: unknown): StationGroup[] {
  if (!isRecord(body) || !Array.isArray(body.groups)) {
    throw new Error('그룹 설정 응답이 올바르지 않습니다.')
  }
  return body.groups.map((item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      throw new Error('그룹 항목이 올바르지 않습니다.')
    }
    const stations = Array.isArray(item.stations)
      ? item.stations.filter((station): station is string => typeof station === 'string')
      : []
    return { id: item.id, name: item.name, stations }
  })
}

export function errorMessage(error: unknown): string {
  if (isAbort(error)) return ''
  if (error instanceof TypeError) {
    return 'API에 연결하지 못했습니다. 127.0.0.1:8000 에서 서버를 실행하세요.'
  }
  if (error instanceof Error && error.message) return error.message
  return '조회에 실패했습니다.'
}

export function parseRows(body: unknown): StationRow[] {
  const list = Array.isArray(body)
    ? body
    : isRecord(body) && Array.isArray(body.stations)
      ? body.stations
      : null
  if (!list) throw new Error('조회 응답에 관측소 목록이 없습니다.')
  return list.map(parseRow)
}

export function parseSummary(body: unknown): AvailabilitySummary {
  if (!isRecord(body)) throw new Error('요약 응답이 올바르지 않습니다.')
  return {
    station_count: pickNumber(body, ['station_count'], '국 수'),
    stations_with_data: pickNumber(body, ['stations_with_data'], '점 있는 국 수'),
    stations_below_threshold: pickNumber(
      body,
      ['stations_below_threshold', 'below_threshold_count'],
      '임계값 미만 국 수',
    ),
    gap_count: pickNumber(body, ['gap_count'], '갭 수'),
  }
}

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { signal })
  } catch (error) {
    if (isAbort(error)) throw error
    throw new TypeError('API에 연결하지 못했습니다.')
  }
  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text) as unknown
    } catch {
      body = null
    }
  }
  if (!response.ok) {
    const detail = isRecord(body) && typeof body.detail === 'string' ? body.detail : ''
    throw new Error(detail ? `조회 실패 (${response.status}): ${detail}` : `조회 실패 (${response.status})`)
  }
  if (body == null) throw new Error('응답이 JSON이 아닙니다.')
  return body
}

function parseRow(value: unknown): StationRow {
  if (!isRecord(value)) throw new Error('관측소 행 형식이 올바르지 않습니다.')
  const station = value.station
  if (typeof station !== 'string' || station.trim() === '') {
    throw new Error('관측소 코드가 없습니다.')
  }
  if (!Array.isArray(value.timespans) || !Array.isArray(value.gaps)) {
    throw new Error('구간 목록이 올바르지 않습니다.')
  }
  return {
    station,
    value_min: nullableNumber(value.value_min, 'value_min'),
    value_max: nullableNumber(value.value_max, 'value_max'),
    gap_count: requiredNumber(value.gap_count, 'gap_count'),
    longest_gap_s: requiredNumber(value.longest_gap_s, 'longest_gap_s'),
    timespans: value.timespans.map(parseSpan),
    gaps: value.gaps.map(parseGap),
  }
}

function parseSpan(value: unknown): TimeSpan {
  if (!isRecord(value)) throw new Error('막대 형식이 올바르지 않습니다.')
  if (!isQuality(value.quality)) throw new Error('quality는 C 또는 P여야 합니다.')
  return {
    start: requiredString(value.start, 'start'),
    end: requiredString(value.end, 'end'),
    quality: value.quality,
    hours: requiredNumber(value.hours, 'hours'),
    value: nullableNumber(value.value, 'value'),
  }
}

function parseGap(value: unknown): Gap {
  if (!isRecord(value)) throw new Error('갭 형식이 올바르지 않습니다.')
  return {
    start: requiredString(value.start, 'start'),
    end: requiredString(value.end, 'end'),
    hours: requiredNumber(value.hours, 'hours'),
  }
}

function pickNumber(record: Record<string, unknown>, keys: readonly string[], label: string): number {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  }
  throw new Error(`요약 응답에 ${label} 필드가 없습니다.`)
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} 값이 없습니다.`)
  return value
}

function requiredNumber(value: unknown, label: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  throw new Error(`${label} 값이 숫자가 아닙니다.`)
}

function nullableNumber(value: unknown, label: string): number | null {
  if (value == null) return null
  return requiredNumber(value, label)
}

function isQuality(value: unknown): value is Quality {
  return value === 'C' || value === 'P'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}
