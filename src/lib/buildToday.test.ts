import { describe, expect, it } from 'vitest'
import { availableEquipment, canDo } from '../data/equipment'
import { GYM_PRESETS } from '../data/gymPresets'
import { LIFTS } from '../data/lifts'
import type { MuscleId } from '../data/muscles'
import type { Exercise, GymProfile, LoggedSet, Routine } from '../db/schema'
import { estimateMinutes } from '../screens/today/helpers'
import {
  ADHOC_ROUTINE_ID,
  BUILD_MINUTES,
  FOCUS_OPTIONS,
  TRIM_MINUTES,
  buildFreshWorkout,
  formatFreshnessHint,
  trimRoutineForTime,
  type BuildFocus,
} from './buildToday'

const NOW = new Date('2026-12-12T15:00:00.000Z')
const HOUR_MS = 3_600_000
const LIFT_BY_ID = new Map(LIFTS.map((l) => [l.id, l]))

const gymById = (id: string): Pick<GymProfile, 'equipmentIds'> => {
  const preset = GYM_PRESETS.find((g) => g.id === id)
  if (!preset) throw new Error(`Unknown preset ${id}`)
  return { equipmentIds: [...preset.equipmentIds] }
}

const COMMERCIAL = gymById('gym_commercial')
const HOME = gymById('gym_home')
const TRAVEL = gymById('gym_travel')
const BODYWEIGHT: Pick<GymProfile, 'equipmentIds'> = { equipmentIds: [] }

let setCounter = 0
function logged(exerciseId: string, hoursAgo: number, setType: LoggedSet['setType'] = 'working'): LoggedSet {
  return {
    id: `s_${setCounter++}`,
    sessionId: 'sess_1',
    exerciseId,
    repRangeKey: '6-10',
    setOrder: 1,
    setType,
    weightKg: 60,
    displayWeight: 135,
    loggedUnit: 'lb',
    reps: 8,
    isOffDayFrozen: false,
    completedAt: new Date(NOW.getTime() - hoursAgo * HOUR_MS).toISOString(),
  }
}

function assertCompoundsBeforeIsolations(routine: Routine, lifts: readonly Exercise[] = LIFTS) {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  let seenIsolation = false
  for (const slot of routine.slots) {
    const lift = byId.get(slot.exerciseId)
    expect(lift).toBeDefined()
    const iso = lift!.progressionCategory === 'isolation'
    if (iso) seenIsolation = true
    else expect(seenIsolation).toBe(false)
  }
}

