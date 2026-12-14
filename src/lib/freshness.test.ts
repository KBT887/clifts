import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import type { Exercise, LoggedSet, Routine } from '../db/schema'
import {
  RECOVERY_EVIDENCE_SOURCES,
  buildFocusOverlapCaution,
  buildRestDayCaution,
  buildRestDayRecovery,
  buildTrainingRecoveryNote,
  consecutiveTrainingDays,
  freshnessGroups,
  muscleFreshness,
  weekRecoveryMap,
  weekSessionSummaries,
} from './freshness'

const NOW = new Date('2026-12-10T12:00:00.000Z')
const H = 3_600_000

const lift = (
  id: string,
  primaryMuscles: string[],
  secondaryMuscles: string[] = [],
  name = id,
  progressionCategory?: Exercise['progressionCategory'],
) => ({ id, name, primaryMuscles, secondaryMuscles, progressionCategory }) as unknown as Exercise
const bench = lift('bench', ['chest'], ['triceps', 'shoulders'], 'Barbell bench press', 'upper_compound')
const squat = lift('squat', ['quads'], ['glutes'], 'Barbell back squat', 'lower_compound')
const lifts = [bench, squat]

let n = 0
const set = (exerciseId: string, hoursAgo: number, setType: LoggedSet['setType'] = 'working', repsLeft?: number | null) =>
  ({ id: `s${n++}`, exerciseId, setType, repsLeft, completedAt: new Date(NOW.getTime() - hoursAgo * H).toISOString() }) as LoggedSet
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

  it('extends recovery window to 72 hours after failure sets (Moran-Navarro et al., 2017)', () => {
    const failed = status([set('bench', 50, 'failure')], 'chest')
    expect(failed.recoveryHours).toBe(72)
    expect(failed.hadFailure).toBe(true)
    expect(failed.status).toBe('recovering')

    const zeroLeft = status([set('bench', 52, 'working', 0)], 'chest')
    expect(zeroLeft.recoveryHours).toBe(72)
    expect(zeroLeft.status).toBe('recovering')
  })

  it('extends recovery window to 72 hours after >= 4 heavy lower-body compound sets (Korak et al., 2015)', () => {
    const heavyQuads = status(many('squat', 50, 4), 'quads')
    expect(heavyQuads.recoveryHours).toBe(72)
    expect(heavyQuads.hadLowerCompound).toBe(true)
    expect(heavyQuads.status).toBe('recovering')
    expect(status(many('squat', 72, 4), 'quads').status).toBe('fresh')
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
      bodyWeightKg: 82,
      unitSystem: 'lb',
      isBeginner: false,
    })
    expect(brief.lead).toContain('chest')
    expect(brief.lead).not.toContain('!')
    expect(brief.beats.map((b) => b.label)).toEqual(['Sleep', 'Food and protein', 'Rest day habits', 'Next workout'])
    expect(brief.beats[0].text).toMatch(/sleep/i)
    expect(brief.beats[0].text).toContain('chest')
    expect(brief.beats[1].text).toContain('130 to 180 g')
    expect(brief.beats[1].text).toContain('35 g')
    expect(brief.beats[2].text).toMatch(/walk|warm shower/i)
    expect(brief.beats[3].text).toContain('Lower A')
    expect(brief.beats[3].text).toContain('quads')
    expect(brief.sources.length).toBeGreaterThanOrEqual(5)
  })

  it('gives beginners practical food cues without counting while intermediates get unit-matched protein targets', () => {
    const benchSets = many('bench', 20, 4).map((s) => ({ ...s, sessionId: 'sess_mon' }))
    const map = weekRecoveryMap(benchSets, benchSets, lifts, NOW)

    const beginnerBrief = buildRestDayRecovery({
      map,
      next: { routine: lowerRoutine, dayName: 'Friday' },
      lifts,
      coachSex: 'female',
      coachStyle: 'explain',
      bodyWeightKg: null,
      unitSystem: 'lb',
      isBeginner: true,
    })
    expect(beginnerBrief.beats[1].text).toMatch(/size of your palm/i)
    expect(beginnerBrief.beats[1].text).toMatch(/chicken, fish, eggs/i)
    expect(beginnerBrief.beats[2].text).toMatch(/walk|stretching/i)

    const interBrief = buildRestDayRecovery({
      map,
      next: { routine: lowerRoutine, dayName: 'Friday' },
      lifts,
      coachSex: 'male',
      coachStyle: 'explain',
      bodyWeightKg: null,
      unitSystem: 'lb',
      isBeginner: false,
    })
    expect(interBrief.beats[1].text).toContain('0.7 to 1.0 g per lb')
    expect(interBrief.beats[1].text).toMatch(/25 to 40 g/i)
  })

  it('enforces plain-English clarity, zero dashes, and zero AI tells across all coach combinations', () => {
    const BANNED_RE =
      /!|[\u{1F300}-\u{1FAFF}]|\b(rpe|rir|calories?|kcal|weight\s*loss|burn\s*fat|injur\w*|pain\w*|physio\w*|doctor\w*|medical|medication|rehab|cure|heal|men|women|male|female|huberman|nippard|israetel|body\s*fat|shredded)\b/iu
    const JARGON_RE =
      /\b(myofibrillar|postprandial|leucine|cortisol|hypertrophy|mTOR|p70S6K|neuromuscular|glycogen|anabolic|catabolic|cytokine|vasoconstriction|plasma\s+volume|micro-?tear|damage|inflammation|remodeling|bar\s+speed)\b/i
    const NO_DASHES_RE = /[—–-]/
    const AI_TELL_RE = /\b(actually|crucial|pivotal|delve|enhance|showcase|underscore|quietly|additionally)\b/i

    const squatFailSets = [
      ...many('squat', 16, 4),
      set('bench', 20, 'failure'),
    ].map((s) => ({ ...s, sessionId: 'sess_hard' }))
    const map = weekRecoveryMap(squatFailSets, squatFailSets, lifts, NOW)
    expect(map.maxRecoveryHours).toBe(72)
    expect(map.hadFailureSets).toBe(true)
    expect(map.hadLowerCompound).toBe(true)

    const standardSets = many('bench', 26, 4).map((s) => ({ ...s, sessionId: 'sess_bench' }))
    const stdMap = weekRecoveryMap(standardSets, standardSets, lifts, NOW)
    const emptyMap = weekRecoveryMap([], [], lifts, NOW)

    const workouts = [
      { id: 'w1', routineSnapshotName: 'Upper', startedAt: new Date(NOW.getTime() - 24 * H).toISOString(), completedAt: new Date(NOW.getTime() - 24 * H).toISOString() },
      { id: 'w2', routineSnapshotName: 'Lower', startedAt: new Date(NOW.getTime() - 48 * H).toISOString(), completedAt: new Date(NOW.getTime() - 48 * H).toISOString() },
      { id: 'w3', routineSnapshotName: 'Push', startedAt: new Date(NOW.getTime() - 72 * H).toISOString(), completedAt: new Date(NOW.getTime() - 72 * H).toISOString() },
    ]
    expect(consecutiveTrainingDays(workouts, NOW)).toBe(3)

    for (const coachSex of ['male', 'female'] as const) {
      for (const coachStyle of ['straight', 'encouraging', 'explain'] as const) {
        for (const isBeginner of [true, false] as const) {
          for (const m of [map, stdMap, emptyMap]) {
            for (const bw of [null, 82]) {
              const b = buildRestDayRecovery({
                map: m,
                next: { routine: upperRoutine, dayName: 'Saturday' },
                lifts,
                coachSex,
                coachStyle,
                bodyWeightKg: bw,
                unitSystem: 'kg',
                isBeginner,
                consecutiveDays: m === map ? 3 : 1,
              })
              const n1 = buildTrainingRecoveryNote({ todayRoutine: lowerRoutine, recentSets: standardSets, lifts, now: NOW, coachSex, coachStyle, isBeginner })
              const n2 = buildTrainingRecoveryNote({ todayRoutine: upperRoutine, recentSets: many('bench', 12, 4), lifts, now: NOW, coachSex, coachStyle, isBeginner })
              const allText = [
                b.lead,
                ...b.beats.map((x) => `${x.label} ${x.text}`),
                ...RECOVERY_EVIDENCE_SOURCES.map((s) => `${s.topic} ${s.summary}`),
                n1?.text ?? '',
                n2?.text ?? '',
              ].join(' ')
              expect(allText).not.toMatch(BANNED_RE)
              expect(allText).not.toMatch(JARGON_RE)
              expect(allText).not.toMatch(NO_DASHES_RE)
              expect(allText).not.toMatch(AI_TELL_RE)
            }
          }
        }
      }
    }
  })

  it('explains why today skips recently worked chest for recovery on a Lower day with actual lift name and secondary carryover', () => {
    const recentBench = many('bench', 26, 4)
    const note = buildTrainingRecoveryNote({
      todayRoutine: lowerRoutine,
      recentSets: recentBench,
      lifts,
      now: NOW,
      coachSex: 'female',
      coachStyle: 'explain',
      isBeginner: true,
    })
    expect(note).not.toBeNull()
    expect(note!.kind).toBe('protected')
    expect(note!.suggestFreshBuild).toBe(false)
    expect(note!.text).toContain('Barbell bench press')
    expect(note!.text).toContain('shoulders and triceps')
    expect(note!.text).toContain('about 2 days')
    expect(note!.text).toContain('chest')
    expect(note!.text).toContain('quads')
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
      isBeginner: false,
    })
    expect(note).not.toBeNull()
    expect(note!.kind).toBe('overlap')
    expect(note!.suggestFreshBuild).toBe(true)
    expect(note!.text).toContain('Barbell bench press')
    expect(note!.text).toMatch(/chest .*needs about 2 days/i)
    expect(note!.text).toContain('fresh quads and hamstrings')

    const squatOverlap = buildTrainingRecoveryNote({
      todayRoutine: lowerRoutine,
      recentSets: many('squat', 20, 4),
      lifts,
      now: NOW,
      coachSex: 'female',
      coachStyle: 'explain',
      isBeginner: true,
    })
    expect(squatOverlap!.text).toMatch(/quads .*need 2 to 3 days/i)
  })
})

