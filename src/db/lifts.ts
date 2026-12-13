import Dexie from 'dexie'
import { EQUIPMENT, type EquipmentId } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import { MUSCLES, type MuscleId } from '../data/muscles'
import { cleanProgressionRules, withLiftRule } from '../lib/progressionRules'
import { listLifts } from './liftReads'
import { db, type EquipmentKind, type Exercise, type LoadMode, type ProgressionCategory, type TrackingMode } from './schema'
import { enqueueRoutineUpsertInTx } from './syncQueue'

export { listLifts }

export interface CustomLiftInput {
  name: string
  equipment: EquipmentKind
  requiredEquipment: EquipmentId[]
  loadMode: LoadMode
  progressionCategory: ProgressionCategory
  primaryMuscles: MuscleId[]
  secondaryMuscles?: MuscleId[]
  defaultRepRange?: { min: number; max: number }
  defaultRestSeconds?: number
  trackingMode?: TrackingMode
}

const KINDS: readonly string[] = ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight']
const LOAD_MODES: readonly string[] = ['external', 'bodyweight_plus_extra', 'assisted']
const CATEGORIES: readonly string[] = ['lower_compound', 'upper_compound', 'isolation']
const TRACKING_MODES: readonly string[] = ['reps', 'seconds']
const EQUIPMENT_IDS: ReadonlySet<string> = new Set(EQUIPMENT.map((e) => e.id))
const MUSCLE_IDS: ReadonlySet<string> = new Set(MUSCLES.map((m) => m.id))
const DEFAULTS = {
  compound: { range: { min: 6, max: 10 }, rest: 150 },
  isolation: { range: { min: 10, max: 15 }, rest: 90 },
  timed: { range: { min: 30, max: 60 }, rest: 60 },
}

const key = (s: string) => s.trim().toLowerCase()

/** Upsert built-in lifts, drop built-ins that left the catalog, never touch custom lifts. Idempotent. */
export async function seedBuiltInLifts(): Promise<void> {
  await db.transaction('rw', db.exercises, async () => {
    const rows = await db.exercises.toArray()
    const catalogIds = new Set(LIFTS.map((l) => l.id))
    const customIds = new Set(rows.filter((r) => r.isCustom).map((r) => r.id))
    await db.exercises.bulkDelete(rows.filter((r) => !r.isCustom && !catalogIds.has(r.id)).map((r) => r.id))
    await db.exercises.bulkPut(LIFTS.filter((l) => !customIds.has(l.id)).map((l) => structuredClone(l)))
  })
}

async function validate(lift: Exercise): Promise<void> {
  const name = lift.name.trim()
  if (!name) throw new Error('Give the lift a name.')
  if (name.length > 60) throw new Error('The lift name can be at most 60 characters.')
  const clash = (await db.exercises.toArray()).find(
    (e) => e.id !== lift.id && (key(e.name) === key(name) || e.aliases.some((a) => key(a) === key(name))),
  )
  if (clash) throw new Error(`A lift called "${clash.name}" already exists. Pick a different name.`)
  if (!KINDS.includes(lift.equipment)) throw new Error('Choose a valid equipment type.')
  if (!LOAD_MODES.includes(lift.loadMode)) throw new Error('Choose a valid load mode.')
  if (!CATEGORIES.includes(lift.progressionCategory)) throw new Error('Choose a valid progression category.')
  if (lift.trackingMode !== undefined && !TRACKING_MODES.includes(lift.trackingMode)) {
    throw new Error('Choose a valid tracking mode.')
  }
  const badEquipment = lift.requiredEquipment.find((id) => !EQUIPMENT_IDS.has(id))
  if (badEquipment) throw new Error(`Unknown equipment "${badEquipment}".`)
  if (lift.primaryMuscles.length < 1) throw new Error('Choose at least one primary muscle.')
  const badMuscle = [...lift.primaryMuscles, ...lift.secondaryMuscles].find((id) => !MUSCLE_IDS.has(id))
  if (badMuscle) throw new Error(`Unknown muscle "${badMuscle}".`)
  const { min, max } = lift.defaultRepRange
  const timed = lift.trackingMode === 'seconds'
  const maxAllowed = timed ? 600 : 50
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || min >= max || max > maxAllowed) {
    throw new Error(
      timed
        ? 'The time range must be whole seconds from 1 to 600, with the low end below the high end.'
        : 'The rep range must be whole numbers from 1 to 50, with the low end below the high end.',
    )
  }
  const rest = lift.defaultRestSeconds
  if (!Number.isInteger(rest) || rest < 0 || rest > 600) throw new Error('Rest must be between 0 and 600 seconds.')
}

