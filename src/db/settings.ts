import { db } from './schema'
import type { ScheduleTuning } from '../lib/matcher'
import type { NudgePref } from '../lib/nudgeContract'
import type { NudgeRecord } from '../lib/nudges'
import { cleanCoachStyle, type CoachStyle } from '../lib/coachStyle'
import { cleanBodyFigure, cleanNudgePref, cleanUnitSystem } from '../lib/bodyFigure'
import { cleanHeightCm, cleanHeightUnit, type HeightUnit } from '../lib/height'
import { cleanProgressionRules, type ProgressionRule } from '../lib/progressionRules'
import { cleanTrainingBlock, type BlockLength, type TrainingBlock } from '../lib/trainingBlock'

import type { StoredExistingRoutine } from '../lib/splitFineTune'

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
    existingRoutine?: StoredExistingRoutine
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
  /** Opt-in Web Push alert when the rest timer finishes while the phone is locked or in another app. */
  restPushEnabled?: boolean // missing means false
  /** Anonymous aggregate daily user count so the developer can plan server capacity. Missing means true. */
  anonymousCountEnabled?: boolean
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
  restPushEnabled: false,
  anonymousCountEnabled: true,
  hiddenSwapLifts: [], // listed so updateSettings accepts the key
  progressionRules: {}, // listed so updateSettings accepts the key
  heightCm: null, // listed so updateSettings accepts the key
  heightUnit: undefined, // listed so updateSettings accepts the key
  trainingBlock: null, // listed so updateSettings accepts the key
}

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]

/** Read all settings, filled with defaults for missing keys. */
export async function getSettings(): Promise<Settings> {
  const rows = await db.settings.toArray()
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const r of rows) if (SETTING_KEYS.includes(r.key as keyof Settings)) out[r.key] = r.value
  out.bodyFigure = cleanBodyFigure(out.bodyFigure)
  out.unitSystem = cleanUnitSystem(out.unitSystem)
  out.nudgePref = cleanNudgePref(out.nudgePref)
  out.progressionRules = cleanProgressionRules(out.progressionRules)
  out.coachStyle = cleanCoachStyle(out.coachStyle)
  out.heightCm = cleanHeightCm(out.heightCm)
  out.heightUnit = cleanHeightUnit(out.heightUnit)
  out.trainingBlock = cleanTrainingBlock(out.trainingBlock)
  out.restPushEnabled = out.restPushEnabled === true
  out.anonymousCountEnabled = out.anonymousCountEnabled !== false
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
              : key === 'bodyFigure'
                ? cleanBodyFigure(raw)
                : key === 'unitSystem'
                  ? cleanUnitSystem(raw)
                  : key === 'nudgePref'
                    ? cleanNudgePref(raw)
                    : key === 'restPushEnabled'
                      ? raw === true
                      : key === 'anonymousCountEnabled'
                        ? raw !== false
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
