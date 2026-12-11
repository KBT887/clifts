import { describe, expect, it } from 'vitest'
import type { DraftSet, LoggedSet, SetType } from '../../db'
import { lastTimeLabels } from './lastTime'

const ex = { equipment: 'barbell', loadMode: 'external' } as const
const bw = { equipment: 'bodyweight', loadMode: 'bodyweight_plus_extra' } as const

const prev = (setOrder: number, setType: SetType, kg: number, reps: number, lb = kg * 2): LoggedSet => ({
  id: `p${setOrder}`,
  sessionId: 's',
  exerciseId: 'e',
  repRangeKey: '6-8',
  setOrder,
  setType,
  weightKg: kg,
  displayWeight: lb,
  loggedUnit: 'lb',
  reps,
  isOffDayFrozen: false,
  completedAt: '2026-01-01',
})
const draft = (id: string, setType: SetType): DraftSet => ({
  id,
  slotIndex: 0,
  exerciseId: 'e',
  repRangeKey: '6-8',
  setOrder: 1,
  setType,
  weight: null,
  unit: 'lb',
  reps: 0,
  completed: false,
  completedAt: null,
})

describe('lastTimeLabels', () => {
  it('matches warm-ups and working sets by position within their type', () => {
    const labels = lastTimeLabels(
      [prev(2, 'working', 80, 6, 185), prev(1, 'warmup', 40, 10, 95), prev(3, 'working', 80, 5, 185)],
      [draft('w1', 'warmup'), draft('a', 'working'), draft('b', 'working')],
      'lb',
      ex,
    )
    expect(labels.get('w1')).toBe('Last: 95 lb × 10')
    expect(labels.get('a')).toBe('Last: 185 lb × 6')
    expect(labels.get('b')).toBe('Last: 185 lb × 5')
  })

  it('omits rows with no match when last time had fewer sets', () => {
    const labels = lastTimeLabels([prev(1, 'working', 80, 6, 185)], [draft('a', 'working'), draft('b', 'working'), draft('w', 'warmup')], 'lb', ex)
    expect(labels.has('a')).toBe(true)
    expect(labels.has('b')).toBe(false)
    expect(labels.has('w')).toBe(false)
  })

  it('returns nothing with no history', () => {
    expect(lastTimeLabels([], [draft('a', 'working')], 'lb', ex).size).toBe(0)
  })

  it('converts to the session unit', () => {
    const labels = lastTimeLabels([prev(1, 'working', 100, 5, 220.5)], [draft('a', 'working')], 'kg', ex)
    expect(labels.get('a')).toBe('Last: 100 kg × 5')
  })

  it('shows reps only for bodyweight without added load', () => {
    const labels = lastTimeLabels([prev(1, 'working', 0, 12, 0), prev(2, 'working', 10, 8, 22)], [draft('a', 'working'), draft('b', 'working')], 'lb', bw)
    expect(labels.get('a')).toBe('Last: 12 reps')
    expect(labels.get('b')).toBe('Last: BW + 22 lb × 8')
  })
})
