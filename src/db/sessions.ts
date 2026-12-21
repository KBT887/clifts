import { SAMPLE_TODAY } from '../data/sample'
import {
  applyResetConfirm,
  breakRestart,
  computeResetWeight,
  dismissResetConfirm,
  evaluateProgression,
  generateWarmups,
  HISTORY_REASON,
  isStarterBeginner,
  progressionStateKey,
  repRangeKey,
  roundToGymWeight,
  STARTER_REASON,
  firstWeight,
} from '../lib/progression'
import type { RepsLeft } from '../lib/effort'
import { cleanProgressionRules, ruleForLift, type ProgressionRule } from '../lib/progressionRules'
import { cleanSupersets, nextSupersetAction } from '../lib/supersets'
import { isTimedLift } from '../lib/timed'
import {
  cleanTrainingBlock,
  EASY_WEEK_REASON,
  easyWeekHoldSeconds,
  easyWeekSets,
  easyWeekWeight,
  getBlockStatus,
} from '../lib/trainingBlock'
import { displayWeightIn, makeStoredWeight, type Unit } from '../lib/units'
import { discardActiveSession } from './activeSession'
import { getActiveGymProfile } from './gymReads'
import {
  getActiveSession,
  lastSessionSets,
  listExerciseHistory,
  listProgressionStates,
  listWorkoutTimes,
  type ExerciseHistoryEntry,
} from './sessionReads'
import type { Settings } from './settings'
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

export {
  discardActiveSession,
  getActiveSession,
  lastSessionSets,
  listExerciseHistory,
  listProgressionStates,
  listWorkoutTimes,
  type ExerciseHistoryEntry,
}

function buildSlotSets(
  slotIndex: number,
  slot: Pick<RoutineSlot, 'exerciseId' | 'targetSets' | 'repMin' | 'repMax'>,
  exercise: Exercise | undefined,
  workingWeight: number | null,
  gym: GymProfile | undefined,
  unit: Unit,
  initialReps?: number,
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
      reps: initialReps ?? slot.repMin,
      completed: false,
      completedAt: null,
    })
  }
  return sets
}

/** Prefill for a lift with no progression state yet (first exposure for this rep range): logged history first, else a light start. */
function firstExposure(
  ex: Exercise | undefined,
  slot: Pick<RoutineSlot, 'repMin' | 'repMax'>,
  gym: GymProfile | undefined,
  unit: Unit,
  beginner: boolean,
  lastSets: readonly LoggedSet[],
): { workingWeight: number | null; reasonSummary: string } {
  if (ex?.loadMode === 'bodyweight_plus_extra')
    return { workingWeight: 0, reasonSummary: 'Start at bodyweight (0 added). Hit the top of the range across all sets to add load.' }
  if (ex && gym) {
    const { weight, reason } = firstWeight(lastSets, ex, slot, gym, unit, beginner)
    return { workingWeight: weight, reasonSummary: reason }
  }
  return { workingWeight: null, reasonSummary: 'First time logging this lift. Enter your working weight on Set 1.' }
}

/** Reads the onboarding "New or coming back" chip inside the caller's transaction (no profile = beginner). */
async function readStarterBeginner(): Promise<boolean> {
  const row = await db.settings.get('onboardingProfile')
  return isStarterBeginner(row?.value as Settings['onboardingProfile'] | undefined)
}

/** Whole local days since `exerciseId` was last logged in a finished workout, off days not counted; null = never. Never writes. */
async function daysSinceTrained(exerciseId: string, now: Date): Promise<number | null> {
  const last = await db.loggedSets
    .where('[exerciseId+completedAt]')
    .between([exerciseId, ''], [exerciseId, '\uffff'])
    .reverse()
    .filter((s) => !s.isOffDayFrozen)
    .first()
  if (!last) return null
  const at = new Date((await db.sessions.get(last.sessionId))?.completedAt ?? last.completedAt)
  // Same local-midnight count as daysBetween in lib/momentum (safe across clock changes); importing it would pull that whole module into the entry.
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return Math.round((midnight(now) - midnight(at)) / 86_400_000)
}

