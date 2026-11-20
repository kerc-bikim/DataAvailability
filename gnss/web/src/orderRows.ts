import type { OrderBy, StationRow } from './types.ts'

/** Demo-only order. Live results stay in the API's order. */
export function orderRows(rows: readonly StationRow[], orderby: OrderBy): StationRow[] {
  const next = [...rows]
  if (orderby === 'value') {
    next.sort((a, b) => compareValue(a, b) || a.station.localeCompare(b.station))
  } else if (orderby === 'gaps') {
    next.sort(
      (a, b) =>
        a.gap_count - b.gap_count ||
        a.longest_gap_s - b.longest_gap_s ||
        a.station.localeCompare(b.station),
    )
  } else {
    next.sort((a, b) => a.station.localeCompare(b.station))
  }
  return next
}

function compareValue(a: StationRow, b: StationRow): number {
  if (a.value_min == null && b.value_min == null) return 0
  if (a.value_min == null) return 1
  if (b.value_min == null) return -1
  return a.value_min - b.value_min || (a.value_max ?? 0) - (b.value_max ?? 0)
}
