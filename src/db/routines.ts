import { cleanSupersets } from '../lib/supersets'
import { normalizeTuning } from '../lib/tuning'
import { listRoutines, sortRoutines } from './routineReads'
import { createCustomLift } from './lifts'
import type { Settings } from './settings'
import { db, type Exercise, type PlanDay, type Routine, type RoutineSlot } from './schema'

export { listRoutines }

const MAX_NAME = 40
const MAX_SLOTS = 20

function checkName(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Give the routine a name.')
  const name = raw.trim()
  if (name.length < 1) throw new Error('Give the routine a name.')
  if (name.length > MAX_NAME) throw new Error(`The routine name can be at most ${MAX_NAME} characters.`)
  return name
}

function checkDay(day: unknown): number {
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) {
    throw new Error('Training days must be Monday through Sunday.')
  }
  return day
}

function checkScheduleDays(days: unknown): number[] {
  if (!Array.isArray(days)) throw new Error('Training days must be a list of days.')
  const checked = days.map(checkDay)
  if (new Set(checked).size !== checked.length) throw new Error('Each training day can be picked once.')
  return checked.sort((a, b) => a - b)
}

function checkSlots(slots: unknown, exercisesById: ReadonlyMap<string, Exercise>): RoutineSlot[] {
  if (!Array.isArray(slots)) throw new Error('The routine lifts must be a list.')
  if (slots.length > MAX_SLOTS) throw new Error(`A routine can hold at most ${MAX_SLOTS} lifts.`)
  const checked = slots.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null) throw new Error('One of the lifts in this routine is invalid.')
    const s = raw as RoutineSlot
    const ex = typeof s.exerciseId === 'string' ? exercisesById.get(s.exerciseId) : undefined
    if (!ex) {
      throw new Error('One of the lifts in this routine no longer exists.')
    }
    if (typeof s.targetSets !== 'number' || !Number.isInteger(s.targetSets) || s.targetSets < 1 || s.targetSets > 10) {
      throw new Error('Working sets must be a whole number from 1 to 10.')
    }
    const timed = ex.trackingMode === 'seconds'
    const maxAllowed = timed ? 600 : 50
    if (
      typeof s.repMin !== 'number' ||
      typeof s.repMax !== 'number' ||
      !Number.isInteger(s.repMin) ||
      !Number.isInteger(s.repMax) ||
      s.repMin < 1 ||
      s.repMin > s.repMax ||
      s.repMax > maxAllowed
    ) {
      throw new Error(
        timed
          ? 'The time range must be whole seconds from 1 to 600, with the low end no higher than the high end.'
          : 'The rep range must be whole numbers from 1 to 50, with the low end no higher than the high end.',
      )
    }
    if (typeof s.restSeconds !== 'number' || !Number.isInteger(s.restSeconds) || s.restSeconds < 0 || s.restSeconds > 600) {
      throw new Error('Rest must be a whole number from 0 to 600 seconds.')
    }
    if (s.incrementOverrideKg !== undefined && (typeof s.incrementOverrideKg !== 'number' || !Number.isFinite(s.incrementOverrideKg) || s.incrementOverrideKg <= 0)) {
      throw new Error('The weight step override must be a number above 0.')
    }
    if (s.supersetGroup !== undefined && (typeof s.supersetGroup !== 'string' || s.supersetGroup.trim().length === 0 || s.supersetGroup.length > 64)) {
      throw new Error('The superset link on one of the lifts is invalid.')
    }
    const slot: RoutineSlot = {
      exerciseId: s.exerciseId,
      order: index,
      targetSets: s.targetSets,
      repMin: s.repMin,
      repMax: s.repMax,
      restSeconds: s.restSeconds,
    }
    if (s.incrementOverrideKg !== undefined) slot.incrementOverrideKg = s.incrementOverrideKg
    if (s.supersetGroup !== undefined) slot.supersetGroup = s.supersetGroup.trim()
    return slot
  })
  return cleanSupersets(checked)
}

async function exerciseMap(): Promise<Map<string, Exercise>> {
  const rows = await db.exercises.toArray()
  return new Map(rows.map((e) => [e.id, e]))
}

/**
 * Create (no id) or update. Validates and rejects with a readable Error. Slot `order` is rewritten 0..n-1.
 * One routine per day: any day in `scheduleDays` is taken away from the routine that had it, in the same transaction.
 */
