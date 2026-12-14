import { describe, expect, it } from 'vitest'
import type { Exercise, LoggedSet, Routine } from '../db/schema'
import {
  buildRestDayRecovery,
  buildTrainingRecoveryNote,
  freshnessGroups,
  muscleFreshness,
  weekRecoveryMap,
  weekSessionSummaries,
} from './freshness'

const NOW = new Date('2026-12-10T12:00:00.000Z')
const H = 3_600_000

const lift = (id: string, primaryMuscles: string[], secondaryMuscles: string[] = []) =>
  ({ id, primaryMuscles, secondaryMuscles }) as unknown as Exercise
const bench = lift('bench', ['chest'], ['triceps', 'shoulders'])
const squat = lift('squat', ['quads'], ['glutes'])
const lifts = [bench, squat]

let n = 0
const set = (exerciseId: string, hoursAgo: number, setType: LoggedSet['setType'] = 'working') =>
  ({ id: `s${n++}`, exerciseId, setType, completedAt: new Date(NOW.getTime() - hoursAgo * H).toISOString() }) as LoggedSet
const many = (exerciseId: string, hoursAgo: number, count: number) => Array.from({ length: count }, () => set(exerciseId, hoursAgo))
const status = (sets: LoggedSet[], muscle = 'chest', now = NOW) => muscleFreshness(sets, lifts, now).find((m) => m.muscle === muscle)!

describe('muscleFreshness', () => {
  it('is all fresh with an empty log', () => {
    const all = muscleFreshness([], lifts, NOW)
    expect(all).toHaveLength(14)
    expect(all.every((m) => m.status === 'fresh' && m.hoursSince === null && m.load === 0)).toBe(true)
  })

  it('splits just worked and recovering at 24 hours', () => {
    expect(status([set('bench', 23.99)]).status).toBe('just')
    expect(status([set('bench', 24)]).status).toBe('recovering')
  })

  it('splits recovering and fresh at 48 hours when the load is under 8', () => {
    expect(status(many('bench', 47.99, 7)).status).toBe('recovering')
    expect(status(many('bench', 48, 7)).status).toBe('fresh')
  })

  it('keeps 48 to 72 hours recovering at a load of 8 or more, and ends it at 72', () => {
    expect(status(many('bench', 48, 8)).status).toBe('recovering')
    expect(status(many('bench', 71.99, 8)).status).toBe('recovering')
    expect(status(many('bench', 72, 8)).status).toBe('fresh')
    expect(status(many('bench', 72, 8)).load).toBe(0)
  })

  it('counts primary as 1 and secondary as 0.5', () => {
    const sets = many('bench', 30, 3)
    expect(status(sets, 'chest').load).toBe(3)
    expect(status(sets, 'triceps').load).toBe(1.5)
    expect(status(sets, 'quads').load).toBe(0)
  })

  it('reaches the load-8 rule through secondary weighting', () => {
    // 16 bench sets are 8 for triceps (secondary), 15 are 7.5.
    expect(status(many('bench', 50, 16), 'triceps').status).toBe('recovering')
    expect(status(many('bench', 50, 15), 'triceps').status).toBe('fresh')
  })

  it('ignores warm-ups', () => {
    expect(status([set('bench', 1, 'warmup')]).status).toBe('fresh')
    expect(status([set('bench', 1, 'warmup'), set('bench', 30)]).hoursSince).toBe(30)
  })

  it('uses the latest time and adds the loads when a muscle is worked twice', () => {
    const r = status([...many('bench', 60, 5), ...many('bench', 10, 4)])
    expect(r.hoursSince).toBe(10)
    expect(r.load).toBe(9)
    expect(r.status).toBe('just')
  })

  it('leaves a muscle never trained fresh with no hours', () => {
    expect(status([set('squat', 1)], 'chest')).toMatchObject({ status: 'fresh', hoursSince: null, load: 0 })
  })

  it('skips lifts it does not know', () => {
    expect(status([set('mystery', 1)]).status).toBe('fresh')
  })

  it('measures real elapsed time across a clock change', () => {
    // US clocks went forward on 2026-03-08: 24 real hours before NOW below crosses that night.
    const now = new Date('2026-03-08T20:00:00.000Z')
    const s = { id: 'x', exerciseId: 'bench', setType: 'working', completedAt: new Date(now.getTime() - 23.5 * H).toISOString() } as LoggedSet
    expect(status([s], 'chest', now)).toMatchObject({ hoursSince: 23.5, status: 'just' })
  })

  it('treats a set stamped after now (clock set back) as just worked', () => {
    expect(status([set('bench', -2)]).status).toBe('just')
  })
})

