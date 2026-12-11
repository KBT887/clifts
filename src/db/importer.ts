import type { MuscleId } from '../data/muscles'
import { makeMatcher, nameKey } from '../lib/import/match'
import type { ImportFormat, ImportWorkout } from '../lib/import/parse'
import { evaluateProgression, MAX_LOGGABLE_WEIGHT, progressionStateKey, repRangeKey } from '../lib/progression'
import { makeStoredWeight, type Unit } from '../lib/units'
import { getActiveGymProfile } from './gym'
import { createCustomLift } from './lifts'
import { db, type EquipmentKind, type Exercise, type LoggedSet, type ProgressionState, type RoutineSlot, type Session } from './schema'

/** What to do with an exercise name the matcher could not place. Keyed by `nameKey(name)`. */
export type LiftChoice = { kind: 'lift'; exerciseId: string } | { kind: 'new'; primaryMuscle: MuscleId } | { kind: 'skip' }

export interface ImportOptions {
  format: ImportFormat
  workouts: readonly ImportWorkout[]
  /** Unit for rows whose file gives none (Strong's plain `Weight`). */
  unknownUnit: Unit
  /** Halve dumbbell rows logged as the pair's total. */
  halveDumbbells: boolean
  choices: Readonly<Record<string, LiftChoice>>
}

export interface ImportResult {
  workoutsAdded: number
  duplicates: number
  setsAdded: number
  liftsCreated: number
  targetsSeeded: number
}

const LOWER: ReadonlySet<string> = new Set(['quads', 'hamstrings', 'glutes', 'adductors', 'calves'])

/** Strong and Hevy put the equipment in brackets: "Zercher Squat (Barbell)". */
export function equipmentFromName(name: string): EquipmentKind {
  const n = name.toLowerCase()
  if (n.includes('dumbbell')) return 'dumbbell'
  if (n.includes('barbell') || n.includes('ez bar') || n.includes('smith')) return 'barbell'
  if (n.includes('cable')) return 'cable'
  if (n.includes('bodyweight') || n.includes('assisted')) return 'bodyweight'
  return 'machine'
}

function newLiftInput(name: string, primaryMuscle: MuscleId) {
  const equipment = equipmentFromName(name)
  const lower = LOWER.has(primaryMuscle)
  return {
    name: name.trim().slice(0, 60),
    equipment,
    requiredEquipment: [],
    loadMode: name.toLowerCase().includes('assisted') ? ('assisted' as const) : equipment === 'bodyweight' ? ('bodyweight_plus_extra' as const) : ('external' as const),
    progressionCategory: equipment === 'barbell' ? (lower ? ('lower_compound' as const) : ('upper_compound' as const)) : ('isolation' as const),
    primaryMuscles: [primaryMuscle],
  }
}

/**
 * Writes an import in one transaction: custom lifts, sessions, sets, then progression targets seeded from the
 * newest 2 imported sessions per (lift, rep range). Re-importing a file adds nothing: a workout already imported
 * from the same app with the same start time and name is skipped. `completedWorkoutsCount` is left alone: it
 * counts workouts finished in this app and drives the install and backup prompts.
 */
