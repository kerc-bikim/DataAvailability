import { dayOfYear } from './time.ts'

/** UTC year-month-day, with the time when it is not midnight. DOY sits in parentheses. */
export function formatDateDoy(ms: number, withTime = false): string {
  if (!Number.isFinite(ms)) return '—'
  const date = new Date(ms)
  const pad = (part: number) => String(part).padStart(2, '0')
  const ymd = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
  const midnight = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0
  const head = withTime || !midnight ? `${ymd} ${clock}` : ymd
  return `${head} (DOY ${dayOfYear(ms)})`
}

/** UTC clock as YYYY-MM-DDTHH:MM:SS, without a timezone suffix. */
export function formatIso8601(value: string): string {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return ''
  const date = new Date(ms)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
}

export function formatUtc(value: string | number): string {
  const ms = typeof value === 'number' ? value : Date.parse(value)
  if (Number.isNaN(ms)) return '—'
  const date = new Date(ms)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

export function formatValue(value: number): string {
  const rounded = Math.round(value * 100) / 100
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded)
  return `${text}%`
}

/** Single stored value, or min~max. Never an average that treats gaps as zero. */
export function formatStored(min: number | null, max: number | null): string {
  if (min == null || max == null) return '—'
  if (Math.abs(min - max) < 0.001) return formatValue(min)
  return `${formatValue(min)} ~ ${formatValue(max)}`
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours)) return '—'
  const rounded = Math.round(hours * 100) / 100
  const text = Number.isInteger(rounded) ? rounded.toFixed(0) : String(rounded)
  return `${text}시간`
}

export function formatDuration(seconds: number, gapCount: number): string {
  if (gapCount <= 0) return '—'
  const total = Math.max(0, Math.round(seconds))
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3_600)
  const minutes = Math.floor((total % 3_600) / 60)
  const secs = total % 60
  const parts: string[] = []
  if (days) parts.push(`${days}일`)
  if (hours) parts.push(`${hours}시간`)
  if (minutes) parts.push(`${minutes}분`)
  if (secs && total < 3_600) parts.push(`${secs}초`)
  return parts.length > 0 ? parts.join(' ') : '0초'
}
