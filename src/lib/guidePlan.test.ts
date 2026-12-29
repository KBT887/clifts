import catalogue from '../../public/gym-guide/exercises.json?raw'
import { beforeEach, expect, test } from 'vitest'
import { LIFTS } from '../data/lifts'
import { listLifts, replacePlan, seedBuiltInLifts, type PlanDay } from '../db'
import { db } from '../db/schema'
import { distinctMoves, draftLift, liftIndex, regions, trackable, type Move } from '../screens/body/guide'
import { plannedRegions, prep, startingBell } from '../screens/body/training'
import { weeklyPlan } from '../screens/planner/weeklyPlan'
import { guidePlan, variations } from './guidePlan'

const moves: Move[] = JSON.parse(catalogue)
const saved = [...LIFTS]
const days: PlanDay[] = [{ scheduleDay: 1, name: 'Push and curl', slots:
  ['push_up', 'dumbbell_curl'].map((exerciseId, order) => ({ exerciseId, order, targetSets: 2, repMin: 8, repMax: 12, restSeconds: 90 })) }]
const profile = { daysPerWeek: 1, focus: 'balanced', equipment: ['flat_bench', 'dumbbells'] }

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map(t => t.clear()))
  await seedBuiltInLifts()
})

test('aliases resolve to stable IDs, with duplicate guide results removed and timed activities kept separate', () => {
  const rows = distinctMoves(moves, liftIndex(saved))
  expect(rows.find(r => r.move.n === 'Pushups')?.lift?.id).toBe('push_up')
  expect(rows.find(r => r.move.n === 'Incline Dumbbell Press')?.lift?.id).toBe('dumbbell_incline_bench_press')
  expect(distinctMoves([moves[0], moves[0]], liftIndex(saved))).toHaveLength(1)
  for (const move of moves.filter(m => m.k === 'cardio' || m.k === 'stretching')) {
    expect(trackable(move)).toBe(false)
    expect(draftLift(move).trackingMode).toBe('seconds')
  }
  expect(draftLift(moves.find(m => m.n === 'Concentration Curls')!).requiredEquipment).toEqual(['dumbbells', 'flat_bench'])
})

test('only reviewed strength variations fit an available gym and respect hidden lifts', () => {
  for (const [id, [name]] of Object.entries(variations)) {
    const parent = saved.find(l => l.id === id)!
    const move = moves.find(m => m.n === name)!
    expect(move.k).toBe('strength')
    expect(draftLift(move).equipment).toBe(parent.equipment)
    expect(draftLift(move).primaryMuscles).toContain(parent.primaryMuscles[0])
  }
  expect(guidePlan(days, saved, ['dumbbells'], new Set(['push_up'])).choices.size).toBe(0)
  expect(guidePlan(days, saved, profile.equipment, new Set()).choices.size).toBe(2)
})

test('plan saves are atomic and reuse real IDs across rebuilds, targeted prep and exports', async () => {
  const preview = guidePlan(days, saved, profile.equipment, new Set())
  await expect(replacePlan([...preview.days, ...preview.days], profile, preview.choices)).rejects.toThrow()
  expect(await listLifts()).toHaveLength(saved.length)
  const routines = await replacePlan(preview.days, profile, preview.choices)
  const lifts = await listLifts()
  expect(lifts).toHaveLength(saved.length + 2)
  const again = guidePlan(days, lifts, profile.equipment, new Set())
  expect(again.days[0].slots.map(s => s.exerciseId)).toEqual(routines[0].slots.map(s => s.exerciseId))
  expect(plannedRegions(routines[0], lifts)).toEqual([1, 3])
  const week = weeklyPlan(routines, lifts)
  expect(week).toHaveLength(7)
  expect(week[0]).toEqual(['Monday · Rest'])
  expect(week[1][1]).toBe('Clock Push-Up · 2 × 8–12 reps · 90 s rest')
  expect(week[1][2]).toContain('Concentration Curls')
})

test('every region has preparation and recovery, and rack estimates never round up', () => {
  expect(prep).toHaveLength(regions.length)
  expect(prep.slice(1).every(pair => pair.every(Boolean))).toBe(true)
  expect(startingBell([2.5, 5, 10], 5, false)).toBe(2.5)
  expect(startingBell([2.5, 5, 10], 5, true)).toBe(5)
  expect(startingBell([5, 10], 5, false)).toBeUndefined()
  expect(startingBell([], 0, true)).toBeUndefined()
})