export async function importWorkouts(opts: ImportOptions): Promise<ImportResult> {
  const source: Session['source'] = opts.format === 'strong' ? 'strong_csv' : 'hevy_csv'
  return db.transaction(
    'rw',
    [db.sessions, db.loggedSets, db.progressionState, db.exercises, db.routines, db.gymProfiles, db.settings],
    async () => {
      // Resolve each distinct name once, before the loop: few awaits keep Dexie's transaction zone intact.
      const match = makeMatcher(await db.exercises.toArray())
      const idByKey = new Map<string, string | null>() // null = skip
      let liftsCreated = 0
      for (const w of opts.workouts) {
        for (const { exerciseName: name } of w.sets) {
          const key = nameKey(name)
          if (idByKey.has(key)) continue
          let id: string | null = match(name) ?? null
          const choice = opts.choices[key]
          if (!id && choice?.kind === 'lift') id = choice.exerciseId
          if (!id && choice?.kind === 'new') {
            id = (await createCustomLift(newLiftInput(name, choice.primaryMuscle))).id
            liftsCreated++
          }
          idByKey.set(key, id)
        }
      }

      const [exercises, routines, existing] = await Promise.all([
        db.exercises.toArray(),
        db.routines.toArray(),
        db.sessions.where('startedAt').anyOf(opts.workouts.map((w) => w.startedAt)).toArray(),
      ])
      const exById = new Map(exercises.map((e) => [e.id, e]))
      const seen = new Set(existing.filter((s) => s.source === source).map((s) => `${s.startedAt}|${s.routineSnapshotName}`))
      const slotByEx = new Map<string, RoutineSlot>()
      for (const r of routines) for (const s of r.slots) if (!slotByEx.has(s.exerciseId)) slotByEx.set(s.exerciseId, s)
      const rangeOf = (ex: Exercise) => slotByEx.get(ex.id) ?? { targetSets: 1, repMin: ex.defaultRepRange.min, repMax: ex.defaultRepRange.max }

      const sessions: Session[] = []
      const sets: LoggedSet[] = []
      let duplicates = 0
      for (const w of opts.workouts) {
        const key = `${w.startedAt}|${w.name}`
        if (seen.has(key)) {
          duplicates++
          continue
        }
        seen.add(key)
        const sessionId = 'sess_' + crypto.randomUUID()
        const orderByEx = new Map<string, number>()
        const before = sets.length
        for (const s of w.sets) {
          const exerciseId = idByKey.get(nameKey(s.exerciseName))
          const ex = exerciseId ? exById.get(exerciseId) : undefined
          if (!ex) continue
          const unit: Unit = s.unit === 'unknown' ? opts.unknownUnit : s.unit
          const weight = Math.round((opts.halveDumbbells && ex.equipment === 'dumbbell' ? s.weight / 2 : s.weight) * 100) / 100
          if (weight > MAX_LOGGABLE_WEIGHT[unit]) continue // shortcut: silently drops impossible loads, same cap as live entry
          const range = rangeOf(ex)
          const setOrder = (orderByEx.get(ex.id) ?? 0) + 1
          orderByEx.set(ex.id, setOrder)
          sets.push({
            id: 'set_' + crypto.randomUUID(),
            sessionId,
            exerciseId: ex.id,
            repRangeKey: repRangeKey(range.repMin, range.repMax),
            setOrder,
            setType: s.setType,
            ...makeStoredWeight(weight, unit),
            reps: s.reps,
            isOffDayFrozen: false,
            completedAt: w.completedAt,
          })
        }
        if (sets.length === before) continue
        sessions.push({
          id: sessionId,
          startedAt: w.startedAt,
          completedAt: w.completedAt,
          routineId: null,
          routineSnapshotName: w.name,
          isOffDayFrozen: false,
          notes: w.notes,
          source,
        })
      }

      await db.sessions.bulkAdd(sessions)
      await db.loggedSets.bulkAdd(sets)
      const targetsSeeded = await seedTargets(sessions, sets, exById, rangeOf)
      return { workoutsAdded: sessions.length, duplicates, setsAdded: sets.length, liftsCreated, targetsSeeded }
    },
  )
}

/** Replays the newest 2 imported sessions of each lift through the progression engine, oldest first. */
async function seedTargets(
  sessions: readonly Session[],
  sets: readonly LoggedSet[],
  exById: ReadonlyMap<string, Exercise>,
  rangeOf: (ex: Exercise) => Pick<RoutineSlot, 'targetSets' | 'repMin' | 'repMax' | 'incrementOverrideKg'>,
): Promise<number> {
  const gym = await getActiveGymProfile()
  if (!gym || sessions.length === 0) return 0
  const unit: Unit = (await db.settings.get('unitSystem'))?.value === 'kg' ? 'kg' : 'lb'
  const sessionById = new Map(sessions.map((s) => [s.id, s]))

  // exerciseId -> sessionId -> evaluated sets
  const byEx = new Map<string, Map<string, LoggedSet[]>>()
  for (const s of sets) {
    if (s.setType !== 'working' && s.setType !== 'failure') continue
    const bySession = byEx.get(s.exerciseId) ?? new Map<string, LoggedSet[]>()
    byEx.set(s.exerciseId, bySession)
    bySession.set(s.sessionId, [...(bySession.get(s.sessionId) ?? []), s])
  }

  const states: ProgressionState[] = []
  for (const [exerciseId, bySession] of byEx) {
    const ex = exById.get(exerciseId)
    if (!ex) continue
    const slot = rangeOf(ex)
    const recent = [...bySession.keys()]
      .map((id) => sessionById.get(id)!)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, 2)
    // Keep a target the user earned live after the newest imported workout.
    const current = await db.progressionState.get(progressionStateKey(exerciseId, slot.repMin, slot.repMax))
    const lastLive = current?.lastEvaluatedSessionId ? await db.sessions.get(current.lastEvaluatedSessionId) : undefined
    if (lastLive && !sessionById.has(lastLive.id) && lastLive.startedAt > recent[0].startedAt) continue

    let state: ProgressionState | null = null
    for (const s of recent.reverse()) {
      state = evaluateProgression({
        exercise: ex,
        slot,
        gym,
        unit,
        sessionId: s.id,
        prevState: state,
        loggedSets: bySession.get(s.id)!,
        isOffDayFrozen: false,
      }).nextState
    }
    if (state) states.push(state)
  }
  await db.progressionState.bulkPut(states)
  return states.length
}
