import { describe, expect, it } from 'vitest'
import type { Session } from '../../db/schema'
import { dayInfoByDate, monthGrid } from './calendar'

const session = (id: string, startedAt: Date, over: Partial<Session> = {}): Session => ({
  id,
  startedAt: startedAt.toISOString(),
  completedAt: null,
  routineId: null,
  routineSnapshotName: 'Upper A',
  isOffDayFrozen: false,
  notes: '',
  source: 'live',
  ...over,
})

describe('monthGrid', () => {
  it('starts weeks on Monday and pads the last week', () => {
    // December 2026 starts on a Tuesday: one leading blank, 31 days, trailing blanks to fill the week.
    const g = monthGrid(2026, 11)
    expect(g[0]).toEqual([null, 1, 2, 3, 4, 5, 6])
    expect(g.every((w) => w.length === 7)).toBe(true)
    expect(g.flat().filter((d) => d !== null)).toHaveLength(31)
    expect(g.at(-1)).toEqual([28, 29, 30, 31, null, null, null])
  })

  it('has no leading blanks for a month that starts on Monday', () => {
    // June 2026 starts on a Monday and has 30 days.
    const g = monthGrid(2026, 5)
    expect(g[0]).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(g.at(-1)).toEqual([29, 30, null, null, null, null, null])
  })

  it('has six leading blanks for a month that starts on Sunday', () => {
    // February 2026 starts on a Sunday and is exactly four weeks plus one day.
    const g = monthGrid(2026, 1)
    expect(g[0]).toEqual([null, null, null, null, null, null, 1])
    expect(g.flat().filter((d) => d !== null)).toHaveLength(28)
    expect(g).toHaveLength(5)
  })

  it('gives a leap February 29 days', () => {
    const g = monthGrid(2028, 1)
    expect(g.flat().filter((d) => d !== null)).toHaveLength(29)
    expect(g[0]).toEqual([null, 1, 2, 3, 4, 5, 6]) // 1 Feb 2028 is a Tuesday
  })

  it('has no trailing blank row when the month ends on Sunday', () => {
    // 31 May 2026 is a Sunday.
    const g = monthGrid(2026, 4)
    expect(g.at(-1)?.at(-1)).toBe(31)
  })
})

describe('dayInfoByDate', () => {
  it('counts a workout on the local day it started, even if it ran past midnight', () => {
    const s = session('a', new Date(2026, 11, 12, 23, 40), { completedAt: new Date(2026, 11, 13, 0, 50).toISOString() })
    const m = dayInfoByDate([s], 2026, 11)
    expect(m.get(12)).toEqual({ count: 1, offOnly: false })
    expect(m.has(13)).toBe(false)
  })

  it('counts two workouts on one day', () => {
    const m = dayInfoByDate([session('a', new Date(2026, 11, 5, 7)), session('b', new Date(2026, 11, 5, 18))], 2026, 11)
    expect(m.get(5)).toEqual({ count: 2, offOnly: false })
  })

  it('marks a day with only off-day sessions, but not a day that also has a real one', () => {
    const off = session('a', new Date(2026, 11, 3, 9), { isOffDayFrozen: true })
    const real = session('b', new Date(2026, 11, 4, 9))
    const offToo = session('c', new Date(2026, 11, 4, 19), { isOffDayFrozen: true })
    const m = dayInfoByDate([off, real, offToo], 2026, 11)
    expect(m.get(3)).toEqual({ count: 1, offOnly: true })
    expect(m.get(4)).toEqual({ count: 2, offOnly: false })
  })

  it('ignores sessions from other months', () => {
    const m = dayInfoByDate([session('a', new Date(2026, 10, 30, 22)), session('b', new Date(2027, 0, 1, 1))], 2026, 11)
    expect(m.size).toBe(0)
  })
})
