import { dayOfYear } from './time.ts'

export const COLOR_C = '#16a34a'
export const COLOR_P = '#d97706'
export const COLOR_TRACK = '#f1f5f9'
export const COLOR_GRID = '#e2e8f0'
export const COLOR_SELECTED = '#dbeafe'

export const LANE_LABEL_W = 168
export const LANE_PAD_R = 16
export const LANE_ROW_H = 36
export const LANE_AXIS_H = 46
export const CHART_WIDTH_FALLBACK = 960

const HOUR = 3_600_000
const DAY = 86_400_000
const STEPS = [HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 5 * DAY, 7 * DAY]

export function plotWidth(width: number): number {
  return Math.max(1, width - LANE_LABEL_W - LANE_PAD_R)
}

export function timeToX(ms: number, start: number, end: number, width: number): number {
  return LANE_LABEL_W + ((ms - start) / (end - start)) * plotWidth(width)
}

export function barBox(
  spanStart: number,
  spanEnd: number,
  winStart: number,
  winEnd: number,
  width: number,
): { x: number; width: number } | null {
  const start = Math.max(spanStart, winStart)
  const end = Math.min(spanEnd, winEnd)
  if (!(end > start) || !(winEnd > winStart)) return null
  const x = timeToX(start, winStart, winEnd, width)
  const x2 = timeToX(end, winStart, winEnd, width)
  return { x, width: Math.max(x2 - x, 1) }
}

export function xToTime(x: number, start: number, end: number, width: number): number | null {
  const left = LANE_LABEL_W
  const right = width - LANE_PAD_R
  if (x < left || x > right || !(end > start)) return null
  const rel = (x - left) / (right - left)
  return start + rel * (end - start)
}

export function axisTicks(start: number, end: number): { ms: number; step: number }[] {
  const span = end - start
  if (!(span > 0)) return []
  const step = pickStep(span)
  const ticks: { ms: number; step: number }[] = []
  let cursor = alignStart(start, step)
  while (cursor < end && ticks.length < 16) {
    if (cursor >= start) ticks.push({ ms: cursor, step })
    cursor += step
  }
  return ticks
}

export function tickText(ms: number, step: number): { primary: string; secondary: string } {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  const monthDay = `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
  return {
    primary: step < DAY ? `${monthDay} ${clock}` : `${date.getUTCFullYear()}-${monthDay}`,
    secondary: `DOY ${dayOfYear(ms)}`,
  }
}

function pickStep(span: number): number {
  const target = span / 8
  let best: number = HOUR
  let bestScore = Number.POSITIVE_INFINITY
  for (const step of STEPS) {
    const score = Math.abs(Math.log(step / target))
    if (score < bestScore) {
      best = step
      bestScore = score
    }
  }
  return best
}

function alignStart(start: number, step: number): number {
  const mod = start % step
  if (mod === 0) return start
  return start + (step - mod)
}