function build(id: string, input: CustomLiftInput): Exercise {
  const timed = input.trackingMode === 'seconds'
  const d = timed ? DEFAULTS.timed : input.progressionCategory === 'isolation' ? DEFAULTS.isolation : DEFAULTS.compound
  return {
    id,
    name: input.name.trim(),
    aliases: [],
    equipment: input.equipment,
    requiredEquipment: [...input.requiredEquipment],
    loadMode: input.loadMode,
    progressionCategory: input.progressionCategory,
    primaryMuscles: [...input.primaryMuscles],
    secondaryMuscles: [...(input.secondaryMuscles ?? [])],
    defaultRepRange: { ...(input.defaultRepRange ?? d.range) },
    defaultRestSeconds: input.defaultRestSeconds ?? d.rest,
    ...(timed ? { trackingMode: 'seconds' as const } : {}),
    cues: null,
    isCustom: true,
  }
}

export async function createCustomLift(input: CustomLiftInput): Promise<Exercise> {
  const lift = build(`custom_${crypto.randomUUID()}`, input)
  await validate(lift)
  await db.exercises.add(lift)
  return lift
}

async function getCustom(id: string): Promise<Exercise> {
  const row = await db.exercises.get(id)
  if (!row) throw new Error('That lift no longer exists.')
  if (!row.isCustom) throw new Error('Built-in lifts cannot be changed. Create a custom lift instead.')
  return row
}

export async function updateCustomLift(id: string, patch: Partial<CustomLiftInput>): Promise<Exercise> {
  const row = await getCustom(id)
  const { id: _id, aliases: _a, cues: _c, isCustom: _i, ...current } = row
  const modeChanged =
    patch.trackingMode !== undefined &&
    (patch.trackingMode === 'seconds') !== (current.trackingMode === 'seconds')
  const merged: CustomLiftInput = {
    ...current,
    ...patch,
    ...(modeChanged && patch.defaultRepRange === undefined ? { defaultRepRange: undefined } : {}),
  }
  const lift = build(id, merged)
  await validate(lift)
  await db.transaction('rw', [db.exercises, db.routines, db.settings, db.syncOutbox, db.syncState], async () => {
    await db.exercises.put(lift)
    if (row.name !== lift.name || row.trackingMode !== lift.trackingMode) {
      const affected = (await db.routines.toArray()).filter((r) => !r.isTemplate && r.slots.some((s) => s.exerciseId === id))
      if (affected.length > 0) {
        const allEx = await db.exercises.toArray()
        const exMap = new Map(allEx.map((e) => [e.id, e]))
        for (const r of affected) {
          await enqueueRoutineUpsertInTx(r, exMap)
        }
      }
    }
  })
  return lift
}

export async function deleteCustomLift(id: string): Promise<void> {
  const row = await getCustom(id)
  const routine = (await db.routines.toArray()).find((r) => r.slots.some((s) => s.exerciseId === id))
  if (routine) throw new Error(`"${row.name}" is used in the routine "${routine.name}". Remove it from the routine first.`)
  const logged = await db.loggedSets.where('[exerciseId+completedAt]').between([id, Dexie.minKey], [id, Dexie.maxKey]).count()
  if (logged > 0) throw new Error(`"${row.name}" has logged sets, so deleting it would break your history. Rename it instead.`)
  await db.transaction('rw', db.exercises, db.liftNotes, db.settings, async () => {
    await db.exercises.delete(id)
    await db.liftNotes.delete(id) // a note never outlives its custom lift
    const rulesRow = await db.settings.get('progressionRules')
    const rules = cleanProgressionRules(rulesRow?.value)
    if (Object.prototype.hasOwnProperty.call(rules, id)) {
      await db.settings.put({ key: 'progressionRules', value: withLiftRule(rules, id, 'double') })
    }
  })
}
