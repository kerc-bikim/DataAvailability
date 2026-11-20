import { describe, expect, it } from 'vitest'
import { stationsInGroups, type StationGroup } from './groups.ts'

const groups: StationGroup[] = [
  { id: 'a', name: '서해', stations: ['HDBG', 'SUWN'] },
  { id: 'b', name: '남해', stations: ['SUWN', 'PART'] },
]

describe('stationsInGroups', () => {
  it('joins the selected groups without repeating a station', () => {
    expect(stationsInGroups(groups, ['b', 'a'])).toEqual(['HDBG', 'SUWN', 'PART'])
  })

  it('is empty when nothing is selected', () => {
    expect(stationsInGroups(groups, [])).toEqual([])
  })
})
