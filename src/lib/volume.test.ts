import { describe, expect, it } from 'vitest'
import type { Exercise, LoggedSet, Routine } from '../db/schema'
import { MUSCLES } from '../data/muscles'
import { weeklyVolume } from './volume'

const lift = (id: string, primaryMuscles: Exercise['primaryMuscles'], secondaryMuscles: Exercise['secondaryMuscles'] = []): Exercise => ({
  id, name: id, aliases: [], equipment: 'barbell', requiredEquipment: [], loadMode: 'external', progressionCategory: 'upper_compound',
  primaryMuscles, secondaryMuscles, defaultRepRange: { min: 5, max: 8 }, defaultRestSeconds: 120, cues: null, isCustom: false,
})
const LIFTS = [lift('bench', ['chest'], ['triceps'])]
const routine = (scheduleDays: number[], exerciseId = 'bench', targetSets = 3): Routine => ({
  id: 'r', name: 'Push', isTemplate: false, scheduleDays, slots: [{ exerciseId, order: 0, targetSets, repMin: 5, repMax: 8, restSeconds: 120 }],
})
const set = (completedAt: Date, setType: LoggedSet['setType'] = 'working', exerciseId = 'bench'): LoggedSet => ({
  id: Math.random().toString(), sessionId: 's', exerciseId, repRangeKey: '5-8', setOrder: 1, setType, weightKg: 60, displayWeight: 135,
  loggedUnit: 'lb', reps: 5, isOffDayFrozen: false, completedAt: completedAt.toISOString(),
})
const get = (v: ReturnType<typeof weeklyVolume>, m: string) => v.find((x) => x.muscle === m)!
// Local time: Wednesday 11 Dec 2024 noon. The week began Monday 9 Dec 00:00 local.
const NOW = new Date(2024, 11, 11, 12, 0)

describe('weeklyVolume', () => {
  it('gives 14 zeros for an empty plan, in MUSCLES order', () => {
    const v = weeklyVolume([], LIFTS, [], NOW)
    expect(v.map((x) => x.muscle)).toEqual(MUSCLES.map((m) => m.id))
    expect(v.every((x) => x.done === 0 && x.target === 0)).toBe(true)
  })
  it('counts a routine once per scheduled day and an unscheduled one not at all', () => {
    expect(get(weeklyVolume([routine([0, 3])], LIFTS, [], NOW), 'chest').target).toBe(6)
    expect(get(weeklyVolume([routine([])], LIFTS, [], NOW), 'chest').target).toBe(0)
  })
  it('counts primary 1 and secondary 0.5', () => {
    const v = weeklyVolume([routine([0])], LIFTS, [set(new Date(2024, 11, 10, 9, 0))], NOW)
    expect(get(v, 'chest')).toMatchObject({ done: 1, target: 3 })
    expect(get(v, 'triceps')).toMatchObject({ done: 0.5, target: 1.5 })
  })
  it('skips warm-ups and counts working, failure and drop sets', () => {
    const d = new Date(2024, 11, 10, 9, 0)
    const v = weeklyVolume([], LIFTS, [set(d, 'warmup'), set(d, 'working'), set(d, 'failure'), set(d, 'drop')], NOW)
    expect(get(v, 'chest').done).toBe(3)
  })
  it('puts the week boundary at Monday 00:00 local', () => {
    const v = weeklyVolume([], LIFTS, [set(new Date(2024, 11, 8, 23, 59)), set(new Date(2024, 11, 9, 0, 0))], NOW)
    expect(get(v, 'chest').done).toBe(1)
  })
  it('ignores unknown lift ids', () => {
    const v = weeklyVolume([routine([0], 'ghost')], LIFTS, [set(new Date(2024, 11, 10), 'working', 'ghost')], NOW)
    expect(v.every((x) => x.done === 0 && x.target === 0)).toBe(true)
  })
})
