// Data-layer contract for Milestone 1. UI code imports ONLY from 'src/db'.

export { seedBuiltInLifts, listLifts, createCustomLift, updateCustomLift, deleteCustomLift, type CustomLiftInput } from './lifts'
export type {
  ActiveSession,
  DraftSet,
  Exercise,
  EquipmentKind,
  LoadMode,
  ProgressionCategory,
  TrackingMode,
  GymProfile,
  ProgressionState,
  Routine,
  RoutineSlot,
  PlanDay,
  Session,
  SessionSlot,
  SetType,
  LoggedSet,
} from './schema'
export { ensureGymProfiles, listGymProfiles, getActiveGymProfile, setActiveGymProfile, createGymProfile, updateGymProfile, deleteGymProfile, barAndPlates } from './gym'
export { listRoutines, saveRoutine, deleteRoutine, assignDay, replacePlan } from './routines'
export {
  QUICK_WORKOUT_ROUTINE,
  getActiveSession,
  listProgressionStates,
  listExerciseHistory,
  lastSessionSets,
  startActiveSession,
  startEmptySession,
  saveActiveSession,
  updateDraftSet,
  setDraftSetEffort,
  logDraftSet,
  addDraftSet,
  addSessionSlot,
  removeSessionSlot,
  moveSessionSlot,
  toggleSessionOffDay,
  updateRestTimer,
  setActiveSlot,
  replaceSessionSlot,
  resolveSessionReset,
  finishActiveSession,
  discardActiveSession,
  listWorkoutTimes,
  type ExerciseHistoryEntry,
  type FinishSessionResult,
} from './sessions'
export { useLive } from './useLive'
import { db, PRIMARY_KEYS, TABLE_NAMES, type LoggedSet, type TableName } from './schema'
import type { ScheduleTuning } from '../lib/matcher'
import type { NudgePref } from '../lib/nudgeContract'
import type { NudgeRecord } from '../lib/nudges'
import { cleanCoachStyle, type CoachStyle } from '../lib/coachStyle'
import { cleanHeightCm, cleanHeightUnit, type HeightUnit } from '../lib/height'
import { cleanProgressionRules, type ProgressionRule } from '../lib/progressionRules'
import { cleanTrainingBlock, type BlockLength, type TrainingBlock } from '../lib/trainingBlock'
export type { BlockLength, CoachStyle, HeightUnit, ProgressionRule, TrainingBlock }

export type UnitSystem = 'lb' | 'kg'
export type ThemePref = 'dark' | 'light' | 'system'
/** Which body the muscle map draws. A drawing choice only: never read by the matcher, templates or advice. */
export type BodyFigure = 'female' | 'male' | 'mixed'
/** Which coach figure appears on Workout, Finish, Form cues and Onboarding step 1 (display only; never reaches matcher). */
export type CoachChoice = 'female' | 'both' | 'male'

export interface Settings {
  unitSystem: UnitSystem
  theme: ThemePref
  activeGymProfileId: string | null
  legalAcceptedAt: string | null // ISO timestamp, null until the clickwrap is accepted
  legalVersion: string | null
  completedWorkoutsCount: number
  lastBackupAt: string | null
  starPromptDismissedAt: string | null
  installGuideDismissedAt: string | null
  firstBuilderDoneAt: string | null // set when the auto-opened plan builder is first left; it never auto-opens again
  onboardingProfile: {
    daysPerWeek: number
    focus: string
    equipment: string[]
    tuning?: ScheduleTuning
    goalIntent?: 'muscle' | 'strength' | 'lean'
  } | null
  bodyFigure?: BodyFigure // missing means 'mixed'
  firstName?: string // optional, trimmed, max 30 chars; empty or missing means no name
  coachChoice?: CoachChoice // missing means 'both' (alternates daily)
  showCoach?: boolean // missing means true
  /** Delivery style for Theo and Tess: explain, encouraging, or straight. Missing derives from onboarding experience. */
  coachStyle?: CoachStyle
  /** How freely the app may leave a note on Today: balanced (2 a week), quiet (1) or off. */
  nudgePref?: NudgePref // missing means 'balanced'
  /** The short local record of notes shown and what came of them. Drives backing off and the learning. */
  nudgeLog?: NudgeRecord[] // missing means none yet
  /** Set after three notes in a row go unanswered: no notes until this local ISO time. */
  nudgeQuietUntil?: string | null
  /** Opt-in OS notification when you leave the app with a note still unopened. */
  nudgeNotify?: boolean // missing means false
  /** Lift ids the person never wants suggested in the swap sheet. Swap sheet only. */
  hiddenSwapLifts?: string[] // missing means none
  /** Per-lift progression rule overrides keyed by exercise id. Missing means 'double' (Reps first). */
  progressionRules?: Record<string, ProgressionRule>
  /** Optional body height stored canonically in cm (100..250). Body profile only; never changes workouts. */
  heightCm?: number | null
  /** Independent display/entry unit preference for height ('ft_in' | 'cm'). */
  heightUnit?: HeightUnit
  /** Optional multi-week training block with a planned easy week; null means Off. */
  trainingBlock?: TrainingBlock | null
}