export interface StartSessionOptions {
  routine: Routine | null
  gym: GymProfile | undefined
  unit: Unit
  nowIso?: string
  isEasyWeek?: boolean
}

export interface StartEmptySessionOptions {
  gym: GymProfile | undefined
  unit: Unit
  nowIso?: string
}

export const QUICK_WORKOUT_ROUTINE: Routine = {
  id: 'adhoc_empty',
  name: 'Quick workout',
  isTemplate: false,
  scheduleDays: [],
  slots: [],
}

const isAdhocRoutineId = (id: string) => id === 'adhoc_today' || id === 'adhoc_empty'

interface SlotWeightResolution {
  workingWeight: number | null
  reasonSummary: string
  pendingResetWeight: number | null
  tempRepMaxBonus: number
  breakFromWeight?: number
}

function resolveSlotTarget(
  rawSlot: Pick<RoutineSlot, 'exerciseId' | 'repMin' | 'repMax'>,
  ex: Exercise | undefined,
  st: ProgressionState | undefined,
  lastSets: readonly LoggedSet[],
  gapDays: number,
  gym: GymProfile | undefined,
  unit: Unit,
  beginner: boolean,
  rule: ProgressionRule = 'double',
  isEasyWeek = false,
): SlotWeightResolution {
  let workingWeight: number | null
  let reasonSummary: string
  let pendingResetWeight: number | null = null
  let tempRepMaxBonus = 0
  let breakFromWeight: number | undefined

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
    if (st.pendingResetConfirm && ex && gym && rule !== 'hold') {
      pendingResetWeight = computeResetWeight(workingWeight, ex, gym, unit)
    }
  } else {
    ;({ workingWeight, reasonSummary } = firstExposure(ex, rawSlot, gym, unit, beginner, lastSets))
  }
  // A saved target (no reset pending) or a weight from logged history; light starts are left alone.
  const light =
    ex && gym && workingWeight !== null && (st ? !st.pendingResetConfirm : reasonSummary === HISTORY_REASON)
      ? breakRestart(workingWeight, gapDays, ex, gym, unit)
      : null
  if (isEasyWeek) {
    if (ex && gym && workingWeight !== null) {
      const easy = easyWeekWeight(workingWeight, ex.loadMode, gym, unit, ex.equipment, ex.progressionCategory)
      // Skip break-restart double-reduction when easy-week load is already lighter (or assisted).
      workingWeight = light && ex.loadMode !== 'assisted' && light.weight < easy ? light.weight : easy
    }
    reasonSummary = EASY_WEEK_REASON
    pendingResetWeight = null
  } else if (light) {
    breakFromWeight = workingWeight!
    workingWeight = light.weight
    reasonSummary = light.reason
  }

  return {
    workingWeight,
    reasonSummary,
    pendingResetWeight,
    tempRepMaxBonus,
    ...(breakFromWeight !== undefined ? { breakFromWeight } : {}),
  }
}

/**
 * Starts a new active workout session (or resumes an existing one without clobbering logged sets).
 * When `routine` is null (first-visit sample Upper A), builds a real 5-lift session with the same history or light-start weights as a routine.
 */
