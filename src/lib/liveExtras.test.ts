import { describe, expect, it } from 'vitest'
import type { DraftSet } from '../db/schema'
import { elapsedLabel, formatElapsed, nextUp } from './liveExtras'

describe('formatElapsed', () => {
  it('shows m:ss under an hour and h:mm:ss after', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(65_000)).toBe('1:05')
    expect(formatElapsed(3_599_999)).toBe('59:59')
    expect(formatElapsed(3_600_000)).toBe('1:00:00')
    expect(formatElapsed(3_725_000)).toBe('1:02:05')
  })
  it('never goes negative (clock set back)', () => {
    expect(formatElapsed(-5000)).toBe('0:00')
  })
})

describe('elapsedLabel', () => {
  it('uses whole minutes', () => {
    expect(elapsedLabel(12 * 60_000 + 40_000)).toBe('Elapsed 12 minutes')
    expect(elapsedLabel(60_000)).toBe('Elapsed 1 minute')
  })
})

describe('nextUp', () => {
  const ds = (id: string, slotIndex: number, setOrder: number, over: Partial<DraftSet> = {}): DraftSet => ({
    id, slotIndex, exerciseId: `e${slotIndex}`, repRangeKey: 'k', setOrder, setType: 'working', weight: 185, unit: 'lb', reps: 6, completed: false, completedAt: null, ...over,
  })
  const bench = { name: 'Bench press', equipment: 'barbell', loadMode: 'external' } as const
  const liftOf = (id: string) => (id === 'e1' ? { name: 'Row', equipment: 'dumbbell', loadMode: 'external' } as const : bench)

  it('names the next set of the same lift with its weight and reps', () => {
    const sets = [ds('a', 0, 1, { completed: true }), ds('b', 0, 2), ds('c', 0, 3)]
    expect(nextUp(sets, 0, 'lb', liftOf)).toBe('Next: Set 2 · 185 lb × 6')
  })
  it('names the next lift when the current one is finished', () => {
    const sets = [ds('a', 0, 1, { completed: true }), ds('b', 1, 1)]
    expect(nextUp(sets, 0, 'lb', liftOf)).toBe('Next: Row, set 1')
  })
  it('wraps to an earlier lift left unfinished', () => {
    const sets = [ds('a', 0, 1), ds('b', 1, 1, { completed: true })]
    expect(nextUp(sets, 1, 'lb', liftOf)).toBe('Next: Bench press, set 1')
  })
  it('numbers working sets past warm-ups and labels warm-ups', () => {
    const sets = [ds('w', 0, 1, { setType: 'warmup', weight: 95, reps: 5, completed: true }), ds('a', 0, 2, { completed: true }), ds('b', 0, 3)]
    expect(nextUp(sets, 0, 'lb', liftOf)).toBe('Next: Set 2 · 185 lb × 6')
    expect(nextUp([{ ...sets[0], completed: false }, ds('x', 0, 2)], 0, 'lb', liftOf)).toBe('Next: Warm-up · 95 lb × 5')
  })
  it('matches the set rows for bodyweight, dumbbell and unset weights', () => {
    const bw = () => ({ name: 'Pull-up', equipment: 'bodyweight', loadMode: 'bodyweight_plus_extra' }) as const
    expect(nextUp([ds('a', 0, 1, { weight: 0 })], 0, 'lb', bw)).toBe('Next: Set 1 · BW × 6')
    expect(nextUp([ds('a', 1, 1)], 1, 'lb', liftOf)).toBe('Next: Set 1 · 185 lb ea × 6')
    expect(nextUp([ds('a', 0, 1, { weight: null })], 0, 'lb', liftOf)).toBe('Next: Set 1 · 6 reps')
  })
  it('cues the superset partner with its badge label when resting after A2', () => {
    const sets = [
      ds('a1', 0, 1, { completed: true }),
      ds('a2', 0, 2),
      ds('b1', 1, 1, { completed: true }),
      ds('b2', 1, 2),
    ]
    const labelOf = (slotIndex: number) => (slotIndex === 0 ? 'A1' : slotIndex === 1 ? 'A2' : null)
    expect(nextUp(sets, 1, 'lb', liftOf, { activeSlotIndex: 0, labelOf })).toBe('Up next: A1 Bench press, set 2')
  })
  it('is null when every set is logged', () => {
    expect(nextUp([ds('a', 0, 1, { completed: true })], 0, 'lb', liftOf)).toBeNull()
    expect(nextUp([], null, 'lb', liftOf)).toBeNull()
  })
})