export const DEFAULT_SETTINGS: Settings = {
  unitSystem: 'lb',
  theme: 'dark',
  activeGymProfileId: null,
  legalAcceptedAt: null,
  legalVersion: null,
  completedWorkoutsCount: 0,
  lastBackupAt: null,
  starPromptDismissedAt: null,
  installGuideDismissedAt: null,
  firstBuilderDoneAt: null,
  onboardingProfile: null,
  bodyFigure: 'mixed', // listed so updateSettings accepts the key
  firstName: '', // same; '' is how a saved name is cleared
  coachChoice: 'both',
  showCoach: true,
  coachStyle: undefined, // listed so updateSettings accepts the key
  nudgePref: 'balanced', // listed so updateSettings accepts the key
  nudgeLog: [], // same
  nudgeQuietUntil: null,
  nudgeNotify: false,
  hiddenSwapLifts: [], // listed so updateSettings accepts the key
  progressionRules: {}, // listed so updateSettings accepts the key
  heightCm: null, // listed so updateSettings accepts the key
  heightUnit: undefined, // listed so updateSettings accepts the key
  trainingBlock: null, // listed so updateSettings accepts the key
}

const MAX_IMPORT_BYTES = 50 * 1024 * 1024
const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

/** Read all settings, filled with defaults for missing keys. */
export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray()
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const r of rows) if (SETTING_KEYS.includes(r.key as keyof Settings)) out[r.key] = r.value
  out.progressionRules = cleanProgressionRules(out.progressionRules)
  out.coachStyle = cleanCoachStyle(out.coachStyle)
  out.heightCm = cleanHeightCm(out.heightCm)
  out.heightUnit = cleanHeightUnit(out.heightUnit)
  out.trainingBlock = cleanTrainingBlock(out.trainingBlock)
  return out as unknown as Settings
}

/** Merge a partial update into settings and persist it. Returns the new settings. */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const rows = Object.entries(patch)
    .filter(([k]) => SETTING_KEYS.includes(k as keyof Settings))
    .flatMap(([key, raw]) => {
      if (raw === undefined) return []
      if (key === 'heightCm') {
        if (raw === null) return [{ key, value: null }]
        const cleaned = cleanHeightCm(raw)
        return cleaned === null ? [] : [{ key, value: cleaned }]
      }
      if (key === 'trainingBlock') {
        if (raw === null) return [{ key, value: null }]
        const cleaned = cleanTrainingBlock(raw)
        return cleaned === null ? [] : [{ key, value: cleaned }]
      }
      const value =
        key === 'progressionRules'
          ? cleanProgressionRules(raw)
          : key === 'coachStyle'
            ? cleanCoachStyle(raw)
            : key === 'heightUnit'
              ? cleanHeightUnit(raw)
              : raw
      return value === undefined ? [] : [{ key, value }]
    })
  await db.settings.bulkPut(rows)
  return getSettings()
}