export async function startActiveSession({ routine, gym, unit, nowIso, isEasyWeek }: StartSessionOptions): Promise<ActiveSession> {
  return db.transaction('rw', [db.activeSession, db.exercises, db.progressionState, db.settings, db.loggedSets, db.sessions], async () => {
    const existing = await db.activeSession.get('current')
    if (existing && Array.isArray(existing.slots) && (existing.slots.length > 0 || routine?.id === 'adhoc_empty')) {
      return existing
    }
    const startedAt = nowIso ?? new Date().toISOString()

    const [exercises, states, beginner, rulesRow, blockRow] = await Promise.all([
      db.exercises.toArray(),
      db.progressionState.toArray(),
      readStarterBeginner(),
      db.settings.get('progressionRules'),
      db.settings.get('trainingBlock'),
    ])
    const progressionRules = cleanProgressionRules(rulesRow?.value)
    const isQuickEmpty = routine?.id === 'adhoc_empty'
    const easyWeek =
      isEasyWeek !== undefined
        ? isEasyWeek
        : !isQuickEmpty && Boolean(getBlockStatus(cleanTrainingBlock(blockRow?.value), new Date(startedAt))?.isEasyWeek)
    const exById = new Map(exercises.map((e) => [e.id, e]))
    const stateByKey = new Map(states.map((st) => [st.stateKey, st]))

    const slots: SessionSlot[] = []
    const draftSets: DraftSet[] = []

    // No plan yet: the first-visit sample day, built like any routine (history or light start, never fake weights).
    const rawOrdered: readonly Pick<RoutineSlot, 'exerciseId' | 'targetSets' | 'repMin' | 'repMax' | 'restSeconds' | 'incrementOverrideKg' | 'supersetGroup'>[] =
      routine ? [...routine.slots].sort((a, b) => a.order - b.order) : SAMPLE_TODAY.lifts
    const ordered = cleanSupersets(rawOrdered)
    const ids = [...new Set(ordered.map((sl) => sl.exerciseId))]
    const lastByEx = new Map(await Promise.all(ids.map(async (id) => [id, await lastSessionSets(id)] as const)))
    const gapByEx = new Map(await Promise.all(ids.map(async (id) => [id, await daysSinceTrained(id, new Date(startedAt))] as const)))
    ordered.forEach((rawSlot, slotIndex) => {
      const ex = exById.get(rawSlot.exerciseId)
      const st = stateByKey.get(progressionStateKey(rawSlot.exerciseId, rawSlot.repMin, rawSlot.repMax))
      const resolved = resolveSlotTarget(
        rawSlot,
        ex,
        st,
        lastByEx.get(rawSlot.exerciseId) ?? [],
        gapByEx.get(rawSlot.exerciseId) ?? 0,
        gym,
        unit,
        beginner,
        ruleForLift(progressionRules, rawSlot.exerciseId),
        easyWeek,
      )
      const targetSets = easyWeek ? easyWeekSets(rawSlot.targetSets) : rawSlot.targetSets
      const initialReps = easyWeek && isTimedLift(ex) ? easyWeekHoldSeconds(rawSlot.repMin) : undefined

      const sessionSlot: SessionSlot = {
        slotIndex,
        exerciseId: rawSlot.exerciseId,
        originalExerciseId: rawSlot.exerciseId,
        targetSets,
        repMin: rawSlot.repMin,
        repMax: rawSlot.repMax,
        restSeconds: rawSlot.restSeconds,
        ...(rawSlot.incrementOverrideKg !== undefined ? { incrementOverrideKg: rawSlot.incrementOverrideKg } : {}),
        isOffDayFrozen: false,
        ...(easyWeek ? { isEasyWeek: true } : {}),
        reasonSummary: resolved.reasonSummary,
        pendingResetWeight: resolved.pendingResetWeight,
        tempRepMaxBonus: resolved.tempRepMaxBonus,
        ...(resolved.breakFromWeight !== undefined ? { breakFromWeight: resolved.breakFromWeight } : {}),
        ...(rawSlot.supersetGroup !== undefined ? { supersetGroup: rawSlot.supersetGroup } : {}),
      }
      slots.push(sessionSlot)
      draftSets.push(...buildSlotSets(slotIndex, { ...rawSlot, targetSets }, ex, resolved.workingWeight, gym, unit, initialReps))
    })

    const session: ActiveSession = {
      id: 'current',
      routineId: routine && !isAdhocRoutineId(routine.id) ? routine.id : null,
      routineSnapshotName: routine?.name ?? SAMPLE_TODAY.title,
      startedAt,
      isOffDayFrozen: false,
      ...(easyWeek ? { isEasyWeek: true } : {}),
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

/** Starts an empty ad-hoc Quick workout with 0 lifts so lifts can be added mid-session. */
export async function startEmptySession({ gym, unit, nowIso }: StartEmptySessionOptions): Promise<ActiveSession> {
  return startActiveSession({ routine: QUICK_WORKOUT_ROUTINE, gym, unit, nowIso })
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
    const edited = current.draftSets.find((s) => s.id === setId)
    const reason = edited && current.slots?.find((sl) => sl.slotIndex === edited.slotIndex)?.reasonSummary
    const starterSlot = edited && (reason === STARTER_REASON || reason === HISTORY_REASON)
    // First exposure: later unlogged sets still holding the old pre-filled weight follow a weight edit, as blank sets used to on log.
    const follows = (s: DraftSet) =>
      starterSlot && patch.weight !== undefined && s.slotIndex === edited.slotIndex && s.setOrder > edited.setOrder &&
      !s.completed && s.setType !== 'warmup' && s.weight === edited.weight
    const draftSets = current.draftSets.map((s) =>
      s.id === setId
        ? { ...s, ...patch, ...(patch.setType === 'warmup' ? { repsLeft: null } : {}) }
        : follows(s)
          ? { ...s, weight: patch.weight ?? null }
          : s,
    )
    const next: ActiveSession = { ...current, draftSets, edited: true }
    await db.activeSession.put(next)
    return next
  })
}

/** Inline copy of cleanRepsLeft so effort.ts (UI options + CSV mapper) stays out of the entry chunk. */
const cleanEffort = (raw: unknown): RepsLeft | null =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 10 ? ((raw >= 3 ? 3 : raw) as RepsLeft) : null

/** Atomically updates or clears the optional "Reps left" effort rating on a completed non-warmup draft set. */
export async function setDraftSetEffort(setId: string, repsLeft: RepsLeft | null): Promise<ActiveSession | undefined> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) return undefined
    const target = current.draftSets.find((s) => s.id === setId)
    if (!target || !target.completed || target.setType === 'warmup') return current
    const cleaned = repsLeft === null ? null : cleanEffort(repsLeft)
    const draftSets = current.draftSets.map((s) => (s.id === setId ? { ...s, repsLeft: cleaned } : s))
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
    const loggedTarget = draftSets.find((s) => s.id === setId)!
    const action = nextSupersetAction(slots, draftSets, loggedTarget)

    let restDurationSeconds = current.restDurationSeconds ?? 0
    let restTimerEndAt = current.restTimerEndAt
    if (!action.startRest) {
      restTimerEndAt = null
      restDurationSeconds = 0
    } else if (currentSlot && currentSlot.restSeconds > 0) {
      restDurationSeconds = target.setType === 'warmup' ? Math.min(60, currentSlot.restSeconds) : currentSlot.restSeconds
      restTimerEndAt = new Date(nowMs + restDurationSeconds * 1000).toISOString()
    }

    const next: ActiveSession = {
      ...current,
      draftSets,
      activeSlotIndex: action.nextSlotIndex,
      restTimerEndAt,
      restDurationSeconds,
      // Logging carries weights forward and is a real change: Undo back to 0 logged sets must not read as untouched.
      edited: true,
    }
    await db.activeSession.put(next)
    return next
  }).then((next) => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
      void import('../lib/native/vault').then((m) => m.scheduleVaultMirror('set-logged', 3000)).catch(() => {})
    }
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
    const next: ActiveSession = { ...current, draftSets: [...current.draftSets, added], edited: true }
    await db.activeSession.put(next)
    return next
  })
}

