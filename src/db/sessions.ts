import { SAMPLE_TODAY } from '../data/sample'
import {
  applyResetConfirm,
  computeResetWeight,
  dismissResetConfirm,
  evaluateProgression,
  generateWarmups,
  progressionStateKey,
  repRangeKey,
  roundToGymWeight,
} from '../lib/progression'
import { displayWeightIn, makeStoredWeight, type Unit } from '../lib/units'
import { getActiveGymProfile } from './gym'
import {
  db,
  type ActiveSession,
  type DraftSet,
  type Exercise,
  type GymProfile,
  type LoggedSet,
  type ProgressionState,
  type Routine,
  type RoutineSlot,
  type Session,
  type SessionSlot,
  type SetType,
} from './schema'

const SAMPLE_SLOT_SPECS: readonly {
  exerciseId: string
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
  sampleIndex: number
}[] = [
  { exerciseId: 'barbell_bench_press', targetSets: 3, repMin: 6, repMax: 8, restSeconds: 120, sampleIndex: 0 },
  { exerciseId: 'dumbbell_incline_bench_press', targetSets: 3, repMin: 8, repMax: 12, restSeconds: 120, sampleIndex: 1 },
  { exerciseId: 'cable_seated_row', targetSets: 3, repMin: 10, repMax: 12, restSeconds: 120, sampleIndex: 2 },
  { exerciseId: 'cable_lateral_raise', targetSets: 3, repMin: 12, repMax: 15, restSeconds: 75, sampleIndex: 3 },
  { exerciseId: 'cable_triceps_pushdown', targetSets: 3, repMin: 10, repMax: 12, restSeconds: 90, sampleIndex: 4 },
]

function buildSlotSets(
  slotIndex: number,
  slot: Pick<RoutineSlot, 'exerciseId' | 'targetSets' | 'repMin' | 'repMax'>,
  exercise: Exercise | undefined,
  workingWeight: number | null,
  gym: GymProfile | undefined,
  unit: Unit,
): DraftSet[] {
  const rk = repRangeKey(slot.repMin, slot.repMax)
  const warmups = exercise && gym ? generateWarmups(workingWeight, exercise, gym, unit) : []
  const sets: DraftSet[] = []
  let order = 1
  for (const wu of warmups) {
    sets.push({
      id: 'set_' + crypto.randomUUID(),
      slotIndex,
      exerciseId: slot.exerciseId,
      repRangeKey: rk,
      setOrder: order++,
      setType: 'warmup',
      weight: wu.weight,
      unit,
      reps: wu.reps,
      completed: false,
      completedAt: null,
    })
  }
  for (let i = 0; i < slot.targetSets; i++) {
    sets.push({
      id: 'set_' + crypto.randomUUID(),
      slotIndex,
      exerciseId: slot.exerciseId,
      repRangeKey: rk,
      setOrder: order++,
      setType: 'working',
      weight: workingWeight,
      unit,
      reps: slot.repMin,
      completed: false,
      completedAt: null,
    })
  }
  return sets
}

/** Pure read of the active workout draft, if one is in progress. Never writes. */
export async function getActiveSession(): Promise<ActiveSession | undefined> {
  return db.activeSession.get('current')
}

/** Pure read of all saved progression targets. Never writes. */
export async function listProgressionStates(): Promise<ProgressionState[]> {
  return db.progressionState.toArray()
}

export interface ExerciseHistoryEntry {
  session: Session
  sets: LoggedSet[]
}

/** Recent completed sessions containing `exerciseId`, newest first (for the Live Set History sheet). */
export async function listExerciseHistory(exerciseId: string, limit = 8): Promise<ExerciseHistoryEntry[]> {
  const sets = await db.loggedSets
    .where('[exerciseId+completedAt]')
    .between([exerciseId, ''], [exerciseId, '\uffff'])
    .reverse()
    .toArray()
  if (sets.length === 0) return []
  const bySession = new Map<string, LoggedSet[]>()
  for (const s of sets) {
    const arr = bySession.get(s.sessionId)
    if (arr) arr.push(s)
    else bySession.set(s.sessionId, [s])
  }
  const sessionIds = [...bySession.keys()].slice(0, limit)
  const sessions = (await db.sessions.bulkGet(sessionIds)).filter((s): s is Session => s !== undefined)
  sessions.sort((a, b) => (b.completedAt ?? b.startedAt).localeCompare(a.completedAt ?? a.startedAt))
  return sessions.map((session) => ({
    session,
    sets: (bySession.get(session.id) ?? []).sort((a, b) => a.setOrder - b.setOrder),
  }))
}