function makeSixLiftRoutine(): Routine {
  return {
    id: 'routine_upper_a',
    name: 'Upper A',
    isTemplate: false,
    scheduleDays: [0, 3],
    slots: [
      { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 5, repMax: 8, restSeconds: 180 },
      { exerciseId: 'pull_up', order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 150 },
      { exerciseId: 'dumbbell_incline_bench_press', order: 2, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
      { exerciseId: 'cable_seated_row', order: 3, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
      { exerciseId: 'dumbbell_lateral_raise', order: 4, targetSets: 3, repMin: 10, repMax: 15, restSeconds: 75 },
      { exerciseId: 'cable_triceps_pushdown', order: 5, targetSets: 3, repMin: 10, repMax: 15, restSeconds: 90 },
    ],
  }
}

describe('buildFreshWorkout', () => {
  it('returns a transient ad-hoc routine with 2 to 6 lifts fitting every minute cap across all focus options', () => {
    for (const { id: focus } of FOCUS_OPTIONS) {
      for (const minutes of BUILD_MINUTES) {
        const res = buildFreshWorkout({ minutes, focus, gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
        expect(res.routine.id).toBe(ADHOC_ROUTINE_ID)
        expect(res.routine.isTemplate).toBe(false)
        expect(res.routine.scheduleDays).toEqual([])
        expect(res.routine.slots.length).toBeGreaterThanOrEqual(2)
        expect(res.routine.slots.length).toBeLessThanOrEqual(6)
        expect(res.minutes).toBe(estimateMinutes(res.routine.slots))
        expect(res.minutes).toBeLessThanOrEqual(minutes)
        expect(res.routine.slots.every((s, idx) => s.order === idx && s.targetSets >= 2)).toBe(true)
        expect(new Set(res.routine.slots.map((s) => s.exerciseId)).size).toBe(res.routine.slots.length)
        assertCompoundsBeforeIsolations(res.routine)
      }
    }
  })

  it('scales lift count and total working sets upward with larger minute caps', () => {
    const r20 = buildFreshWorkout({ minutes: 20, focus: 'full', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    const r30 = buildFreshWorkout({ minutes: 30, focus: 'full', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    const r45 = buildFreshWorkout({ minutes: 45, focus: 'full', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    const r60 = buildFreshWorkout({ minutes: 60, focus: 'full', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })

    expect(r20.routine.slots.length).toBeLessThanOrEqual(r30.routine.slots.length)
    expect(r30.routine.slots.length).toBeLessThanOrEqual(r45.routine.slots.length)
    expect(r45.routine.slots.length).toBeLessThanOrEqual(r60.routine.slots.length)
    expect(r20.minutes).toBeLessThan(r30.minutes)
    expect(r30.minutes).toBeLessThan(r45.minutes)
    expect(r45.minutes).toBeLessThan(r60.minutes)
  })

  it('matches target muscle groups for upper, lower, push, and pull focuses', () => {
    const allowed: Record<Exclude<BuildFocus, 'fresh' | 'full'>, ReadonlySet<MuscleId>> = {
      upper: new Set(['chest', 'lats', 'shoulders', 'upper_back', 'triceps', 'biceps', 'forearms']),
      lower: new Set(['quads', 'hamstrings', 'glutes', 'calves', 'abs', 'lower_back', 'adductors']),
      push: new Set(['chest', 'shoulders', 'triceps']),
      pull: new Set(['lats', 'upper_back', 'biceps', 'forearms', 'lower_back']),
    }
    for (const focus of ['upper', 'lower', 'push', 'pull'] as const) {
      const res = buildFreshWorkout({ minutes: 45, focus, gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
      for (const slot of res.routine.slots) {
        const lift = LIFT_BY_ID.get(slot.exerciseId)!
        expect(allowed[focus].has(lift.primaryMuscles[0])).toBe(true)
      }
    }
  })

  it('respects canDo 100% for Home Gym, Hotel / Travel Gym, and Bodyweight-only checklists across all focuses and times', () => {
    for (const gym of [HOME, TRAVEL, BODYWEIGHT]) {
      const avail = availableEquipment(gym.equipmentIds)
      for (const { id: focus } of FOCUS_OPTIONS) {
        for (const minutes of BUILD_MINUTES) {
          const res = buildFreshWorkout({ minutes, focus, gym, lifts: LIFTS, recentSets: [], now: NOW })
          expect(res.routine.slots.length).toBeGreaterThanOrEqual(2)
          expect(res.minutes).toBeLessThanOrEqual(minutes)
          for (const slot of res.routine.slots) {
            const lift = LIFT_BY_ID.get(slot.exerciseId)!
            expect(canDo(lift, avail)).toBe(true)
          }
        }
      }
    }
  })

  it('avoids just-worked chest, shoulders, and triceps when focus is fresh after bench press', () => {
    const recentSets = [logged('barbell_bench_press', 2), logged('barbell_bench_press', 2), logged('barbell_bench_press', 2)]
    const res = buildFreshWorkout({ minutes: 30, focus: 'fresh', gym: COMMERCIAL, lifts: LIFTS, recentSets, now: NOW })
    const worked = new Set<MuscleId>(['chest', 'shoulders', 'triceps'])

    expect(res.routine.slots.length).toBe(4)
    for (const slot of res.routine.slots) {
      const lift = LIFT_BY_ID.get(slot.exerciseId)!
      for (const m of lift.primaryMuscles) expect(worked.has(m)).toBe(false)
      for (const m of lift.secondaryMuscles) expect(worked.has(m)).toBe(false)
    }
    expect(res.summary).toBe('4 lifts · about 30 min · focuses on fresh muscles')
    expect(res.freshnessHint).toContain('Fresh:')
    expect(res.freshnessHint).not.toContain('Chest')
  })

  it('falls back cleanly when every muscle is fresh (no recent sets)', () => {
    const res = buildFreshWorkout({ minutes: 30, focus: 'fresh', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    expect(res.routine.slots.length).toBe(4)
    expect(res.minutes).toBeLessThanOrEqual(30)
    expect(res.freshnessHint).toBe('Fresh: all muscles')
    expect(res.summary).toContain('focuses on fresh muscles')
    assertCompoundsBeforeIsolations(res.routine)
  })

  it('falls back cleanly when every muscle was just worked in the last 24 hours', () => {
    // Cover all 14 muscles within the last 3 hours so every muscle is in the "just" group.
    const allWorkedIds = [
      'barbell_bench_press',
      'barbell_back_squat',
      'barbell_deadlift',
      'pull_up',
      'barbell_overhead_press',
      'barbell_curl',
      'standing_calf_raise',
      'crunch',
    ]
    const recentSets = allWorkedIds.map((id) => logged(id, 3))
    const res = buildFreshWorkout({ minutes: 30, focus: 'fresh', gym: COMMERCIAL, lifts: LIFTS, recentSets, now: NOW })
    expect(res.routine.slots.length).toBeGreaterThanOrEqual(2)
    expect(res.routine.slots.length).toBeLessThanOrEqual(6)
    expect(res.minutes).toBeLessThanOrEqual(30)
    expect(res.summary).toContain('balanced mix')
    expect(res.freshnessHint).toBe('All muscles worked in the last 24 hours')
  })

  it('prefers fresh muscles first and recovering muscles before just-worked muscles when most muscles were trained', () => {
    // Quads/glutes/adductors/lower_back recovering (30h ago); upper body + calves + abs just worked (2h ago); only hamstrings fresh?
    // Actually deadlift hits hamstrings + glutes; let's leave calves + abs fresh, quads/glutes recovering, upper body just worked.
    const recentSets = [
      logged('barbell_bench_press', 2), // chest, shoulders, triceps -> just
      logged('pull_up', 2), // lats, upper_back, biceps, forearms -> just
      logged('barbell_deadlift', 30), // hamstrings, glutes, lower_back, upper_back, forearms, quads -> recovering (except upper_back/forearms already just)
      logged('cable_hip_adduction', 2), // adductors -> just
    ]
    const res = buildFreshWorkout({ minutes: 30, focus: 'fresh', gym: COMMERCIAL, lifts: LIFTS, recentSets, now: NOW })
    const primaries = res.routine.slots.map((s) => LIFT_BY_ID.get(s.exerciseId)!.primaryMuscles[0])
    // Must include the fresh muscles (abs / calves) and recovering legs rather than just-worked chest/lats/biceps.
    expect(primaries.some((m) => m === 'abs' || m === 'calves')).toBe(true)
    expect(primaries.every((m) => m !== 'chest' && m !== 'lats' && m !== 'shoulders')).toBe(true)
  })

  it('is strictly deterministic for the same inputs and independent of Dexie alphabetical lift order', () => {
    const recentSets = [logged('barbell_bench_press', 4)]
    const a = buildFreshWorkout({ minutes: 45, focus: 'fresh', gym: TRAVEL, lifts: LIFTS, recentSets, now: NOW })
    const b = buildFreshWorkout({ minutes: 45, focus: 'fresh', gym: TRAVEL, lifts: LIFTS, recentSets, now: NOW })
    expect(a).toEqual(b)

    // IndexedDB returns exercises sorted alphabetically by id (e.g. assisted_dip before barbell_bench_press).
    const alphabetical = [...LIFTS].sort((x, y) => x.id.localeCompare(y.id))
    const canonicalUpper = buildFreshWorkout({ minutes: 30, focus: 'upper', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    const idbUpper = buildFreshWorkout({ minutes: 30, focus: 'upper', gym: COMMERCIAL, lifts: alphabetical, recentSets: [], now: NOW })
    expect(idbUpper).toEqual(canonicalUpper)
    expect(idbUpper.routine.slots[0].exerciseId).toBe('barbell_bench_press')
  })

  it('formats freshness hint quietly for partial fresh muscles and all-worked states', () => {
    expect(formatFreshnessHint([], LIFTS, NOW)).toBe('Fresh: all muscles')
    const afterBench = formatFreshnessHint([logged('barbell_bench_press', 2)], LIFTS, NOW)
    expect(afterBench.startsWith('Fresh: ')).toBe(true)
    expect(afterBench).not.toContain('Chest')
    expect(afterBench).toContain('Quads')
  })

  it('skips hidden lifts when alternatives exist and falls back safely when every doable lift is hidden', () => {
    const base = buildFreshWorkout({ minutes: 30, focus: 'upper', gym: COMMERCIAL, lifts: LIFTS, recentSets: [], now: NOW })
    const firstId = base.routine.slots[0].exerciseId
    const withoutFirst = buildFreshWorkout({
      minutes: 30,
      focus: 'upper',
      gym: COMMERCIAL,
      lifts: LIFTS,
      recentSets: [],
      now: NOW,
      hiddenIds: new Set([firstId]),
    })
    expect(withoutFirst.routine.slots.map((s) => s.exerciseId)).not.toContain(firstId)
    expect(withoutFirst.routine.slots.length).toBeGreaterThanOrEqual(2)
    expect(withoutFirst.minutes).toBeLessThanOrEqual(30)

    // Safe fallback: hiding all lifts still builds a valid workout in both commercial and bodyweight gyms.
    const allHidden = new Set(LIFTS.map((l) => l.id))
    for (const gym of [COMMERCIAL, BODYWEIGHT]) {
      for (const focus of ['fresh', 'push'] as const) {
        const fallback = buildFreshWorkout({ minutes: 30, focus, gym, lifts: LIFTS, recentSets: [], now: NOW, hiddenIds: allHidden })
        expect(fallback.routine.slots.length).toBeGreaterThanOrEqual(2)
        expect(fallback.minutes).toBeLessThanOrEqual(30)
      }
    }
  })
})

describe('trimRoutineForTime', () => {
  it('trims a 6-lift routine cleanly to 20, 30, and 40 minutes while keeping compounds first', () => {
    const source = makeSixLiftRoutine()
    const origMinutes = estimateMinutes(source.slots)
    expect(origMinutes).toBeGreaterThan(40)

    for (const minutes of TRIM_MINUTES) {
      const res = trimRoutineForTime({ routine: source, minutes, lifts: LIFTS })
      expect(res.routine.id).toBe(ADHOC_ROUTINE_ID)
      expect(res.routine.isTemplate).toBe(false)
      expect(res.routine.scheduleDays).toEqual([])
      expect(res.minutes).toBe(estimateMinutes(res.routine.slots))
      expect(res.minutes).toBeLessThanOrEqual(minutes)
      expect(res.routine.slots.length).toBeGreaterThanOrEqual(2)
      expect(res.routine.slots.every((s, idx) => s.order === idx && s.targetSets >= 2)).toBe(true)
      assertCompoundsBeforeIsolations(res.routine)
    }

    const t20 = trimRoutineForTime({ routine: source, minutes: 20, lifts: LIFTS })
    const t40 = trimRoutineForTime({ routine: source, minutes: 40, lifts: LIFTS })
    expect(t20.routine.slots.length).toBeLessThan(source.slots.length)
    expect(t20.routine.slots[0].exerciseId).toBe('barbell_bench_press')
    expect(t20.routine.slots[1].exerciseId).toBe('pull_up')
    expect(t40.routine.slots.length).toBeGreaterThanOrEqual(t20.routine.slots.length)
  })

  it('never mutates the source routine or its slots', () => {
    const source = makeSixLiftRoutine()
    const snapshot = structuredClone(source)
    Object.freeze(source)
    Object.freeze(source.slots)
    for (const slot of source.slots) Object.freeze(slot)

    const trimmed = trimRoutineForTime({ routine: source, minutes: 20, lifts: LIFTS })
    expect(source).toEqual(snapshot)
    expect(trimmed.routine).not.toBe(source)
    expect(trimmed.routine.slots).not.toBe(source.slots)
  })

  it('leaves a routine that already fits within the minute cap unchanged', () => {
    const shortRoutine: Routine = {
      id: 'r_short',
      name: 'Quick Full',
      isTemplate: false,
      scheduleDays: [1],
      slots: [
        { exerciseId: 'barbell_back_squat', order: 0, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
        { exerciseId: 'barbell_bench_press', order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
      ],
    }
    const res = trimRoutineForTime({ routine: shortRoutine, minutes: 30, lifts: LIFTS })
    expect(res.trimmed).toBe(false)
    expect(res.droppedCount).toBe(0)
    expect(res.setsRemoved).toBe(0)
    expect(res.routine.slots).toEqual(shortRoutine.slots)
    expect(res.summary).toContain('fits as planned')
  })

  it('keeps compounds ahead of isolations even when the saved routine started with an isolation', () => {
    const reversed: Routine = {
      id: 'r_rev',
      name: 'Arms first',
      isTemplate: false,
      scheduleDays: [2],
      slots: [
        { exerciseId: 'barbell_curl', order: 0, targetSets: 4, repMin: 8, repMax: 12, restSeconds: 90 },
        { exerciseId: 'barbell_bench_press', order: 1, targetSets: 4, repMin: 5, repMax: 8, restSeconds: 180 },
        { exerciseId: 'pull_up', order: 2, targetSets: 4, repMin: 5, repMax: 8, restSeconds: 150 },
        { exerciseId: 'cable_triceps_pushdown', order: 3, targetSets: 4, repMin: 10, repMax: 15, restSeconds: 90 },
      ],
    }
    const res = trimRoutineForTime({ routine: reversed, minutes: 20, lifts: LIFTS })
    expect(res.minutes).toBeLessThanOrEqual(20)
    expect(res.routine.slots.map((s) => s.exerciseId)).toEqual(['barbell_bench_press', 'pull_up'])
    expect(res.routine.slots.every((s) => s.targetSets >= 2)).toBe(true)
  })

  it('never leaves fewer than 2 lifts when the routine has at least 2 lifts, even with very long custom rests', () => {
    const longRest: Routine = {
      id: 'r_long',
      name: 'Heavy Singles',
      isTemplate: false,
      scheduleDays: [4],
      slots: [
        { exerciseId: 'barbell_back_squat', order: 0, targetSets: 5, repMin: 3, repMax: 5, restSeconds: 300 },
        { exerciseId: 'barbell_deadlift', order: 1, targetSets: 5, repMin: 3, repMax: 5, restSeconds: 300 },
        { exerciseId: 'barbell_bench_press', order: 2, targetSets: 5, repMin: 3, repMax: 5, restSeconds: 300 },
      ],
    }
    const res = trimRoutineForTime({ routine: longRest, minutes: 20, lifts: LIFTS })
    expect(res.routine.slots.length).toBe(2)
    expect(res.routine.slots.every((s) => s.targetSets >= 2)).toBe(true)
    expect(res.minutes).toBeLessThanOrEqual(20)
  })
})

describe('copy guardrails', () => {
  it('produces zero medical, injury, gender, creator, emoji, or exclamation copy across all outputs', () => {
    const banned =
      /\b(injur\w*|pain|rehab|heal\w*|diagnos\w*|doctor|medical|physio|soreness|strain\w*|torn|men|women|male|female|guys|ladies|hevy|strongapp|jeff|athlean|huberman|nippard)\b|[!]|[\u{1F300}-\u{1FAFF}]/iu

    const strings: string[] = []
    const sampleRoutine = makeSixLiftRoutine()
    const cases: LoggedSet[][] = [
      [],
      [logged('barbell_bench_press', 2)],
      ['barbell_bench_press', 'barbell_back_squat', 'barbell_deadlift', 'pull_up', 'barbell_overhead_press', 'barbell_curl', 'standing_calf_raise', 'crunch'].map(
        (id) => logged(id, 2),
      ),
    ]

    for (const recentSets of cases) {
      for (const { id: focus } of FOCUS_OPTIONS) {
        for (const minutes of BUILD_MINUTES) {
          const out = buildFreshWorkout({ minutes, focus, gym: COMMERCIAL, lifts: LIFTS, recentSets, now: NOW })
          strings.push(out.routine.name, out.summary, out.freshnessHint)
        }
      }
    }
    for (const minutes of TRIM_MINUTES) {
      const out = trimRoutineForTime({ routine: sampleRoutine, minutes, lifts: LIFTS })
      strings.push(out.routine.name, out.summary)
    }

    for (const text of strings) {
      expect(text, `unexpected copy in "${text}"`).not.toMatch(banned)
    }
  })
})