/** An open 0-set session the lifter never changed (or one with no lifts left): closing it cleans up the empty shell. */
export function isUntouchedSession(session: Pick<ActiveSession, 'draftSets' | 'slots' | 'edited'>): boolean {
  if (session.draftSets.some((s) => s.completed)) return false
  return !session.edited || (session.slots ?? []).length === 0
}

/** Close cleanup, read fresh from the store (after queued writes land): discards an untouched session. True if it did. */
export async function discardIfUntouched(): Promise<boolean> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current || !isUntouchedSession(current)) return false
    await db.activeSession.delete('current')
    return true
  })
}

/**
 * Inverse of logDraftSet (Undo): marks the set open again, drops its effort rating, refocuses its lift and
 * stops the rest timer the log started. Weights carried forward to blank sets stay (they were blank before).
 */
export async function unlogDraftSet(setId: string): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const target = current.draftSets.find((s) => s.id === setId)
    if (!target) throw new Error('That set no longer exists.')
    if (!target.completed) return current
    const draftSets = current.draftSets.map((s) => {
      if (s.id !== setId) return s
      const { repsLeft: _dropped, ...rest } = s
      return { ...rest, completed: false, completedAt: null }
    })
    const next: ActiveSession = {
      ...current,
      draftSets,
      activeSlotIndex: target.slotIndex,
      restTimerEndAt: null,
      restDurationSeconds: 0,
      edited: true,
    }
    await db.activeSession.put(next)
    return next
  })
}

