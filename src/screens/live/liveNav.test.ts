import { describe, expect, it } from 'vitest'
import { nextOpenSlotIndex, setDisplayName, workingSetNumber } from './liveNav'

type S = { id: string; slotIndex: number; setOrder: number; setType: 'warmup' | 'working' | 'drop' | 'failure'; completed: boolean }
const s = (id: string, slotIndex: number, setOrder: number, setType: S['setType'], completed = false): S => ({
  id,
  slotIndex,
  setOrder,
  setType,
  completed,
})

describe('workingSetNumber / setDisplayName', () => {
  const sets = [s('w', 0, 1, 'warmup', true), s('a', 0, 2, 'working', true), s('b', 0, 3, 'working'), s('c', 0, 4, 'drop'), s('x', 1, 1, 'working')]

  it('numbers by position among working sets, so the button and "Set N of M" always agree', () => {
    expect(workingSetNumber(sets, sets[2])).toBe(2)
    // Out-of-order logging does not shift the number (it used to read "done + 1").
    const outOfOrder = [s('a', 0, 1, 'working'), s('b', 0, 2, 'working', true), s('c', 0, 3, 'working', true)]
    expect(workingSetNumber(outOfOrder, outOfOrder[0])).toBe(1)
    expect(workingSetNumber(sets, sets[4])).toBe(1)
  })

  it('names sets for toasts', () => {
    expect(setDisplayName(sets, sets[0])).toBe('Warm-up')
    expect(setDisplayName(sets, sets[2])).toBe('Set 2')
    expect(setDisplayName(sets, sets[3])).toBe('Drop set 3')
  })
})

describe('nextOpenSlotIndex', () => {
  const slots = [{ slotIndex: 0 }, { slotIndex: 1 }, { slotIndex: 2 }]

  it('goes to the next lift with open sets, wrapping round to earlier skipped lifts', () => {
    const sets = [s('a', 0, 1, 'working'), s('b', 1, 1, 'working', true), s('c', 2, 1, 'working')]
    expect(nextOpenSlotIndex(slots, sets, 1)).toBe(2)
    const onlyFirst = [s('a', 0, 1, 'working'), s('b', 1, 1, 'working', true), s('c', 2, 1, 'working', true)]
    expect(nextOpenSlotIndex(slots, onlyFirst, 2)).toBe(0)
  })

  it('returns null when every set is done (then the button finishes)', () => {
    const done = [s('a', 0, 1, 'working', true), s('b', 1, 1, 'working', true)]
    expect(nextOpenSlotIndex(slots, done, 0)).toBeNull()
  })
})
