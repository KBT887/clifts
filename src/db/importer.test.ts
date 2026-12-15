import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { nameKey } from '../lib/import/match'
import { HISTORY_REASON, STARTER_REASON } from '../lib/progression'
import { parseImportCsv, type ImportWorkout } from '../lib/import/parse'
import { importWorkouts, type LiftChoice } from './importer'
import { discardActiveSession, ensureGymProfiles, getActiveGymProfile, listLifts, saveRoutine, seedBuiltInLifts, startActiveSession } from './index'
import { getLiftNote, MAX_NOTE, saveLiftNote } from './liftNotes'
import { db } from './schema'
import { buildRoutineDraft } from '../screens/log/routineDraft'
import { supersetLabels } from '../lib/supersets'
import manifestText from '../lib/import/fixtures/manifest.json?raw'

const files = import.meta.glob<string>('../lib/import/fixtures/*.csv', { query: '?raw', import: 'default', eager: true })
const fixture = (f: string) => files[`../lib/import/fixtures/${f}`]
const manifest = JSON.parse(manifestText) as {
  custom: string[]
  files: Record<string, { workouts: number; sets: number; customSets: number }>
}

async function parse(text: string) {
  const r = await parseImportCsv(text)
  if (!r.ok) throw new Error(r.error)
  return r
}

const newCustoms: Record<string, LiftChoice> = Object.fromEntries(manifest.custom.map((n) => [nameKey(n), { kind: 'new', primaryMuscle: 'quads' }]))

const STRONG_HEAD = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'
const strongRow = (date: string, ex: string, order: string, weight: number, reps: number) => `${date},"Upper",1h,"${ex}",${order},${weight},${reps},0,0,"","",`

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedBuiltInLifts()
  await ensureGymProfiles()
})

