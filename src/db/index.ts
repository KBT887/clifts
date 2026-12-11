// Data-layer contract for Milestone 1. UI code imports ONLY from 'src/db'.
// shortcut: in-memory stub so the UI branch runs before the Dexie branch lands; feature/m1-data replaces every body below.

export type UnitSystem = 'lb' | 'kg'
export type ThemePref = 'dark' | 'light' | 'system'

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
  onboardingProfile: { daysPerWeek: number; focus: string; equipment: string[] } | null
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
  onboardingProfile: null,
}

let memory: Settings = { ...DEFAULT_SETTINGS }

/** Read all settings, filled with defaults for missing keys. */
export async function getSettings(): Promise<Settings> {
  return { ...memory }
}

/** Merge a partial update into settings and persist it. Returns the new settings. */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  memory = { ...memory, ...patch }
  return { ...memory }
}

/** Ask the browser to keep IndexedDB from eviction. Resolves true when granted. */
export async function requestPersistence(): Promise<boolean> {
  return false
}

/** Full backup of every table as a JSON file (application/json). */
export async function exportBackupJson(): Promise<Blob> {
  return new Blob([JSON.stringify({ app: 'casper-fitness', schemaVersion: 1, exportedAt: new Date().toISOString(), tables: { settings: [memory] } })], { type: 'application/json' })
}

/** Replace all data with a backup file, atomically. Rejects with a readable Error on a bad file. */
export async function importBackupJson(_file: Blob): Promise<void> {
  throw new Error('Import is not available yet')
}

/** Every logged set as CSV (text/csv). */
export async function exportCsv(): Promise<Blob> {
  return new Blob(['date,exercise,set,type,weight,unit,reps\n'], { type: 'text/csv' })
}

/** Delete IndexedDB, localStorage, Cache Storage and unregister service workers. */
export async function wipeAllData(): Promise<void> {
  memory = { ...DEFAULT_SETTINGS }
}
