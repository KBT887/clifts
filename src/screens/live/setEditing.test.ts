import { describe, expect, it } from 'vitest'
import type { DraftSet } from '../../db'
import {
  addOptimistic,
  commitEdit,
  editingFieldFor,
  parseDraftField,
  reconcileOptimistic,
  withOptimistic,
  type EditTarget,
  type Optimistic,
} from './setEditing'

const opts = { timed: false, maxWeight: 1500 }

function set(id: string, weight: number | null, reps: number, completed = false): DraftSet {
  return {
    id,
    slotIndex: 0,
    exerciseId: 'barbell_bench_press',
    repRangeKey: '6-8',
    setOrder: 1,
    setType: 'working',
    weight,
    unit: 'lb',
    reps,
    completed,
    completedAt: completed ? '2026-12-21T10:00:00.000Z' : null,
  }
}

describe('editing one set at a time', () => {
  it('only the row being edited gets the input, even while a completed set and the active set are both open', () => {
    const target: EditTarget = { setId: 'set_done_1', field: 'reps' }
    expect(editingFieldFor(target, 'set_done_1')).toBe('reps')
    // The active set renders its cards too, but never an input for another row's edit.
    expect(editingFieldFor(target, 'set_active_2')).toBeNull()
    expect(editingFieldFor(null, 'set_active_2')).toBeNull()
  })

  it('typing into a completed set saves into that set, not the active one', () => {
    const target: EditTarget = { setId: 'set_done_1', field: 'reps' }
    expect(commitEdit(target, '7', opts)).toEqual({ setId: 'set_done_1', patch: { reps: 7 } })
    expect(commitEdit({ setId: 'set_done_1', field: 'weight' }, '185', opts)).toEqual({
      setId: 'set_done_1',
      patch: { weight: 185 },
    })
    expect(commitEdit(null, '7', opts)).toBeNull()
  })
})

describe('parseDraftField', () => {
  it('parses weights (comma decimals, clamp, blank clears) and reps (round, clamp, timed seconds)', () => {
    expect(parseDraftField('weight', ' 102,5 ', opts)).toEqual({ weight: 102.5 })
    expect(parseDraftField('weight', '99999', opts)).toEqual({ weight: 1500 })
    expect(parseDraftField('weight', '', opts)).toEqual({ weight: null })
    expect(parseDraftField('weight', 'abc', opts)).toBeNull()
    expect(parseDraftField('weight', '-5', opts)).toBeNull()
    expect(parseDraftField('reps', '7.6', opts)).toEqual({ reps: 8 })
    expect(parseDraftField('reps', '250', opts)).toEqual({ reps: 100 })
    expect(parseDraftField('reps', '0', { ...opts, timed: true })).toEqual({ reps: 1 })
    expect(parseDraftField('reps', '900', { ...opts, timed: true })).toEqual({ reps: 600 })
    // A cleared reps box keeps the old count rather than saving 0.
    expect(parseDraftField('reps', '  ', opts)).toBeNull()
  })
})

describe('optimistic stepper values', () => {
  it('quick taps step from the latest tapped value, not the stale stored one', () => {
    const stored = set('s1', 135, 8)
    let o: Optimistic = new Map()
    o = addOptimistic(o, 's1', { reps: withOptimistic(stored, o).reps + 1 })
    o = addOptimistic(o, 's1', { reps: withOptimistic(stored, o).reps + 1 })
    expect(withOptimistic(stored, o).reps).toBe(10)
    o = addOptimistic(o, 's1', { weight: 140 })
    expect(withOptimistic(stored, o)).toMatchObject({ weight: 140, reps: 10 })
  })

  it('drops values once the store echoes them, keeps ones still in flight, and forgets removed sets', () => {
    let o: Optimistic = new Map()
    o = addOptimistic(o, 's1', { reps: 10, weight: 140 })
    o = addOptimistic(o, 's2', { reps: 5 })
    // First write landed (reps 9): still waiting for 10.
    const mid = reconcileOptimistic(o, [set('s1', 140, 9), set('s2', 135, 5)])
    expect([...mid.entries()]).toEqual([['s1', { reps: 10 }]])
    const done = reconcileOptimistic(mid, [set('s1', 140, 10)])
    expect(done.size).toBe(0)
    expect(reconcileOptimistic(o, [])).toEqual(new Map())
    // Nothing to change returns the same map (no re-render loop).
    const same = addOptimistic(new Map(), 's1', { reps: 12 })
    expect(reconcileOptimistic(same, [set('s1', 135, 8)])).toBe(same)
  })
})