export interface StartSessionOptions {
  routine: Routine | null
  gym: GymProfile | undefined
  unit: Unit
  nowIso?: string
}

/**
 * Starts a new active workout session (or resumes an existing one without clobbering logged sets).
 * When `routine` is null (first-visit sample Upper A), builds a real 5-lift session seeded with sample weights.
 */
export async function startActiveSession({ routine, gym, unit, nowIso }: StartSessionOptions): Promise<ActiveSession> {
  return db.transaction('rw', [db.activeSession, db.exercises, db.progressionState], async () => {
    const existing = await db.activeSession.get('current')
    if (existing && existing.slots && existing.slots.length > 0) return existing

    const [exercises, states] = await Promise.all([db.exercises.toArray(), db.progressionState.toArray()])
    const exById = new Map(exercises.map((e) => [e.id, e]))
    const stateByKey = new Map(states.map((st) => [st.stateKey, st]))

    const slots: SessionSlot[] = []
    const draftSets: DraftSet[] = []

    if (routine) {
      const ordered = [...routine.slots].sort((a, b) => a.order - b.order)
      ordered.forEach((rawSlot, slotIndex) => {
        const ex = exById.get(rawSlot.exerciseId)
        const st = stateByKey.get(progressionStateKey(rawSlot.exerciseId, rawSlot.repMin, rawSlot.repMax))
        let workingWeight: number | null = null
        let reasonSummary = 'First time logging this lift. Enter your working weight on Set 1.'
        let pendingResetWeight: number | null = null
        let tempRepMaxBonus = 0

        if (st) {
          const rawWeight = displayWeightIn(
            {
              weightKg: st.currentTargetWeightKg,
              displayWeight: st.currentTargetDisplayWeight,
              loggedUnit: st.currentUnit,
            },
            unit,
          )
          workingWeight = ex && gym ? roundToGymWeight(rawWeight, ex, gym, unit, 'nearest') : rawWeight
          reasonSummary = st.reasonSummary
          tempRepMaxBonus = st.tempRepMaxBonus
          if (st.pendingResetConfirm && ex && gym) {
            pendingResetWeight = computeResetWeight(workingWeight, ex, gym, unit)
          }
        } else if (ex?.loadMode === 'bodyweight_plus_extra') {
          workingWeight = 0
          reasonSummary = 'Start at bodyweight (0 added). Hit the top of the range across all sets to add load.'
        }

        const sessionSlot: SessionSlot = {
          slotIndex,
          exerciseId: rawSlot.exerciseId,
          originalExerciseId: rawSlot.exerciseId,
          targetSets: rawSlot.targetSets,
          repMin: rawSlot.repMin,
          repMax: rawSlot.repMax,
          restSeconds: rawSlot.restSeconds,
          ...(rawSlot.incrementOverrideKg !== undefined ? { incrementOverrideKg: rawSlot.incrementOverrideKg } : {}),
          isOffDayFrozen: false,
          reasonSummary,
          pendingResetWeight,
          tempRepMaxBonus,
        }
        slots.push(sessionSlot)
        draftSets.push(...buildSlotSets(slotIndex, rawSlot, ex, workingWeight, gym, unit))
      })
    } else {
      SAMPLE_SLOT_SPECS.forEach((spec, slotIndex) => {
        const ex = exById.get(spec.exerciseId)
        const sampleLift = SAMPLE_TODAY.lifts[spec.sampleIndex]
        const st = stateByKey.get(progressionStateKey(spec.exerciseId, spec.repMin, spec.repMax))
        let workingWeight: number | null
        let reasonSummary: string
        let pendingResetWeight: number | null = null
        let tempRepMaxBonus = 0

        if (st) {
          const rawWeight = displayWeightIn(
            {
              weightKg: st.currentTargetWeightKg,
              displayWeight: st.currentTargetDisplayWeight,
              loggedUnit: st.currentUnit,
            },
            unit,
          )
          workingWeight = ex && gym ? roundToGymWeight(rawWeight, ex, gym, unit, 'nearest') : rawWeight
          reasonSummary = st.reasonSummary
          tempRepMaxBonus = st.tempRepMaxBonus
          if (st.pendingResetConfirm && ex && gym) {
            pendingResetWeight = computeResetWeight(workingWeight, ex, gym, unit)
          }
        } else {
          const rawSample = sampleLift.load[unit].weight
          workingWeight = ex && gym ? roundToGymWeight(rawSample, ex, gym, unit, 'nearest') : rawSample
          reasonSummary = sampleLift.load[unit].note
        }

        slots.push({
          slotIndex,
          exerciseId: spec.exerciseId,
          originalExerciseId: spec.exerciseId,
          targetSets: spec.targetSets,
          repMin: spec.repMin,
          repMax: spec.repMax,
          restSeconds: spec.restSeconds,
          isOffDayFrozen: false,
          reasonSummary,
          pendingResetWeight,
          tempRepMaxBonus,
        })
        draftSets.push(...buildSlotSets(slotIndex, spec, ex, workingWeight, gym, unit))
      })
    }

    const session: ActiveSession = {
      id: 'current',
      routineId: routine?.id ?? null,
      routineSnapshotName: routine?.name ?? SAMPLE_TODAY.title,
      startedAt: nowIso ?? new Date().toISOString(),
      isOffDayFrozen: false,
      restTimerEndAt: null,
      restDurationSeconds: 0,
      activeSlotIndex: 0,
      unit,
      slots,
      draftSets,
      swappedSlots: [],
    }
    await db.activeSession.put(session)
    return session
  })
}

