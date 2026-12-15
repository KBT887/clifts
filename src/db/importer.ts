import type { MuscleId } from '../data/muscles'
import { makeMatcher, nameKey } from '../lib/import/match'
import type { ImportFormat, ImportWorkout } from '../lib/import/parse'
import { evaluateProgression, MAX_LOGGABLE_WEIGHT, progressionStateKey, repRangeKey } from '../lib/progression'
import { makeStoredWeight, type Unit } from '../lib/units'
import { getActiveGymProfile } from './gym'
import { MAX_NOTE } from './liftNotes'
import { createCustomLift } from './lifts'
import { db, type EquipmentKind, type Exercise, type LiftNote, type LoggedSet, type ProgressionState, type RoutineSlot, type Session } from './schema'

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
  /** Sets dropped because the weight exceeded the same cap the live logger enforces. */
  setsSkipped: number
  /** Workouts with at least one row in the file that ended up with no importable sets. */
  workoutsSkipped: number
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
    [db.sessions, db.loggedSets, db.progressionState, db.exercises, db.routines, db.gymProfiles, db.settings, db.liftNotes],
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

      const [exercises, routines, existing, existingNotes] = await Promise.all([
        db.exercises.toArray(),
        db.routines.toArray(),
        db.sessions.where('startedAt').anyOf(opts.workouts.map((w) => w.startedAt)).toArray(),
        db.liftNotes.toArray(),
      ])
      const exById = new Map(exercises.map((e) => [e.id, e]))
      const seen = new Set(existing.filter((s) => s.source === source).map((s) => `${s.startedAt}|${s.routineSnapshotName}`))
      const existingNoteIds = new Set(existingNotes.filter((n) => n.note.trim() !== '').map((n) => n.id))
      const slotByEx = new Map<string, RoutineSlot>()
      for (const r of routines) for (const s of r.slots) if (!slotByEx.has(s.exerciseId)) slotByEx.set(s.exerciseId, s)
      const rangeOf = (ex: Exercise) => slotByEx.get(ex.id) ?? { targetSets: 1, repMin: ex.defaultRepRange.min, repMax: ex.defaultRepRange.max }

      const sessions: Session[] = []
      const sets: LoggedSet[] = []
      const importedNotes = new Map<string, string>()
      let duplicates = 0
      let setsSkipped = 0
      let workoutsSkipped = 0
      for (const w of opts.workouts) {
        const key = `${w.startedAt}|${w.name}`
        if (seen.has(key)) {
          duplicates++
          continue
        }
        seen.add(key)
        const sessionId = 'sess_' + crypto.randomUUID()
        const orderByEx = new Map<string, number>()
        const sessionSets: LoggedSet[] = []
        const exOrder: string[] = []
        const exSupersetRaw = new Map<string, Set<string>>()
        for (const s of w.sets) {
          const exerciseId = idByKey.get(nameKey(s.exerciseName))
          const ex = exerciseId ? exById.get(exerciseId) : undefined
          if (!ex) continue
          const unit: Unit = s.unit === 'unknown' ? opts.unknownUnit : s.unit
          const weight = Math.round((opts.halveDumbbells && ex.equipment === 'dumbbell' ? s.weight / 2 : s.weight) * 100) / 100
          if (weight > MAX_LOGGABLE_WEIGHT[unit]) {
            setsSkipped++
            continue // same cap as live entry
          }
          if (s.note) {
            const cleaned = s.note.trim().slice(0, MAX_NOTE).trim()
            if (cleaned) importedNotes.set(ex.id, cleaned)
          }
          const range = rangeOf(ex)
          const prevOrder = orderByEx.get(ex.id) ?? 0
          if (prevOrder === 0) exOrder.push(ex.id)
          const setOrder = prevOrder + 1
          orderByEx.set(ex.id, setOrder)
          if (opts.format === 'hevy' && s.supersetId) {
            const raw = s.supersetId.trim()
            if (raw) {
              const bucket = exSupersetRaw.get(ex.id) ?? new Set<string>()
              bucket.add(raw)
              exSupersetRaw.set(ex.id, bucket)
            }
          }
          sessionSets.push({
            // Order-preserving suffix keeps imported lifts in their original CSV order when IndexedDB returns a session's sets.
            id: `set_${sessionId}_${String(sessionSets.length).padStart(4, '0')}`,
            sessionId,
            exerciseId: ex.id,
            repRangeKey: repRangeKey(range.repMin, range.repMax),
            setOrder,
            setType: s.setType,
            ...makeStoredWeight(weight, unit),
            reps: s.reps,
            ...(s.repsLeft !== undefined ? { repsLeft: s.repsLeft } : {}),
            isOffDayFrozen: false,
            completedAt: w.completedAt,
          })
        }
        if (sessionSets.length === 0) {
          if (w.sets.length > 0) workoutsSkipped++
          continue
        }
        if (opts.format === 'hevy' && exSupersetRaw.size > 0) {
          const byRaw = new Map<string, number[]>()
          exOrder.forEach((exId, idx) => {
            const rawSet = exSupersetRaw.get(exId)
            if (!rawSet || rawSet.size !== 1) return
            const [rawId] = rawSet
            const list = byRaw.get(rawId)
            if (list) list.push(idx)
            else byRaw.set(rawId, [idx])
          })
          const validStarts: number[] = []
          for (const idxs of byRaw.values()) {
            if (idxs.length === 2 && idxs[1] === idxs[0] + 1) validStarts.push(idxs[0])
          }
          validStarts.sort((a, b) => a - b)
          const groupByEx = new Map<string, string>()
          validStarts.forEach((start, pairIndex) => {
            const groupId = `ss_${pairIndex + 1}`
            groupByEx.set(exOrder[start], groupId)
            groupByEx.set(exOrder[start + 1], groupId)
          })
          if (groupByEx.size > 0) {
            for (const ls of sessionSets) {
              const groupId = groupByEx.get(ls.exerciseId)
              if (groupId) ls.supersetGroup = groupId
            }
          }
        }
        sets.push(...sessionSets)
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

      const notesToWrite: LiftNote[] = []
      for (const [id, note] of importedNotes) {
        if (!existingNoteIds.has(id)) notesToWrite.push({ id, note })
      }

      await db.sessions.bulkAdd(sessions)
      await db.loggedSets.bulkAdd(sets)
      if (notesToWrite.length > 0) await db.liftNotes.bulkPut(notesToWrite)
      const targetsSeeded = await seedTargets(sessions, sets, exById, rangeOf)
      return { workoutsAdded: sessions.length, duplicates, setsAdded: sets.length, setsSkipped, workoutsSkipped, liftsCreated, targetsSeeded }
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