/** Ask the browser to keep IndexedDB from eviction. Resolves true when granted. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

/** Full backup of every table as a JSON file (application/json). */
export async function exportBackupJson(): Promise<Blob> {
  const tables: Record<string, unknown[]> = {}
  await db.transaction('r', db.tables, async () => {
    for (const name of TABLE_NAMES) tables[name] = await db.table(name).toArray()
  })
  const backup = { app: 'clifts', schemaVersion: 1, exportedAt: new Date().toISOString(), tables }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Replace all data with a backup file, atomically. Rejects with a readable Error on a bad file. */
export async function importBackupJson(file: Blob): Promise<void> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('This backup file is too large (the limit is 50 MB).')
  let parsed: unknown
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    throw new Error("This file is not a valid C' Lifts backup (it is not readable JSON).")
  }
  if (!isObj(parsed) || parsed.app !== 'clifts') {
    throw new Error("This file is not a C' Lifts backup.")
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error('This backup was made by a different version of the app and cannot be restored.')
  }
  const tables = parsed.tables
  if (!isObj(tables)) throw new Error('This backup is damaged: its data tables are missing.')
  tables.bodyLog ??= [] // backups made before the body log have no such table
  tables.liftNotes ??= [] // ...or before lift notes
  const { badBodyField } = await import('./bodyLog') // loaded on demand to keep the entry bundle small
  const { badNoteField } = await import('./liftNotes')
  for (const name of TABLE_NAMES) {
    const rows = tables[name]
    if (!Array.isArray(rows)) throw new Error(`This backup is damaged: the "${name}" table is missing.`)
    const pk = PRIMARY_KEYS[name]
    for (const row of rows) {
      if (!isObj(row) || typeof row[pk] !== 'string' || row[pk] === '') {
        throw new Error(`This backup is damaged: a row in "${name}" has no valid ${pk}.`)
      }
      const bad = name === 'bodyLog' ? badBodyField(row, 1) : name === 'liftNotes' ? badNoteField(row) : null
      if (bad) throw new Error(`This backup is damaged: a row in "${name}" has no valid ${bad}.`)
    }
  }
  try {
    await db.transaction('rw', db.tables, async () => {
      for (const name of TABLE_NAMES) {
        const t = db.table(name)
        await t.clear()
        await t.bulkAdd((tables as Record<TableName, unknown[]>)[name])
      }
    })
  } catch {
    throw new Error('The backup could not be restored. Your existing data was not changed.')
  }
}

// Strings starting with these can run as formulas in Excel/Sheets.
const FORMULA_START = /^[=+\-@\t\r]/

function csvCell(v: string | number): string {
  if (typeof v === 'number') return String(v)
  const s = FORMULA_START.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Every logged set as CSV (text/csv). */
export async function exportCsv(): Promise<Blob> {
  const [sets, exercises] = await Promise.all([db.loggedSets.toArray(), db.exercises.toArray()])
  const names = new Map(exercises.map((e) => [e.id, e.name]))
  sets.sort((a, b) => a.completedAt.localeCompare(b.completedAt) || a.setOrder - b.setOrder)
  const rows: (string | number)[][] = [['date', 'exercise', 'set', 'type', 'weight', 'unit', 'reps']]
  for (const s of sets) {
    rows.push([s.completedAt.slice(0, 10), names.get(s.exerciseId) ?? s.exerciseId, s.setOrder, s.setType, s.displayWeight, s.loggedUnit, s.reps])
  }
  const lines = rows.map((row) => row.map(csvCell).join(','))
  return new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv' })
}

/** Delete IndexedDB, localStorage, Cache Storage and unregister service workers. */
export async function wipeAllData(): Promise<void> {
  // Each step is independent so one failing API never blocks the rest.
  const steps: (() => Promise<unknown> | unknown)[] = [
    async () => {
      db.close()
      await db.delete({ disableAutoOpen: false })
    },
    () => globalThis.localStorage?.clear(),
    async () => {
      const keys = (await globalThis.caches?.keys()) ?? []
      await Promise.all(keys.map((k) => caches.delete(k)))
    },
    async () => {
      const regs = (await navigator.serviceWorker?.getRegistrations()) ?? []
      await Promise.all(regs.map((r) => r.unregister()))
    },
  ]
  let failure: unknown
  for (const step of steps) {
    try {
      await step()
    } catch (e) {
      failure ??= e // keep wiping the remaining stores, report afterwards
    }
  }
  if (failure) throw failure
}

/** How many progress photos are stored, so the backup screens can say photos are not in the file. 0 when storage is blocked. */
export const countProgressPhotos = () => db.progressPhotos.count().catch(() => 0)

/** Sets completed at or after `iso`, for this week's working-set counts. */
export async function listLoggedSetsSince(iso: string): Promise<LoggedSet[]> {
  // shortcut: scans the table because completedAt has no index of its own; add one when a log holds years of sets.
  return db.loggedSets.filter((s) => s.completedAt >= iso).toArray()
}