/** Persists a full active-session mutation with strict durability. */
export async function saveActiveSession(session: ActiveSession): Promise<ActiveSession> {
  await db.activeSession.put(session)
  return session
}

/** Mutates one draft set field (weight, reps, or setType) and commits immediately to IndexedDB. */
export async function updateDraftSet(
  setId: string,
  patch: Partial<Pick<DraftSet, 'weight' | 'reps' | 'setType'>>,
): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const draftSets = current.draftSets.map((s) => (s.id === setId ? { ...s, ...patch } : s))
    const next: ActiveSession = { ...current, draftSets }
    await db.activeSession.put(next)
    return next
  })
}

/**
 * Logs one draft set atomically (0 sets lost, 0 doubled):
 * - carries weight forward to blank uncompleted working sets in the same slot,
 * - auto-advances activeSlotIndex with 0 extra taps when a slot completes,
 * - auto-starts the timestamp-driven rest timer with 0 extra taps if sets remain.
 */
export async function logDraftSet(setId: string, nowMs: number = Date.now()): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const target = current.draftSets.find((s) => s.id === setId)
    if (!target) throw new Error('That set no longer exists.')
    if (target.completed) return current
    if (target.weight === null || !Number.isFinite(target.weight) || target.weight < 0) {
      throw new Error('Enter a weight before logging this set.')
    }

    const nowIso = new Date(nowMs).toISOString()
    const draftSets = current.draftSets.map((s) => {
      if (s.id === setId) return { ...s, completed: true, completedAt: nowIso }
      // First-exposure carry-forward: fill blank remaining sets in this lift with Set 1's weight.
      if (s.slotIndex === target.slotIndex && !s.completed && s.setType !== 'warmup' && s.weight === null) {
        return { ...s, weight: target.weight }
      }
      return s
    })

    const slots = current.slots ?? []
    const currentSlot = slots.find((sl) => sl.slotIndex === target.slotIndex)
    const remainingInSlot = draftSets.some((s) => s.slotIndex === target.slotIndex && !s.completed)
    const remainingAnywhere = draftSets.find((s) => !s.completed)

    let nextSlotIndex = current.activeSlotIndex ?? target.slotIndex
    if (!remainingInSlot && remainingAnywhere) {
      // Auto-advance to the next slot with uncompleted sets (prefer forward, then wrap).
      const forward = slots.find(
        (sl) => sl.slotIndex > target.slotIndex && draftSets.some((s) => s.slotIndex === sl.slotIndex && !s.completed),
      )
      const fallback = slots.find((sl) => draftSets.some((s) => s.slotIndex === sl.slotIndex && !s.completed))
      nextSlotIndex = forward?.slotIndex ?? fallback?.slotIndex ?? nextSlotIndex
    }

    let restDurationSeconds = current.restDurationSeconds ?? 0
    let restTimerEndAt = current.restTimerEndAt
    if (!remainingAnywhere) {
      restTimerEndAt = null
      restDurationSeconds = 0
    } else if (currentSlot && currentSlot.restSeconds > 0) {
      restDurationSeconds = target.setType === 'warmup' ? Math.min(60, currentSlot.restSeconds) : currentSlot.restSeconds
      restTimerEndAt = new Date(nowMs + restDurationSeconds * 1000).toISOString()
    }

    const next: ActiveSession = {
      ...current,
      draftSets,
      activeSlotIndex: nextSlotIndex,
      restTimerEndAt,
      restDurationSeconds,
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Appends one uncompleted working set to `slotIndex`, carrying the slot's latest weight and reps. */
export async function addDraftSet(slotIndex: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const slot = (current.slots ?? []).find((sl) => sl.slotIndex === slotIndex)
    if (!slot) throw new Error('Lift slot not found.')
    const slotSets = current.draftSets.filter((s) => s.slotIndex === slotIndex)
    const last = slotSets[slotSets.length - 1]
    const nextOrder = slotSets.reduce((m, s) => Math.max(m, s.setOrder), 0) + 1
    const unit = last?.unit ?? current.unit ?? 'lb'
    const added: DraftSet = {
      id: 'set_' + crypto.randomUUID(),
      slotIndex,
      exerciseId: slot.exerciseId,
      repRangeKey: repRangeKey(slot.repMin, slot.repMax),
      setOrder: nextOrder,
      setType: 'working',
      weight: last?.weight ?? null,
      unit,
      reps: last?.reps ?? slot.repMin,
      completed: false,
      completedAt: null,
    }
    const next: ActiveSession = { ...current, draftSets: [...current.draftSets, added] }
    await db.activeSession.put(next)
    return next
  })
}