export interface RemoveDraftSetResult {
  session: ActiveSession
  /** The removed set as it was, for restoreDraftSet (Undo). */
  removed: DraftSet
  /** Its position among its lift's sets (0-based) before removal. */
  position: number
}

/** Renumbers setOrder 1..n inside `slotIndex`, keeping the given order of that slot's sets. */
function renumberSlot(draftSets: readonly DraftSet[], slotIndex: number, slotOrder: readonly DraftSet[]): DraftSet[] {
  const order = new Map(slotOrder.map((s, i) => [s.id, i + 1]))
  const others = draftSets.filter((s) => s.slotIndex !== slotIndex)
  const inSlot = slotOrder.map((s) => ({ ...s, setOrder: order.get(s.id)! }))
  return [...others, ...inSlot].sort((a, b) => a.slotIndex - b.slotIndex || a.setOrder - b.setOrder)
}

/** Deletes one draft set (logged or not) from its lift and renumbers the rest. A lift keeps at least one set. */
export async function removeDraftSet(setId: string): Promise<RemoveDraftSetResult> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const target = current.draftSets.find((s) => s.id === setId)
    if (!target) throw new Error('That set no longer exists.')
    const slotSets = current.draftSets.filter((s) => s.slotIndex === target.slotIndex).sort((a, b) => a.setOrder - b.setOrder)
    if (slotSets.length <= 1) throw new Error('A lift needs at least one set. Remove the lift instead.')
    const position = slotSets.findIndex((s) => s.id === setId)
    const remaining = slotSets.filter((s) => s.id !== setId)
    const draftSets = renumberSlot(
      current.draftSets.filter((s) => s.id !== setId),
      target.slotIndex,
      remaining,
    )
    const hasPendingSets = draftSets.some((s) => !s.completed)
    const session: ActiveSession = {
      ...current,
      draftSets,
      edited: true,
      restTimerEndAt: hasPendingSets ? current.restTimerEndAt : null,
      restDurationSeconds: hasPendingSets ? (current.restDurationSeconds ?? 0) : 0,
    }
    await db.activeSession.put(session)
    return { session, removed: target, position }
  })
}