describe('buildRestDayCaution & buildFocusOverlapCaution', () => {
  const realUpperRoutine: Routine = {
    id: 'r_upper_real',
    name: 'Upper A',
    isTemplate: false,
    scheduleDays: [1, 4],
    slots: [
      { exerciseId: 'barbell_bench_press', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 150 },
      { exerciseId: 'cable_seated_row', order: 1, targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120 },
    ],
  }
  const realLowerRoutine: Routine = {
    id: 'r_lower_real',
    name: 'Lower A',
    isTemplate: false,
    scheduleDays: [2, 5],
    slots: [{ exerciseId: 'barbell_back_squat', order: 0, targetSets: 4, repMin: 6, repMax: 8, restSeconds: 180 }],
  }
  const commercialGym = { equipmentIds: EQUIPMENT.map((e) => e.id) }
  const homeBodyweightGym = { equipmentIds: [] }
  const liftMap = new Map(LIFTS.map((l) => [l.id, l]))

  it('builds fresh lower/core alternatives and gentle cardio when upper body was trained recently', () => {
    const recentSets = many('barbell_bench_press', 6, 4)
    const workouts = [
      { id: 'w_up', routineSnapshotName: 'Upper A', startedAt: new Date(NOW.getTime() - 6 * H).toISOString(), completedAt: new Date(NOW.getTime() - 6 * H).toISOString() },
    ]
    const plan = buildRestDayCaution({
      fallbackRoutine: realUpperRoutine,
      recentSets,
      workouts,
      lifts: LIFTS,
      gym: commercialGym,
      now: NOW,
      coachSex: 'female',
      coachStyle: 'encouraging',
      isBeginner: true,
    })

    expect(plan.severity).toBe('high')
    expect(plan.summary).toContain('Upper A')
    expect(plan.summary).toContain('Barbell bench press')
    expect(plan.recoveringMuscles).toContain('chest')
    expect(plan.recoveringLevels.chest).toBe(0.95)
    expect(plan.lightSession).not.toBeNull()
    expect(plan.lightSession!.routine.slots.length).toBeGreaterThanOrEqual(3)
    const pickedIds = plan.lightSession!.routine.slots.map((s) => s.exerciseId)
    expect(pickedIds).toContain('leg_extension')
    // Strictly zero overlap with just-worked muscles (chest, shoulders, triceps)
    const justSet = new Set(freshnessGroups(recentSets, LIFTS, NOW).just)
    for (const id of pickedIds) {
      const ex = liftMap.get(id)!
      expect(ex.primaryMuscles.some((m) => justSet.has(m))).toBe(false)
      expect(ex.secondaryMuscles.some((m) => justSet.has(m))).toBe(false)
    }
    expect(plan.cardioOptions.map((c) => c.title)).toContain('Steady stair climber')
  })

  it('skips squats/hinges and advises against running after a recent heavy leg day', () => {
    const recentSets = many('barbell_back_squat', 8, 4)
    const plan = buildRestDayCaution({
      fallbackRoutine: realLowerRoutine,
      recentSets,
      workouts: [{ id: 'w_low', routineSnapshotName: 'Lower A', startedAt: new Date(NOW.getTime() - 8 * H).toISOString(), completedAt: new Date(NOW.getTime() - 8 * H).toISOString() }],
      lifts: LIFTS,
      gym: commercialGym,
      now: NOW,
      coachSex: 'male',
      coachStyle: 'explain',
    })

    expect(plan.severity).toBe('high')
    expect(plan.lightSession).not.toBeNull()
    const pickedIds = plan.lightSession!.routine.slots.map((s) => s.exerciseId)
    expect(pickedIds).toContain('dumbbell_curl')
    expect(pickedIds.some((id) => id.includes('squat') || id.includes('deadlift'))).toBe(false)
    expect(plan.cardioNote).toMatch(/skip running or sprints/i)
    expect(plan.cardioOptions.map((c) => c.id)).toEqual(['walk', 'bike', 'mobility'])
  })

  it('handles full-body fatigue and empty bodyweight gyms cleanly', () => {
    const recentFull = [
      ...many('barbell_bench_press', 10, 3),
      ...many('barbell_back_squat', 10, 3),
      ...many('barbell_bent_over_row', 10, 3),
    ]
    const fullPlan = buildRestDayCaution({
      fallbackRoutine: realUpperRoutine,
      recentSets: recentFull,
      workouts: [],
      lifts: LIFTS,
      gym: homeBodyweightGym,
      now: NOW,
      coachSex: 'female',
      coachStyle: 'straight',
    })
    expect(fullPlan.lightSession).not.toBeNull()
    for (const s of fullPlan.lightSession!.routine.slots) {
      expect(liftMap.get(s.exerciseId)!.requiredEquipment).toEqual([])
    }
  })

  it('flags Build Today overlap for tired focuses and clears for rested focuses', () => {
    const recentChest = many('barbell_bench_press', 10, 4)
    const upperWarn = buildFocusOverlapCaution({ focus: 'upper', recentSets: recentChest, lifts: LIFTS, now: NOW })
    const lowerClean = buildFocusOverlapCaution({ focus: 'lower', recentSets: recentChest, lifts: LIFTS, now: NOW })
    expect(upperWarn).not.toBeNull()
    expect(upperWarn!.muscles).toContain('chest')
    expect(lowerClean).toBeNull()
  })

  it('passes zero-dash, zero-jargon, and zero-AI-tell invariants across all rest caution combinations', () => {
    const BANNED_RE =
      /!|[\u{1F300}-\u{1FAFF}]|\b(rpe|rir|calories?|kcal|weight\s*loss|burn\s*fat|injur\w*|pain\w*|physio\w*|doctor\w*|medical|medication|rehab|cure|heal|men|women|male|female|huberman|nippard|israetel|body\s*fat|shredded)\b/iu
    const JARGON_RE =
      /\b(myofibrillar|postprandial|leucine|cortisol|hypertrophy|mTOR|p70S6K|neuromuscular|glycogen|anabolic|catabolic|cytokine|vasoconstriction|plasma\s+volume|micro-?tear|damage|inflammation|remodeling|bar\s+speed)\b/i
    const NO_DASHES_RE = /[—–-]/
    const AI_TELL_RE = /\b(actually|crucial|pivotal|delve|enhance|showcase|underscore|quietly|additionally)\b/i

    const cases = [
      { sets: many('barbell_bench_press', 6, 4), routine: realUpperRoutine, gym: commercialGym },
      { sets: many('barbell_back_squat', 10, 4), routine: realLowerRoutine, gym: commercialGym },
      { sets: [...many('barbell_bench_press', 30, 3), ...many('barbell_back_squat', 30, 3)], routine: realUpperRoutine, gym: homeBodyweightGym },
      { sets: [], routine: realUpperRoutine, gym: commercialGym },
    ]
    for (const coachSex of ['male', 'female'] as const) {
      for (const coachStyle of ['straight', 'encouraging', 'explain'] as const) {
        for (const isBeginner of [true, false] as const) {
          for (const c of cases) {
            const p = buildRestDayCaution({
              fallbackRoutine: c.routine,
              recentSets: c.sets,
              workouts: [],
              lifts: LIFTS,
              gym: c.gym,
              now: NOW,
              coachSex,
              coachStyle,
              isBeginner,
            })
            const warn = buildFocusOverlapCaution({ focus: 'upper', recentSets: c.sets, lifts: LIFTS, now: NOW })
            const copy = [
              p.headline,
              p.summary,
              p.riskNote,
              p.lightSession?.targetLabel ?? '',
              p.lightSession?.reason ?? '',
              p.lightSession?.summary ?? '',
              ...(p.lightSession?.routine.slots.map((s) => liftMap.get(s.exerciseId)?.name ?? '') ?? []),
              ...p.cardioOptions.map((o) => `${o.title} ${o.duration} ${o.detail}`),
              p.cardioNote,
              p.anywayNote,
              warn?.text ?? '',
            ].join(' ')
            expect(copy).not.toMatch(BANNED_RE)
            expect(copy).not.toMatch(JARGON_RE)
            expect(copy).not.toMatch(NO_DASHES_RE)
            expect(copy).not.toMatch(AI_TELL_RE)
          }
        }
      }
    }
  })
})
