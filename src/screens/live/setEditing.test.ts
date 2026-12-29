import { describe, expect, it } from 'vitest'
import type { DraftSet } from '../../db'
import {
  addOptimistic,
  commitEdit,
  editingFieldFor,
  parseDraftField,
  reconcileOptimistic,
  settleOptimistic,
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
    // A set-type-only patch gets no optimistic value.
    expect(addOptimistic(new Map(), 's1', { setType: 'drop' }).size).toBe(0)
  })

  it('+ then - then + shows and steps from the tapped value until every queued write lands', () => {
    // The card renders withOptimistic(stored) and reconciles against each store snapshot, as SetTimeline does.
    let stored = set('s1', 135, 8)
    let o: Optimistic = new Map()
    const shown = () => withOptimistic(stored, o).weight
    const tap = (delta: number) => {
      o = addOptimistic(o, 's1', { weight: (shown() ?? 0) + delta })
      o = reconcileOptimistic(o, [stored])
    }
    const land = (weight: number) => {
      stored = set('s1', weight, 8)
      o = reconcileOptimistic(settleOptimistic(o, 's1', ['weight'], true), [stored])
    }
    tap(5)
    tap(-5)
    // Back at the stored value, but two writes are still queued: the value must not be dropped yet.
    expect(shown()).toBe(135)
    expect(o.size).toBe(1)
    land(140)
    // The first write landing never shows its intermediate 140.
    expect(shown()).toBe(135)
    tap(5)
    expect(shown()).toBe(140)
    land(135)
    expect(shown()).toBe(140)
    land(140)
    expect(shown()).toBe(140)
    expect(o.size).toBe(0)
  })

  it('a failed write rolls its field back to the stored value; other fields and sets keep theirs', () => {
    const stored = [set('s1', 135, 8), set('s2', 95, 10)]
    let o: Optimistic = new Map()
    o = addOptimistic(o, 's1', { weight: 140, reps: 9 })
    o = addOptimistic(o, 's2', { reps: 11 })
    o = settleOptimistic(o, 's1', ['weight'], false)
    expect(withOptimistic(stored[0], o)).toMatchObject({ weight: 135, reps: 9 })
    expect(withOptimistic(stored[1], o).reps).toBe(11)
  })

  it('drops drained values once the store echoes them, forgets removed sets, and expires unechoed ones', () => {
    let o: Optimistic = new Map()
    o = addOptimistic(o, 's1', { reps: 10, weight: 140 })
    o = addOptimistic(o, 's2', { reps: 5 })
    o = settleOptimistic(o, 's1', ['reps', 'weight'], true)
    o = settleOptimistic(o, 's2', ['reps'], true)
    // Reps 9 is not the 10 that was written yet: keep it; weight and s2 are echoed: drop them.
    const mid = reconcileOptimistic(o, [set('s1', 140, 9), set('s2', 135, 5)])
    expect([...mid.keys()]).toEqual(['s1 reps'])
    expect(reconcileOptimistic(mid, [set('s1', 140, 10)]).size).toBe(0)
    expect(reconcileOptimistic(o, [])).toEqual(new Map())
    // Nothing to change returns the same map (no re-render loop).
    const same = addOptimistic(new Map(), 's1', { reps: 12 })
    expect(reconcileOptimistic(same, [set('s1', 135, 12)])).toBe(same)
    // Expiry only forgets values whose writes have all landed.
    expect(settleOptimistic(mid, 's1', ['reps'], 'expire').size).toBe(0)
    expect(settleOptimistic(same, 's1', ['reps'], 'expire').size).toBe(1)
  })
})
