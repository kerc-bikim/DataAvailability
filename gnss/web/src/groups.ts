export type StationGroup = {
  id: string
  name: string
  stations: string[]
}

export function newGroupId(): string {
  const salt = Math.random().toString(36).slice(2, 7)
  return `g_${Date.now().toString(36)}_${salt}`
}

/** Unique station codes from the checked groups, in first-seen order. */
export function stationsInGroups(groups: StationGroup[], selectedIds: string[]): string[] {
  const chosen = new Set(selectedIds)
  const codes: string[] = []
  const seen = new Set<string>()
  for (const group of groups) {
    if (!chosen.has(group.id)) continue
    for (const station of group.stations) {
      const code = station.trim()
      if (!code || seen.has(code)) continue
      seen.add(code)
      codes.push(code)
    }
  }
  return codes
}