describe('freshnessGroups', () => {
  it('lists muscles by group in body order', () => {
    const g = freshnessGroups([set('bench', 1), set('squat', 30)], lifts, NOW)
    expect(g.just).toEqual(['chest', 'shoulders', 'triceps'])
    expect(g.recovering).toEqual(['glutes', 'quads'])
    expect(g.fresh).toHaveLength(14 - 5)
  })
})

describe('rest-day recovery briefing, weekly recap & training-day spacing', () => {
  const lowerRoutine: Routine = {
    id: 'r_lower',
    name: 'Lower A',
    isTemplate: false,
    scheduleDays: [2],
    slots: [{ exerciseId: 'squat', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 150 }],
  }
  const upperRoutine: Routine = {
    id: 'r_upper',
    name: 'Upper A',
    isTemplate: false,
    scheduleDays: [0],
    slots: [{ exerciseId: 'bench', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 150 }],
  }

  it('builds anatomical heat levels, weekly workout summaries, and sleep/protein/next-up recovery beats', () => {
    const weekIso = new Date('2026-12-07T00:00:00.000Z').toISOString()
    const benchSets = many('bench', 20, 4).map((s) => ({ ...s, sessionId: 'sess_mon' }))
    const workouts = [
      { id: 'sess_mon', routineSnapshotName: 'Upper A', startedAt: benchSets[0].completedAt, completedAt: benchSets[0].completedAt },
    ]
    const map = weekRecoveryMap(benchSets, benchSets, lifts, NOW)
    expect(map.totalWeekSets).toBe(4)
    expect(map.levels.chest).toBeGreaterThan(0.5)
    expect(map.workedMuscles[0]).toMatchObject({ muscle: 'chest', sets: 4, status: 'just' })

    const summary = weekSessionSummaries(workouts, benchSets, lifts, weekIso)
    expect(summary).toHaveLength(1)
    expect(summary[0]).toMatchObject({ name: 'Upper A', setCount: 4, muscles: ['chest'] })

    const brief = buildRestDayRecovery({
      map,
      next: { routine: lowerRoutine, dayName: 'Friday' },
      lifts,
      coachSex: 'female',
      coachStyle: 'explain',
    })
    expect(brief.lead).toContain('chest')
    expect(brief.lead).not.toContain('!')
    expect(brief.beats.map((b) => b.label)).toEqual(['Sleep', 'Protein', 'Next up'])
    expect(brief.beats[0].text).toMatch(/sleep/i)
    expect(brief.beats[0].text).toContain('chest')
    expect(brief.beats[1].text).toMatch(/protein/i)
    expect(brief.beats[1].text).not.toMatch(/calorie|kcal|RPE|RIR/i)
    expect(brief.beats[2].text).toContain('Lower A')
    expect(brief.beats[2].text).toContain('quads')
  })

  it('explains why today skips recently worked chest for recovery on a Lower day', () => {
    const recentBench = many('bench', 26, 4)
    const note = buildTrainingRecoveryNote({
      todayRoutine: lowerRoutine,
      recentSets: recentBench,
      lifts,
      now: NOW,
      coachSex: 'female',
      coachStyle: 'explain',
    })
    expect(note).not.toBeNull()
    expect(note!.kind).toBe('protected')
    expect(note!.suggestFreshBuild).toBe(false)
    expect(note!.text).toContain('chest')
    expect(note!.text).toContain('quads')
    expect(note!.text).toMatch(/recovery|recover/i)
    expect(note!.text).not.toContain('!')
  })

  it('warns calmly and suggests Build Fresh when today overlaps a still-recovering muscle', () => {
    const recentBench = many('bench', 18, 4)
    const note = buildTrainingRecoveryNote({
      todayRoutine: upperRoutine,
      recentSets: recentBench,
      lifts,
      now: NOW,
      coachSex: 'male',
      coachStyle: 'straight',
    })
    expect(note).not.toBeNull()
    expect(note!.kind).toBe('overlap')
    expect(note!.suggestFreshBuild).toBe(true)
    expect(note!.text).toMatch(/chest/i)
    expect(note!.text).toMatch(/fresh/i)
  })
})