export async function saveRoutine(input: Omit<Routine, 'id' | 'isTemplate'> & { id?: string }): Promise<Routine> {
  return db.transaction('rw', db.routines, db.exercises, async () => {
    const exercisesById = await exerciseMap()
    const name = checkName(input.name)
    const scheduleDays = checkScheduleDays(input.scheduleDays)
    const slots = checkSlots(input.slots, exercisesById)

    const all = await db.routines.toArray()
    let id: string
    if (input.id !== undefined) {
      const existing = all.find((r) => r.id === input.id)
      if (!existing || existing.isTemplate) throw new Error('That routine no longer exists.')
      id = existing.id
    } else {
      id = 'routine_' + crypto.randomUUID()
    }

    const routine: Routine = { id, name, isTemplate: false, scheduleDays, slots }

    // One routine per day: strip claimed days from any other user routine before writing.
    if (scheduleDays.length > 0) {
      const claimed = new Set(scheduleDays)
      const displaced: Routine[] = []
      for (const other of all) {
        if (other.id === id || other.isTemplate) continue
        const nextDays = other.scheduleDays.filter((d) => !claimed.has(d))
        if (nextDays.length !== other.scheduleDays.length) {
          displaced.push({ ...other, scheduleDays: nextDays })
        }
      }
      if (displaced.length > 0) await db.routines.bulkPut(displaced)
    }

    await db.routines.put(routine)
    return routine
  })
}

export async function deleteRoutine(id: string): Promise<void> {
  await db.transaction('rw', db.routines, async () => {
    const row = await db.routines.get(id)
    if (!row || row.isTemplate) return
    await db.routines.delete(id)
  })
}

/** Planner strip: put `routineId` on `day` (0 = Monday), or `null` to make it a rest day. One routine per day. */
export async function assignDay(day: number, routineId: string | null): Promise<void> {
  const validDay = checkDay(day)
  await db.transaction('rw', db.routines, async () => {
    const users = (await db.routines.toArray()).filter((r) => !r.isTemplate)
    if (routineId !== null && !users.some((r) => r.id === routineId)) {
      throw new Error('That routine no longer exists.')
    }
    const updates: Routine[] = []
    for (const r of users) {
      const hasDay = r.scheduleDays.includes(validDay)
      if (r.id === routineId && !hasDay) {
        updates.push({ ...r, scheduleDays: [...r.scheduleDays, validDay].sort((a, b) => a - b) })
      } else if (r.id !== routineId && hasDay) {
        updates.push({ ...r, scheduleDays: r.scheduleDays.filter((d) => d !== validDay) })
      }
    }
    if (updates.length > 0) await db.routines.bulkPut(updates)
  })
}

/** Onboarding save: replaces every user routine with the matched plan and stores settings.onboardingProfile, in one transaction. */
export async function replacePlan(days: readonly PlanDay[], profile: NonNullable<Settings['onboardingProfile']>, guideLifts?: ReadonlyMap<string, Exercise>): Promise<Routine[]> {
  return db.transaction('rw', db.routines, db.exercises, db.settings, async () => {
    if (!Array.isArray(days) || days.length === 0) throw new Error('A plan needs at least one training day.')
    if (!profile || typeof profile.daysPerWeek !== 'number' || typeof profile.focus !== 'string' || !Array.isArray(profile.equipment)) {
      throw new Error('The plan settings are incomplete.')
    }
    // Materialize preview-only variations in the same transaction as the plan.
    const ids = new Map<string, string>()
    for (const [id, lift] of guideLifts ?? []) {
      if (id.startsWith('guide_')) ids.set(id, (await createCustomLift(lift)).id)
    }
    const exercisesById = await exerciseMap()
    const seenDays = new Set<number>()
    const created: Routine[] = []

    for (const d of days) {
      const name = checkName(d.name)
      const scheduleDay = checkDay(d.scheduleDay)
      if (seenDays.has(scheduleDay)) throw new Error('Each training day in a plan can be used once.')
      seenDays.add(scheduleDay)
      const slots = checkSlots(ids.size ? d.slots.map((s: RoutineSlot) => ({ ...s, exerciseId: ids.get(s.exerciseId) ?? s.exerciseId })) : d.slots, exercisesById)
      created.push({
        id: 'routine_' + crypto.randomUUID(),
        name,
        isTemplate: false,
        scheduleDays: [scheduleDay],
        slots,
      })
    }

    const existing = await db.routines.toArray()
    const userIds = existing.filter((r) => !r.isTemplate).map((r) => r.id)
    if (userIds.length > 0) await db.routines.bulkDelete(userIds)
    await db.routines.bulkAdd(created)
    const storedProfile: NonNullable<Settings['onboardingProfile']> = {
      daysPerWeek: profile.daysPerWeek,
      focus: profile.focus,
      equipment: [...profile.equipment],
    }
    const cleanTuning = normalizeTuning(profile.tuning)
    if (cleanTuning) storedProfile.tuning = cleanTuning
    if (profile.goalIntent) storedProfile.goalIntent = profile.goalIntent
    if (profile.existingRoutine) {
      storedProfile.existingRoutine = {
        splitId: profile.existingRoutine.splitId,
        scheduleDays: [...profile.existingRoutine.scheduleDays],
        dayFocuses: [...profile.existingRoutine.dayFocuses],
        ...(profile.existingRoutine.allowSpacingReorder !== undefined
          ? { allowSpacingReorder: Boolean(profile.existingRoutine.allowSpacingReorder) }
          : {}),
      }
    }
    await db.settings.put({
      key: 'onboardingProfile',
      value: storedProfile,
    })

    return sortRoutines(created)
  })
}