/** Puts a set removed by removeDraftSet back at its old position (Undo). No-op if its lift is gone or it is already back. */
export async function restoreDraftSet(set: DraftSet, position: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    if (current.draftSets.some((s) => s.id === set.id)) return current
    const slot = (current.slots ?? []).find((sl) => sl.slotIndex === set.slotIndex && sl.exerciseId === set.exerciseId)
    if (!slot) throw new Error('That lift is no longer in this workout.')
    const slotSets = current.draftSets.filter((s) => s.slotIndex === set.slotIndex).sort((a, b) => a.setOrder - b.setOrder)
    const at = Math.max(0, Math.min(position, slotSets.length))
    const order = [...slotSets.slice(0, at), set, ...slotSets.slice(at)]
    const next: ActiveSession = { ...current, draftSets: renumberSlot([...current.draftSets, set], set.slotIndex, order) }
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
      next = { ...current, isOffDayFrozen: !current.isOffDayFrozen, edited: true }
    } else {
      const slots = (current.slots ?? []).map((sl) =>
        sl.slotIndex === slotIndex ? { ...sl, isOffDayFrozen: !sl.isOffDayFrozen } : sl,
      )
      next = { ...current, slots, edited: true }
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
  return db.transaction('rw', [db.activeSession, db.exercises, db.progressionState, db.routines, db.settings, db.loggedSets, db.sessions], async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const slots = current.slots ?? []
    const slot = slots.find((sl) => sl.slotIndex === slotIndex)
    if (!slot) throw new Error('Lift slot not found.')
    const newEx = await db.exercises.get(newExerciseId)
    if (!newEx) throw new Error('Replacement lift not found.')

    const [st, beginner, lastSets, gapDays, rulesRow] = await Promise.all([
      db.progressionState.get(progressionStateKey(newExerciseId, slot.repMin, slot.repMax)),
      readStarterBeginner(),
      lastSessionSets(newExerciseId),
      daysSinceTrained(newExerciseId, new Date()),
      db.settings.get('progressionRules'),
    ])
    const progressionRules = cleanProgressionRules(rulesRow?.value)
    const easyWeek = Boolean(current.isEasyWeek)
    const resolved = resolveSlotTarget(
      { exerciseId: newExerciseId, repMin: slot.repMin, repMax: slot.repMax },
      newEx,
      st,
      lastSets,
      gapDays ?? 0,
      gym,
      unit,
      beginner,
      ruleForLift(progressionRules, newExerciseId),
      easyWeek,
    )

    const { breakFromWeight: _replaced, ...kept } = slot
    const updatedSlot: SessionSlot = {
      ...kept,
      exerciseId: newExerciseId,
      ...(easyWeek ? { isEasyWeek: true } : {}),
      reasonSummary: resolved.reasonSummary,
      pendingResetWeight: resolved.pendingResetWeight,
      tempRepMaxBonus: resolved.tempRepMaxBonus,
      ...(resolved.breakFromWeight !== undefined ? { breakFromWeight: resolved.breakFromWeight } : {}),
    }
    const nextSlots = slots.map((sl) => (sl.slotIndex === slotIndex ? updatedSlot : sl))

    // Preserve any sets already logged before swapping, replace uncompleted sets for this slot.
    const keptSets = current.draftSets.filter((s) => s.slotIndex !== slotIndex || s.completed)
    const initialReps = easyWeek && isTimedLift(newEx) ? easyWeekHoldSeconds(updatedSlot.repMin) : undefined
    const freshSets = buildSlotSets(slotIndex, updatedSlot, newEx, resolved.workingWeight, gym, unit, initialReps)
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
      edited: true,
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Appends a new lift slot to the active workout with progression/history/light-start sets and selects it atomically. */
export async function addSessionSlot(
  exerciseId: string,
  gym: GymProfile | undefined,
  unit: Unit,
  nowIso?: string,
): Promise<ActiveSession> {
  return db.transaction('rw', [db.activeSession, db.exercises, db.progressionState, db.settings, db.loggedSets, db.sessions], async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const ex = await db.exercises.get(exerciseId)
    if (!ex) throw new Error('Lift not found.')

    const ordered = [...(current.slots ?? [])].sort((a, b) => a.slotIndex - b.slotIndex)
    const slotIndex = ordered.length
    const rawSlot: Pick<RoutineSlot, 'exerciseId' | 'targetSets' | 'repMin' | 'repMax' | 'restSeconds'> = {
      exerciseId,
      targetSets: 3,
      repMin: ex.defaultRepRange.min,
      repMax: ex.defaultRepRange.max,
      restSeconds: ex.defaultRestSeconds,
    }

    const now = new Date(nowIso ?? Date.now())
    const [st, beginner, lastSets, gapDays, rulesRow] = await Promise.all([
      db.progressionState.get(progressionStateKey(exerciseId, rawSlot.repMin, rawSlot.repMax)),
      readStarterBeginner(),
      lastSessionSets(exerciseId),
      daysSinceTrained(exerciseId, now),
      db.settings.get('progressionRules'),
    ])

    const progressionRules = cleanProgressionRules(rulesRow?.value)
    const easyWeek = Boolean(current.isEasyWeek)
    const targetSets = easyWeek ? easyWeekSets(rawSlot.targetSets) : rawSlot.targetSets
    const resolved = resolveSlotTarget(
      rawSlot,
      ex,
      st,
      lastSets,
      gapDays ?? 0,
      gym,
      unit,
      beginner,
      ruleForLift(progressionRules, exerciseId),
      easyWeek,
    )
    const sessionSlot: SessionSlot = {
      slotIndex,
      exerciseId,
      originalExerciseId: exerciseId,
      targetSets,
      repMin: rawSlot.repMin,
      repMax: rawSlot.repMax,
      restSeconds: rawSlot.restSeconds,
      isOffDayFrozen: false,
      ...(easyWeek ? { isEasyWeek: true } : {}),
      reasonSummary: resolved.reasonSummary,
      pendingResetWeight: resolved.pendingResetWeight,
      tempRepMaxBonus: resolved.tempRepMaxBonus,
      ...(resolved.breakFromWeight !== undefined ? { breakFromWeight: resolved.breakFromWeight } : {}),
    }
    const initialReps = easyWeek && isTimedLift(ex) ? easyWeekHoldSeconds(rawSlot.repMin) : undefined
    const freshSets = buildSlotSets(slotIndex, { ...rawSlot, targetSets }, ex, resolved.workingWeight, gym, unit, initialReps)
    const next: ActiveSession = {
      ...current,
      slots: [...ordered, sessionSlot],
      draftSets: [...current.draftSets, ...freshSets],
      activeSlotIndex: slotIndex,
      edited: true,
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Removes `slotIndex` and all its draft sets, re-indexing slots/sets/swaps, cleaning orphaned supersets, and clearing rest if no sets remain. */
export async function removeSessionSlot(slotIndex: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const ordered = [...(current.slots ?? [])].sort((a, b) => a.slotIndex - b.slotIndex)
    const removePos = ordered.findIndex((sl) => sl.slotIndex === slotIndex)
    if (removePos === -1) throw new Error('Lift slot not found.')

    const remaining = ordered.filter((_, i) => i !== removePos)
    const cleaned = cleanSupersets(remaining)
    const indexMap = new Map<number, number>()
    const nextSlots: SessionSlot[] = cleaned.map((sl, newIdx) => {
      indexMap.set(sl.slotIndex, newIdx)
      return { ...sl, slotIndex: newIdx }
    })

    const nextDraftSets: DraftSet[] = current.draftSets
      .filter((s) => indexMap.has(s.slotIndex))
      .map((s) => ({ ...s, slotIndex: indexMap.get(s.slotIndex)! }))
      .sort((a, b) => a.slotIndex - b.slotIndex || a.setOrder - b.setOrder)

    const nextSwappedSlots = current.swappedSlots
      .filter((sw) => indexMap.has(sw.slotIndex))
      .map((sw) => ({ ...sw, slotIndex: indexMap.get(sw.slotIndex)! }))

    const curActive = current.activeSlotIndex ?? 0
    const nextActiveSlotIndex =
      nextSlots.length === 0
        ? 0
        : indexMap.has(curActive)
          ? indexMap.get(curActive)!
          : Math.min(removePos, nextSlots.length - 1)

    const hasPendingSets = nextDraftSets.some((s) => !s.completed)
    const next: ActiveSession = {
      ...current,
      slots: nextSlots,
      draftSets: nextDraftSets,
      swappedSlots: nextSwappedSlots,
      activeSlotIndex: nextActiveSlotIndex,
      restTimerEndAt: hasPendingSets ? current.restTimerEndAt : null,
      restDurationSeconds: hasPendingSets ? (current.restDurationSeconds ?? 0) : 0,
      edited: true,
    }
    await db.activeSession.put(next)
    return next
  })
}

/** Moves a lift slot from `fromIndex` to `toIndex`, re-indexing slots/sets/swaps, cleaning orphaned supersets, and focusing the moved slot. */
export async function moveSessionSlot(fromIndex: number, toIndex: number): Promise<ActiveSession> {
  return db.transaction('rw', db.activeSession, async () => {
    const current = await db.activeSession.get('current')
    if (!current) throw new Error('No workout is active.')
    const ordered = [...(current.slots ?? [])].sort((a, b) => a.slotIndex - b.slotIndex)
    if (
      fromIndex < 0 ||
      fromIndex >= ordered.length ||
      toIndex < 0 ||
      toIndex >= ordered.length ||
      fromIndex === toIndex
    ) {
      return current
    }

    const reordered = [...ordered]
    const [moved] = reordered.splice(fromIndex, 1)
    reordered.splice(toIndex, 0, moved)
    const cleaned = cleanSupersets(reordered)
    const indexMap = new Map<number, number>()
    const nextSlots: SessionSlot[] = cleaned.map((sl, newIdx) => {
      indexMap.set(sl.slotIndex, newIdx)
      return { ...sl, slotIndex: newIdx }
    })

    const nextDraftSets: DraftSet[] = current.draftSets
      .map((s) => {
        const mapped = indexMap.get(s.slotIndex)
        return mapped !== undefined ? { ...s, slotIndex: mapped } : s
      })
      .sort((a, b) => a.slotIndex - b.slotIndex || a.setOrder - b.setOrder)

    const nextSwappedSlots = current.swappedSlots.map((sw) => {
      const mapped = indexMap.get(sw.slotIndex)
      return mapped !== undefined ? { ...sw, slotIndex: mapped } : sw
    })

    const next: ActiveSession = {
      ...current,
      slots: nextSlots,
      draftSets: nextDraftSets,
      swappedSlots: nextSwappedSlots,
      activeSlotIndex: toIndex,
      edited: true,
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

    const nextState = confirm ? applyResetConfirm(st, ex, slot, gym, unit) : dismissResetConfirm(st, unit, ex)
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

    const next: ActiveSession = { ...current, slots: nextSlots, draftSets: nextDraftSets, edited: true }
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
        ...(current.isEasyWeek ? { isEasyWeek: true } : {}),
        notes: notes.trim(),
        source: 'live',
      }

      const slots = current.slots ?? []
      const slotByIndex = new Map(slots.map((sl) => [sl.slotIndex, sl]))
      const loggedSets: LoggedSet[] = completedDrafts.map((d) => {
        const slotFrozen = slotByIndex.get(d.slotIndex)?.isOffDayFrozen ?? false
        const stored = makeStoredWeight(d.weight, d.unit)
        const effort = d.setType !== 'warmup' ? cleanEffort(d.repsLeft) : null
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
          ...(effort !== null ? { repsLeft: effort } : {}),
        }
      })

      const [exercises, prevStates, gym, rulesRow] = await Promise.all([
        db.exercises.toArray(),
        db.progressionState.toArray(),
        getActiveGymProfile(),
        db.settings.get('progressionRules'),
      ])
      const progressionRules = cleanProgressionRules(rulesRow?.value)
      const exById = new Map(exercises.map((e) => [e.id, e]))
      const stateByKey = new Map(prevStates.map((st) => [st.stateKey, st]))
      const updatedStates: ProgressionState[] = []

      if (gym && !current.isEasyWeek) {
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
            // The slots[0] fallback above is another lift; its lighter start must not carry over.
            breakFromWeight: group.slot.exerciseId === group.exerciseId ? group.slot.breakFromWeight : undefined,
            rule: ruleForLift(progressionRules, ex.id),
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
  ).then((result) => {
    if (typeof __NATIVE_SHELL__ !== 'undefined' && __NATIVE_SHELL__) {
      void import('../lib/native/restNotifications').then((m) => m.cancelNativeRestTimer(false)).catch(() => {})
      if (result.loggedCount > 0) {
        void import('../lib/native/vault').then((m) => m.scheduleVaultMirror('workout-finished', 400)).catch(() => {})
        void import('../lib/native/health')
          .then((m) => m.syncCompletedWorkoutToHealth(result.session, result.loggedCount))
          .catch(() => {})
      }
    }
    return result
  })
}

export type { SetType }
