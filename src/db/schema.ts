import Dexie, { type Table } from 'dexie'
import type { EquipmentId } from '../data/equipment'
import type { MuscleId } from '../data/muscles'
import type { Unit } from '../lib/units'

export interface SettingRow { key: string; value: unknown }
export interface GymProfile {
  id: string
  name: string
  equipmentIds: string[]
  barWeightLb: number
  barWeightKg: number
  platesLb: number[]
  platesKg: number[]
  dumbbellWeightsLb: number[]
  dumbbellWeightsKg: number[]
  autoWarmupSets: boolean
}
export type EquipmentKind = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight'
export type LoadMode = 'external' | 'bodyweight_plus_extra' | 'assisted'
export type ProgressionCategory = 'lower_compound' | 'upper_compound' | 'isolation'
export interface Exercise {
  id: string // built-in: stable snake_case slug; custom: 'custom_' + crypto.randomUUID()
  name: string
  aliases: string[] // exact default names in Strong and Hevy, for the later CSV importer
  equipment: EquipmentKind
  requiredEquipment: EquipmentId[]
  loadMode: LoadMode
  progressionCategory: ProgressionCategory
  primaryMuscles: MuscleId[] // [0] is the one used for "replace with a similar lift"
  secondaryMuscles: MuscleId[]
  defaultRepRange: { min: number; max: number }
  defaultRestSeconds: number
  cues: { setup: string; execution: string; mistake: string } | null // null on custom lifts
  isCustom: boolean
}
export interface RoutineSlot {
  exerciseId: string
  order: number
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
  incrementOverrideKg?: number
}
export interface Routine {
  id: string
  name: string
  isTemplate: boolean
  scheduleDays: number[] // 0 = Monday ... 6 = Sunday (see src/lib/week.ts)
  slots: RoutineSlot[]
}
/** One training day of a matched plan, before it is saved as a Routine. */
export interface PlanDay {
  name: string
  scheduleDay: number
  slots: RoutineSlot[]
}
export type SetType = 'warmup' | 'working' | 'drop' | 'failure'
export interface DraftSet {
  id: string
  slotIndex: number
  exerciseId: string
  repRangeKey: string
  setOrder: number
  setType: SetType
  weight: number | null
  unit: Unit
  reps: number
  completed: boolean
  completedAt: string | null
}
export interface SessionSlot {
  slotIndex: number
  exerciseId: string
  originalExerciseId: string
  targetSets: number
  repMin: number
  repMax: number
  restSeconds: number
  incrementOverrideKg?: number
  isOffDayFrozen: boolean
  reasonSummary: string
  pendingResetWeight: number | null
  tempRepMaxBonus: number
}
export interface SwappedSlot {
  slotIndex: number
  fromExerciseId: string
  toExerciseId: string
}
export interface ActiveSession {
  id: 'current'
  routineId: string | null
  routineSnapshotName: string
  startedAt: string
  isOffDayFrozen: boolean
  restTimerEndAt: string | null
  restDurationSeconds?: number
  activeSlotIndex?: number
  unit?: Unit
  slots?: SessionSlot[]
  draftSets: DraftSet[]
  swappedSlots: SwappedSlot[]
}
export interface Session {
  id: string
  startedAt: string
  completedAt: string | null
  routineId: string | null
  routineSnapshotName: string
  isOffDayFrozen: boolean
  notes: string
  source: 'live' | 'strong_csv' | 'hevy_csv'
}
export interface LoggedSet {
  id: string
  sessionId: string
  exerciseId: string
  repRangeKey: string
  setOrder: number
  setType: SetType
  weightKg: number
  displayWeight: number
  loggedUnit: Unit
  reps: number
  isOffDayFrozen: boolean
  completedAt: string
}
export interface ProgressionState {
  stateKey: string
  exerciseId: string
  repRangeKey: string
  currentTargetWeightKg: number
  currentTargetDisplayWeight: number
  currentUnit: Unit
  consecutiveMissCount: number
  pendingResetConfirm: boolean
  tempRepMaxBonus: number
  lastEvaluatedSessionId: string | null
  reasonSummary: string
}
export type BodyKind = 'weight' | 'waist' | 'chest' | 'hips' | 'arm' | 'thigh'
/** One body log entry. `value` is canonical (kg for weight, cm for lengths); typedValue/typedUnit are what was entered. */
export interface BodyEntry {
  id: string
  kind: BodyKind
  date: string // local YYYY-MM-DD
  value: number
  typedValue: number
  typedUnit: 'lb' | 'kg' | 'in' | 'cm'
  createdAt: string
}

/** Table name -> primary key field. Also drives backup validation. */
export const PRIMARY_KEYS = {
  settings: 'key',
  gymProfiles: 'id',
  exercises: 'id',
  routines: 'id',
  activeSession: 'id',
  sessions: 'id',
  loggedSets: 'id',
  progressionState: 'stateKey',
  bodyLog: 'id',
} as const
export type TableName = keyof typeof PRIMARY_KEYS
export const TABLE_NAMES = Object.keys(PRIMARY_KEYS) as TableName[]

export class CLiftsDB extends Dexie {
  declare settings: Table<SettingRow, string>
  declare gymProfiles: Table<GymProfile, string>
  declare exercises: Table<Exercise, string>
  declare routines: Table<Routine, string>
  declare activeSession: Table<ActiveSession, string>
  declare sessions: Table<Session, string>
  declare loggedSets: Table<LoggedSet, string>
  declare progressionState: Table<ProgressionState, string>
  declare bodyLog: Table<BodyEntry, string>

  constructor() {
    super('CLiftsDB', { chromeTransactionDurability: 'strict' })
    this.version(1).stores({
      settings: 'key',
      gymProfiles: 'id',
      exercises: 'id, equipment, loadMode, *requiredEquipment, *primaryMuscles, *aliases',
      routines: 'id',
      activeSession: 'id',
      sessions: 'id, startedAt, completedAt, routineId',
      loggedSets: 'id, sessionId, [exerciseId+completedAt]',
      progressionState: 'stateKey, exerciseId',
    })
    // v2 only adds a table; Dexie keeps every v1 table and row as they are.
    // Only the key is indexed: the log is read whole (a few rows a week) and grouped in memory.
    this.version(2).stores({ bodyLog: 'id' })
  }
}

export const db = new CLiftsDB()