describe('importWorkouts', () => {
  it('imports a 2,000+ row fixture in one go and a second import adds nothing', async () => {
    const want = manifest.files['hevy-lbs.csv']
    const t0 = performance.now()
    const r = await parse(fixture('hevy-lbs.csv'))
    const opts = { format: r.format, workouts: r.workouts, unknownUnit: 'lb' as const, halveDumbbells: false, choices: newCustoms }
    const first = await importWorkouts(opts)
    const ms = performance.now() - t0
    console.log(`hevy-lbs.csv parse + import: ${first.setsAdded} sets in ${ms.toFixed(0)} ms`)
    expect(first).toMatchObject({ workoutsAdded: want.workouts, duplicates: 0, setsAdded: want.sets, liftsCreated: 3 })
    expect(first.targetsSeeded).toBeGreaterThan(40)
    expect(ms).toBeLessThan(1500)

    const sessions = await db.sessions.toArray()
    expect(sessions.every((s) => s.source === 'hevy_csv' && s.completedAt && s.completedAt >= s.startedAt)).toBe(true)
    expect(await db.loggedSets.count()).toBe(want.sets)
    expect(await db.exercises.filter((e) => e.isCustom).count()).toBe(3)

    const again = await importWorkouts(opts)
    expect(again).toMatchObject({ workoutsAdded: 0, duplicates: want.workouts, setsAdded: 0, liftsCreated: 0 })
    expect(await db.sessions.count()).toBe(want.workouts)
    expect(await db.loggedSets.count()).toBe(want.sets)
    expect(await db.exercises.filter((e) => e.isCustom).count()).toBe(3)
  })

  it('counts weights over the 1,500 lb entry cap instead of silently dropping sets and workouts', async () => {
    const csv = [
      STRONG_HEAD,
      // 1,600 lb > MAX_LOGGABLE_WEIGHT.lb (1,500): this whole workout disappears.
      strongRow('2024-01-01 18:00:00', 'Bench Press (Barbell)', '1', 1600, 5),
      strongRow('2024-01-01 18:00:00', 'Bench Press (Barbell)', '2', 1550, 5),
      // One good set + one too-heavy set: workout kept, one set dropped.
      strongRow('2024-01-08 18:00:00', 'Bench Press (Barbell)', '1', 225, 5),
      strongRow('2024-01-08 18:00:00', 'Bench Press (Barbell)', '2', 1600, 5),
    ].join('\n')
    const r = await parse(csv)
    const res = await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    expect(res).toMatchObject({ workoutsAdded: 1, setsAdded: 1, setsSkipped: 3, workoutsSkipped: 1 })
    expect(await db.sessions.count()).toBe(1)
    expect(await db.loggedSets.count()).toBe(1)
  })

  it('skips unmatched lifts left unmapped or skipped, and maps to an existing lift', async () => {
    const r = await parse(fixture('strong-semicolon-kg.csv'))
    const [zercher, landmine] = manifest.custom
    const res = await importWorkouts({
      format: r.format,
      workouts: r.workouts,
      unknownUnit: 'lb',
      halveDumbbells: false,
      choices: { [nameKey(zercher)]: { kind: 'skip' }, [nameKey(landmine)]: { kind: 'lift', exerciseId: 'barbell_overhead_press' } },
    })
    const counted = r.workouts.flatMap((w) => w.sets).filter((s) => !manifest.custom.includes(s.exerciseName) || s.exerciseName === landmine).length
    expect(res.setsAdded).toBe(counted)
    expect(res.liftsCreated).toBe(0)
    expect((await db.loggedSets.toArray()).every((s) => s.loggedUnit === 'kg')).toBe(true)
    expect(await db.sessions.filter((s) => s.source === 'strong_csv').count()).toBe(res.workoutsAdded)
  })

  it('stores unitless Strong weights in the chosen unit, halves dumbbell rows only, and keeps PR sets', async () => {
    const csv = [
      STRONG_HEAD,
      strongRow('2024-03-01 18:00:00', 'Bench Press (Dumbbell)', '1', 50, 10),
      strongRow('2024-03-01 18:00:00', 'Bench Press (Barbell)', 'F', 102.5, 3),
    ].join('\n')
    const r = await parse(csv)
    expect(r.unitUnknown).toBe(true)
    await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'kg', halveDumbbells: true, choices: {} })
    const sets = await db.loggedSets.toArray()
    const byEx = Object.fromEntries(sets.map((s) => [s.exerciseId, s]))
    expect(byEx.dumbbell_bench_press).toMatchObject({ displayWeight: 25, loggedUnit: 'kg', weightKg: 25, setType: 'working', reps: 10 })
    expect(byEx.barbell_bench_press).toMatchObject({ displayWeight: 102.5, loggedUnit: 'kg', setType: 'failure', reps: 3 })
  })

  it("seeds the next target from the newest 2 sessions on the routine's rep range (hand-checked)", async () => {
    await saveRoutine({ name: 'Push', scheduleDays: [0], slots: [{ exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120 }] })
    const csv = [
      STRONG_HEAD,
      // Oldest: a missed session that must not count (only the newest 2 are replayed).
      ...[3, 3, 3].map((reps, i) => strongRow('2024-01-01 18:00:00', 'Bench Press (Barbell)', String(i + 1), 225, reps)),
      // 185 x 8,8,8 hits the top of 6-8 on all 3 sets: +5 lb (upper compound) -> 190.
      strongRow('2024-01-08 18:00:00', 'Bench Press (Barbell)', 'W', 95, 5),
      ...[8, 8, 8].map((reps, i) => strongRow('2024-01-08 18:00:00', 'Bench Press (Barbell)', String(i + 1), 185, reps)),
      // 190 x 8,8,7 misses the top on one set: hold at 190.
      ...[8, 8, 7].map((reps, i) => strongRow('2024-01-15 18:00:00', 'Bench Press (Barbell)', String(i + 1), 190, reps)),
      strongRow('2024-01-15 18:00:00', 'Bench Press (Barbell)', 'D', 135, 12),
    ].join('\n')
    const r = await parse(csv)
    const res = await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    expect(res.targetsSeeded).toBe(1)
    const st = await db.progressionState.get('barbell_bench_press::6-8')
    expect(st).toMatchObject({ currentTargetDisplayWeight: 190, currentUnit: 'lb', consecutiveMissCount: 0, pendingResetConfirm: false })
    expect(st!.reasonSummary).toMatch(/Same weight/)
    expect(new Set((await db.loggedSets.toArray()).map((s) => s.repRangeKey))).toEqual(new Set(['6-8']))

    // Without a routine slot the lift's default range (5-8) is used; 190 x 8,8,8 would then add 5 lb.
    await db.delete()
    await db.open()
    await seedBuiltInLifts()
    await ensureGymProfiles()
    const up = await parse([STRONG_HEAD, ...[8, 8, 8].map((reps, i) => strongRow('2024-01-15 18:00:00', 'Bench Press (Barbell)', String(i + 1), 190, reps))].join('\n'))
    await importWorkouts({ format: up.format, workouts: up.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    expect((await db.progressionState.get('barbell_bench_press::5-8'))?.currentTargetDisplayWeight).toBe(195)
  })

  it('keeps a target earned live after the newest imported workout', async () => {
    await db.sessions.add({ id: 'sess_live', startedAt: '2030-01-01T00:00:00.000Z', completedAt: '2030-01-01T01:00:00.000Z', routineId: null, routineSnapshotName: 'Live', isOffDayFrozen: false, notes: '', source: 'live' })
    const live = {
      stateKey: 'barbell_bench_press::5-8', exerciseId: 'barbell_bench_press', repRangeKey: '5-8', currentTargetWeightKg: 100, currentTargetDisplayWeight: 225,
      currentUnit: 'lb' as const, consecutiveMissCount: 0, pendingResetConfirm: false, tempRepMaxBonus: 0, lastEvaluatedSessionId: 'sess_live', reasonSummary: 'live',
    }
    await db.progressionState.put(live)
    const workouts: ImportWorkout[] = [
      { startedAt: '2024-01-01T18:00:00.000Z', completedAt: '2024-01-01T19:00:00.000Z', name: 'Old', notes: '', sets: [{ exerciseName: 'Bench Press (Barbell)', setType: 'working', weight: 135, unit: 'lb', reps: 8 }] },
    ]
    const res = await importWorkouts({ format: 'strong', workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    expect(res.targetsSeeded).toBe(0)
    expect(await db.progressionState.get(live.stateKey)).toEqual(live)
  })
  it('a plan built after the import starts each lift from its last imported session, never over a real target', async () => {
    const r = await parse([STRONG_HEAD, ...[8, 8, 7].map((reps, i) => strongRow('2024-01-15 18:00:00', 'Bench Press (Barbell)', String(i + 1), 155, reps))].join('\n'))
    await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    // Seeded on the default 5-8 range; the plan below uses 6-8 and adds squat, which was never logged.
    const routine = await saveRoutine({
      name: 'Full',
      scheduleDays: [0],
      slots: [
        { exerciseId: 'barbell_bench_press', order: 0, targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120 },
        { exerciseId: 'barbell_back_squat', order: 1, targetSets: 3, repMin: 5, repMax: 8, restSeconds: 120 },
      ],
    })
    const gym = await getActiveGymProfile()
    const first = (s: Awaited<ReturnType<typeof startActiveSession>>, i: number) => s.draftSets.find((d) => d.slotIndex === i && d.setType === 'working')?.weight
    // Days after the import, so the after-break lighter start (from 14 days away) stays out of this check.
    const started = await startActiveSession({ routine, gym, unit: 'lb', nowIso: '2024-01-20T12:00:00' })
    expect(await db.progressionState.get('barbell_bench_press::6-8')).toBeUndefined()
    expect([first(started, 0), started.slots?.[0].reasonSummary]).toEqual([155, HISTORY_REASON])
    expect([first(started, 1), started.slots?.[1].reasonSummary]).toEqual([45, STARTER_REASON])
    await discardActiveSession()

    // A real C' Lifts target for the slot wins over history.
    const live = {
      stateKey: 'barbell_bench_press::6-8', exerciseId: 'barbell_bench_press', repRangeKey: '6-8', currentTargetWeightKg: 79.38, currentTargetDisplayWeight: 175,
      currentUnit: 'lb' as const, consecutiveMissCount: 0, pendingResetConfirm: false, tempRepMaxBonus: 0, lastEvaluatedSessionId: null, reasonSummary: 'live',
    }
    await db.progressionState.put(live)
    // Started days after the import, so the after-break lighter start (from 14 days away) stays out of this check.
    const again = await startActiveSession({ routine, gym, unit: 'lb', nowIso: '2024-01-20T12:00:00' })
    expect([first(again, 0), again.slots?.[0].reasonSummary]).toEqual([175, 'live'])
    expect(await db.progressionState.get(live.stateKey)).toEqual(live)
  })

  it('imports Strong per-set notes and truncates to MAX_NOTE without overwriting an existing user note', async () => {
    await saveLiftNote('barbell_back_squat', 'User note stays')
    const longNote = 'x'.repeat(320)
    const csv = [
      STRONG_HEAD,
      `2024-04-01 18:00:00,"Upper",1h,"Bench Press (Barbell)",1,185,8,0,0,"  Pin 4, eyes under bar  ","",`,
      `2024-04-01 18:00:00,"Upper",1h,"Squat (Barbell)",1,225,5,0,0,"Imported squat note","",`,
      `2024-04-01 18:00:00,"Upper",1h,"Bent Over Row (Barbell)",1,155,8,0,0,"${longNote}","",`,
    ].join('\n')
    const r = await parse(csv)
    await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })

    expect(await getLiftNote('barbell_bench_press')).toBe('Pin 4, eyes under bar')
    expect(await getLiftNote('barbell_back_squat')).toBe('User note stays')
    expect(await getLiftNote('barbell_bent_over_row')).toHaveLength(MAX_NOTE)
  })

  it('imports Hevy exercise_notes and 2-lift superset_id pairs (round-tripping through buildRoutineDraft) while dropping 3-lift giant sets', async () => {
    const csv = [
      'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps',
      // Valid 2-lift superset (superset_id = 0): Bench + Barbell Row
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bench Press (Barbell)",0,"Bench seat flat, ring finger on ring",0,"normal",185,8',
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bench Press (Barbell)",0,"Bench seat flat, ring finger on ring",1,"normal",185,8',
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bent Over Row (Barbell)",0,"Pull to lower ribs",0,"normal",155,8',
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bent Over Row (Barbell)",0,"Pull to lower ribs",1,"normal",155,8',
      // 3-lift giant set (superset_id = 1): must NOT survive as a superset
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Lateral Raise (Dumbbell)",1,"",0,"normal",20,12',
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Bicep Curl (Dumbbell)",1,"",0,"normal",30,10',
      '"Upper Superset","10 May 2026, 18:00","10 May 2026, 18:45","","Triceps Pushdown",1,"",0,"normal",50,12',
    ].join('\n')
    const r = await parse(csv)
    await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })

    expect(await getLiftNote('barbell_bench_press')).toBe('Bench seat flat, ring finger on ring')
    expect(await getLiftNote('barbell_bent_over_row')).toBe('Pull to lower ribs')

    const [session] = await db.sessions.toArray()
    const logged = await db.loggedSets.where('sessionId').equals(session.id).toArray()
    const lifts = await listLifts()
    const draft = buildRoutineDraft(session, logged, lifts)

    expect(draft.slots.map((s) => s.exerciseId)).toEqual([
      'barbell_bench_press',
      'barbell_bent_over_row',
      'dumbbell_lateral_raise',
      'dumbbell_curl',
      'cable_triceps_pushdown',
    ])
    expect(supersetLabels(draft.slots)).toEqual(['A1', 'A2', null, null, null])
    expect(draft.slots[0].supersetGroup).toBeDefined()
    expect(draft.slots[0].supersetGroup).toBe(draft.slots[1].supersetGroup)
    expect(draft.slots[2].supersetGroup).toBeUndefined()
    expect(draft.slots[3].supersetGroup).toBeUndefined()
    expect(draft.slots[4].supersetGroup).toBeUndefined()
  })

  it('persists mapped repsLeft onto imported Strong LoggedSet rows', async () => {
    const csv = [
      STRONG_HEAD,
      '2024-06-01 18:00:00,"Upper",45m,"Bench Press (Barbell)",1,185,8,0,0,"","",10',
      '2024-06-01 18:00:00,"Upper",45m,"Bench Press (Barbell)",2,185,8,0,0,"","",8',
      '2024-06-01 18:00:00,"Upper",45m,"Bench Press (Barbell)",3,185,8,0,0,"","",',
    ].join('\n')
    const r = await parse(csv)
    await importWorkouts({ format: r.format, workouts: r.workouts, unknownUnit: 'lb', halveDumbbells: false, choices: {} })
    const logged = (await db.loggedSets.toArray()).sort((a, b) => a.setOrder - b.setOrder)
    expect(logged.map((s) => s.repsLeft)).toEqual([0, 2, undefined])
  })
})