/** Toggles off-day progression freeze for the entire session or a single lift slot. */
export async function toggleSessionOffDay(slotIndex?: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    let next: ActiveSession
    if (slotIndex === undefined) {
      next = { ...current, isOffDayFrozen: !current.isOffDayFrozen }
    } else {
      const slots = (current.slots ?? []).map((sl) =>
        sl.slotIndex === slotIndex ? { ...sl, isOffDayFrozen: !sl.isOffDayFrozen } : sl,
      )
      next = { ...current, slots }
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Adjusts or skips the timestamp-driven rest timer and commits immediately to IndexedDB. */
export async function updateRestTimer(restTimerEndAt: string | null, restDurationSeconds?: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const next: ActiveSession = {
      ...current,
      restTimerEndAt,
      ...(restDurationSeconds !== undefined ? { restDurationSeconds } : {}),
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Switches the active lift slot tab in the live screen and persists the selection. */
export async function setActiveSlot(slotIndex: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    if (current.activeSlotIndex === slotIndex) return current
    const next: ActiveSession = { ...current, activeSlotIndex: slotIndex }
    await db.activeSession.put(next)
    return next
  })
}

/** Mid-session Replace: swaps `slotIndex` to `newExerciseId` (today only, or permanently in the saved routine). */
export async function replaceSessionSlot(
  slotIndex: number,
  newExerciseId: string,
  persistToRoutine: boolean,
  gym: GymProfile | undefined,
  unit: Unit,
): Promise<ActiveSession> {
  return db.transaction('rw', [db.activeSession, db.exercises, db.progressionState, db.routines], async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const slots = current.slots ?? []
    const slot = slots.find((sl) => sl.slotIndex === slotIndex)
    if (!slot) throw new Error('Lift slot not found.')
    const newEx = await db.exercises.get(newExerciseId)
    if (!newEx) throw new Error('Replacement lift not found.')

    const st = await db.progressionState.get(progressionStateKey(newExerciseId, slot.repMin, slot.repMax))
    let workingWeight: number | null = null
    let reasonSummary = 'First time logging this lift. Enter your working weight on Set 1.'
    let pendingResetWeight: number | null = null
    let tempRepMaxBonus = 0

    if (st) {
      const rawWeight = displayWeightIn(
        {
          weightKg: st.currentTargetWeightKg,
          displayWeight: st.currentTargetDisplayWeight,
          loggedUnit: st.currentUnit,
        },
        unit,
      )
      workingWeight = gym ? roundToGymWeight(rawWeight, newEx, gym, unit, 'nearest') : rawWeight
      reasonSummary = st.reasonSummary
      tempRepMaxBonus = st.tempRepMaxBonus
      if (st.pendingResetConfirm && gym) pendingResetWeight = computeResetWeight(workingWeight, newEx, gym, unit)
    } else if (newEx.loadMode === 'bodyweight_plus_extra') {
      workingWeight = 0
      reasonSummary = 'Start at bodyweight (0 added). Hit the top of the range across all sets to add load.'
    }

    const updatedSlot: SessionSlot = {
      ...slot,
      exerciseId: newExerciseId,
      reasonSummary,
      pendingResetWeight,
      tempRepMaxBonus,
    }
    const nextSlots = slots.map((sl) => (sl.slotIndex === slotIndex ? updatedSlot : sl))

    // Preserve any sets already logged before swapping, replace uncompleted sets for this slot.
    const keptSets = current.draftSets.filter((s) => s.slotIndex !== slotIndex || s.completed)
    const freshSets = buildSlotSets(slotIndex, updatedSlot, newEx, workingWeight, gym, unit)
    const completedInSlot = keptSets.filter((s) => s.slotIndex === slotIndex).length
    const adjustedFresh = freshSets.map((s, idx) => ({ ...s, setOrder: completedInSlot + idx + 1 }))

    const nextSwaps = [
      ...current.swappedSlots.filter((sw) => sw.slotIndex !== slotIndex),
      { slotIndex, fromExerciseId: slot.originalExerciseId, toExerciseId: newExerciseId },
    ]

    if (persistToRoutine && current.routineId) {
      const routine = await db.routines.get(current.routineId)
      if (routine && !routine.isTemplate) {
        const nextRoutineSlots = routine.slots.map((rs, idx) =>
          idx === slotIndex ? { ...rs, exerciseId: newExerciseId } : rs,
        )
        await db.routines.put({ ...routine, slots: nextRoutineSlots })
      }
    }

    const next: ActiveSession = {
      ...current,
      slots: nextSlots,
      draftSets: [...keptSets, ...adjustedFresh],
      swappedSlots: nextSwaps,
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Confirms (-10% reset) or dismisses a pending 2-stall reset prompt on a live slot. */
export async function resolveSessionReset(
  slotIndex: number,
  confirm: boolean,
  gym: GymProfile,
  unit: Unit,
): Promise<ActiveSession> {
  return db.transaction('rw', [db.activeSession, db.progressionState, db.exercises], async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const slots = current.slots ?? []
    const slot = slots.find((sl) => sl.slotIndex === slotIndex)
    if (!slot) throw new Error('Lift slot not found.')
    const ex = await db.exercises.get(slot.exerciseId)
    const st = await db.progressionState.get(progressionStateKey(slot.exerciseId, slot.repMin, slot.repMax))
    if (!ex || !st) {
      const next: ActiveSession = {
        ...current,
        slots: slots.map((sl) => (sl.slotIndex === slotIndex ? { ...sl, pendingResetWeight: null } : sl)),
      }
      await db.activeSession.put(next)
      return next
    }

    const nextState = confirm ? applyResetConfirm(st, ex, slot, gym, unit) : dismissResetConfirm(st, unit)
    await db.progressionState.put(nextState)

    const nextWeight = displayWeightIn(
      {
        weightKg: nextState.currentTargetWeightKg,
        displayWeight: nextState.currentTargetDisplayWeight,
        loggedUnit: nextState.currentUnit,
      },
      unit,
    )

    const nextSlots = slots.map((sl) =>
      sl.slotIndex === slotIndex
        ? { ...sl, pendingResetWeight: null, reasonSummary: nextState.reasonSummary, tempRepMaxBonus: nextState.tempRepMaxBonus }
        : sl,
    )

    let nextDraftSets = current.draftSets
    if (confirm) {
      const completedInSlot = current.draftSets.filter((s) => s.slotIndex === slotIndex && s.completed)
      const otherSets = current.draftSets.filter((s) => s.slotIndex !== slotIndex)
      if (completedInSlot.length === 0) {
        nextDraftSets = [...otherSets, ...buildSlotSets(slotIndex, slot, ex, nextWeight, gym, unit)]
      } else {
        nextDraftSets = current.draftSets.map((s) =>
          s.slotIndex === slotIndex && !s.completed && s.setType !== 'warmup'
            ? { ...s, weight: nextWeight, reps: slot.repMin }
            : s,
        )
      }
    }

    const next: ActiveSession = { ...current, slots: nextSlots, draftSets: nextDraftSets }
    await db.activeSession.put(next)
    return next
  })
}

export interface FinishSessionResult {
  session: Session
  loggedCount: number
  updatedStates: ProgressionState[]
}

/**
 * Commits all completed draft sets to `sessions` + `loggedSets`, evaluates deterministic progression
 * for every worked lift, increments `completedWorkoutsCount`, and clears `activeSession` atomically.
 */
export async function finishActiveSession(notes = '', nowIso?: string): Promise<FinishSessionResult> {
  return db.transaction(
    'rw',
    [db.activeSession, db.sessions, db.loggedSets, db.progressionState, db.exercises, db.gymProfiles, db.settings],
    async () => {
      const current = await db.activeSession.get('current')
      if (!current) throw new Error('No active workout to finish.')

      const completedAt = nowIso ?? new Date().toISOString()
      const sessionId = 'sess_' + crypto.randomUUID()
      const unit: Unit = current.unit ?? 'lb'
      const completedDrafts = current.draftSets.filter(
        (s): s is DraftSet & { weight: number } => s.completed && s.weight !== null && Number.isFinite(s.weight),
      )

      const session: Session = {
        id: sessionId,
        startedAt: current.startedAt,
        completedAt,
        routineId: current.routineId,
        routineSnapshotName: current.routineSnapshotName,
        isOffDayFrozen: current.isOffDayFrozen,
        notes: notes.trim(),
        source: 'live',
      }

      const slots = current.slots ?? []
      const slotByIndex = new Map(slots.map((sl) => [sl.slotIndex, sl]))
      const loggedSets: LoggedSet[] = completedDrafts.map((d) => {
        const slotFrozen = slotByIndex.get(d.slotIndex)?.isOffDayFrozen ?? false
        const stored = makeStoredWeight(d.weight, d.unit)
        return {
          id: d.id,
          sessionId,
          exerciseId: d.exerciseId,
          repRangeKey: d.repRangeKey,
          setOrder: d.setOrder,
          setType: d.setType,
          weightKg: stored.weightKg,
          displayWeight: stored.displayWeight,
          loggedUnit: stored.loggedUnit,
          reps: d.reps,
          isOffDayFrozen: current.isOffDayFrozen || slotFrozen,
          completedAt: d.completedAt ?? completedAt,
        }
      })

      const [exercises, prevStates, gym] = await Promise.all([
        db.exercises.toArray(),
        db.progressionState.toArray(),
        getActiveGymProfile(),
      ])
      const exById = new Map(exercises.map((e) => [e.id, e]))
      const stateByKey = new Map(prevStates.map((st) => [st.stateKey, st]))
      const updatedStates: ProgressionState[] = []

      if (gym) {
        // Group logged sets by (exerciseId, repRangeKey) so swapped slots and split slots evaluate cleanly.
        const groups = new Map<string, { exerciseId: string; slot: SessionSlot; sets: LoggedSet[] }>()
        for (const ls of loggedSets) {
          const matchingSlot =
            slots.find((sl) => sl.exerciseId === ls.exerciseId && repRangeKey(sl.repMin, sl.repMax) === ls.repRangeKey) ??
            slots[0]
          if (!matchingSlot) continue
          const key = `${ls.exerciseId}::${ls.repRangeKey}`
          const existing = groups.get(key)
          if (existing) existing.sets.push(ls)
          else groups.set(key, { exerciseId: ls.exerciseId, slot: matchingSlot, sets: [ls] })
        }

        for (const [key, group] of groups) {
          const ex = exById.get(group.exerciseId)
          if (!ex) continue
          const { nextState, outcome } = evaluateProgression({
            exercise: ex,
            slot: group.slot,
            gym,
            unit,
            sessionId,
            prevState: stateByKey.get(key) ?? null,
            loggedSets: group.sets,
            isOffDayFrozen: current.isOffDayFrozen || group.slot.isOffDayFrozen,
          })
          if (nextState && outcome !== 'no_sets') updatedStates.push(nextState)
        }
      }

      if (loggedSets.length > 0) {
        await db.sessions.add(session)
        await db.loggedSets.bulkPut(loggedSets)
        if (updatedStates.length > 0) await db.progressionState.bulkPut(updatedStates)
        const countRow = await db.settings.get('completedWorkoutsCount')
        const prevCount = typeof countRow?.value === 'number' ? countRow.value : 0
        await db.settings.put({ key: 'completedWorkoutsCount', value: prevCount + 1 })
      }

      await db.activeSession.delete('current')
      return { session, loggedCount: loggedSets.length, updatedStates }
    },
  )
}

/** Discards an in-progress draft without saving to session history. */
export async function discardActiveSession(): Promise<void> {
  await db.activeSession.delete('current')
}

export type { SetType }
