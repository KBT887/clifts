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
export type TrackingMode = 'reps' | 'seconds'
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
  trackingMode?: TrackingMode // undefined means 'reps'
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
  supersetGroup?: string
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
  repsLeft?: number | null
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
  /** Set when this workout starts lighter after a break: the target it was lowered from (session unit). */
  breakFromWeight?: number
  supersetGroup?: string
  /** Set when started during a planned or overridden easy week. */
  isEasyWeek?: boolean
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
  isEasyWeek?: boolean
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
  isEasyWeek?: boolean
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
  repsLeft?: number | null
  isOffDayFrozen: boolean
  completedAt: string
  supersetGroup?: string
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
/** One progress photo, re-drawn on a canvas before it is stored (no EXIF, no location). Kept on this device only. */
export interface ProgressPhoto {
  id: string
  date: string // local YYYY-MM-DD
  createdAt: string
  image: Blob // JPEG, longest side at most 1600 px
  thumb: Blob // JPEG, longest side about 320 px
  width: number
  height: number
  bytes: number // image.size
}
/** Metadata + thumbnail projection of ProgressPhoto so thumbnail grids never load full-size Blobs into memory. */
export type PhotoMetaRow = Omit<ProgressPhoto, 'image'>

/** One note a person keeps on a lift ("seat height 4"), keyed by the lift id. Its own table so re-seeding lifts never touches it. */
export interface LiftNote {
  id: string // the exercise id
  note: string // trimmed, 1 to 280 characters
}

export type SyncOutboxOp = 'upsert_workout' | 'delete_workout' | 'upsert_routine' | 'delete_routine'
export type SyncOutboxStatus = 'pending' | 'conflict'

/** Durable offline-first cloud sync mutation persisted before any network attempt (M6a). Not in JSON backups. */
export interface SyncOutboxItem {
  id: string // client operation UUID
  idemKey: string // stable idempotency key sent to /api/m6/sync
  entityId: string // canonical lowercase workout or routine UUID
  sessionId: string // local Session.id or Routine.id
  operation: SyncOutboxOp
  revision: number // monotonic per-entity revision (>= 1)
  finishedAt: number // UTC epoch ms (workout finishedAt or routine updatedAt)
  privateJson: string | null // serialized { schema: 1, session, sets } or null
  summaryJson?: string | null // allowlisted workout summary projection (never private notes/gym/clock time)
  routineName?: string | null // routine title for upsert_routine
  routineSlotsJson?: string | null // allowlisted SharedRoutineSlot[] JSON for upsert_routine
  accountId?: string | null // owner cloud userId to prevent cross-account uploads on shared devices
  status: SyncOutboxStatus
  attempts: number
  nextAttemptAt: number // UTC epoch ms
  createdAt: number // UTC epoch ms
  lastError?: string | null
}

/** Local cloud-sync bookkeeping (cursor, workout revisions, ID maps, last sync status). Not in JSON backups. */
export interface SyncStateRow {
  key: string
  value: unknown
}

/**
 * Table name -> primary key field. Drives backup export and validation for every table listed.
 * progressPhotos is left out on purpose: photos are never in the backup file, so import leaves them alone,
 * while "Delete all data" still removes them because it deletes the whole database.
 */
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
  liftNotes: 'id',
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
  declare progressPhotos: Table<ProgressPhoto, string>
  declare progressPhotoMeta: Table<PhotoMetaRow, string>
  declare liftNotes: Table<LiftNote, string>
  declare syncOutbox: Table<SyncOutboxItem, string>
  declare syncState: Table<SyncStateRow, string>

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
    // v3 only adds the photo table (not in PRIMARY_KEYS, so never in the backup). Sorted in memory, so only the key is indexed.
    this.version(3).stores({ progressPhotos: 'id' })
    // v4 only adds the lift notes table (in PRIMARY_KEYS, so in the backup). Read by id, so only the key is indexed.
    this.version(4).stores({ liftNotes: 'id' })
    // v5 adds multi-year query indexes and a thumbnail-only photo meta projection so listPhotos never opens full images.
    this.version(5)
      .stores({
        loggedSets: 'id, sessionId, completedAt, [exerciseId+completedAt]',
        bodyLog: 'id, date, [kind+date]',
        progressPhotoMeta: 'id, [date+createdAt]',
      })
      .upgrade(async (tx) => {
        const images = tx.table('progressPhotos')
        const meta = tx.table('progressPhotoMeta')
        // Key-by-key so at most one Blob handle is live at once and full images are never rewritten during upgrade.
        for (const id of (await images.toCollection().primaryKeys()) as string[]) {
          const r = (await images.get(id)) as ProgressPhoto | undefined
          if (!r) continue
          await meta.put({
            id: r.id,
            date: r.date,
            createdAt: r.createdAt,
            thumb: r.thumb,
            width: r.width,
            height: r.height,
            bytes: r.bytes ?? r.image?.size ?? 0,
          })
        }
      })
    // v6 adds the durable cloud-sync outbox and sync state tables (not in PRIMARY_KEYS, so backups stay v1-compatible).
    this.version(6).stores({
      syncOutbox: 'id, [status+nextAttemptAt], entityId, createdAt',
      syncState: 'key',
    })
  }
}

export const db = new CLiftsDB()
db.on('versionchange', () => {
  db.close()
  if (typeof location !== 'undefined' && typeof location.reload === 'function') location.reload()
})
