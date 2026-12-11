import Dexie, { type Table } from 'dexie'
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
export interface Exercise {
  id: string
  name: string
  equipment: string
  loadMode: string
  requiredEquipment: string[]
  primaryMuscles: string[]
  aliases: string[]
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
  scheduleDays: number[]
  slots: RoutineSlot[]
}
export type SetType = 'warmup' | 'working' | 'drop' | 'failure'
export interface ActiveSession {
  id: 'current'
  routineId: string | null
  routineSnapshotName: string
  startedAt: string
  isOffDayFrozen: boolean
  restTimerEndAt: string | null
  draftSets: unknown[]
  swappedSlots: unknown[]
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
} as const
export type TableName = keyof typeof PRIMARY_KEYS
export const TABLE_NAMES = Object.keys(PRIMARY_KEYS) as TableName[]

export class CasperDB extends Dexie {
  declare settings: Table<SettingRow, string>
  declare gymProfiles: Table<GymProfile, string>
  declare exercises: Table<Exercise, string>
  declare routines: Table<Routine, string>
  declare activeSession: Table<ActiveSession, string>
  declare sessions: Table<Session, string>
  declare loggedSets: Table<LoggedSet, string>
  declare progressionState: Table<ProgressionState, string>

  constructor() {
    super('CasperDB')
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
  }
}

export const db = new CasperDB()
