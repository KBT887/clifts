import type { CoachChoice } from '../db/settings'
import { dayIndex, weekStart } from './week'

export {
  COACH_STYLE_OPTIONS,
  cleanCoachStyle,
  coachStyleLabel,
  defaultCoachStyleForExperience,
  nextCoachStyle,
  resolveCoachStyle,
  type CoachStyle,
} from './coachStyle'
export {
  COACH_DISCLOSURE,
  coachLiftBriefing,
  coachPreviewLine,
  coachRestDayBriefing,
  type CoachBriefingBeat,
  type CoachLiftBriefing,
} from './coachVoice'

export type CoachSex = 'male' | 'female'
export type CoachPose = 'kit' | 'ready' | 'pr' | 'rest' | 'form'
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night'

export const MALE_KIT_COUNT = 8
export const FEMALE_KIT_COUNT = 6
export const DAILY_COACH_STORAGE_KEY = 'clifts.lastCoachGreetingSlot'

const SLOT_KEY_RE = /^\d{4}-\d{2}-\d{2}:(morning|afternoon|evening|night)$/

/** Local calendar date key (`YYYY-MM-DD`) based on the device's current local timezone. */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Local time-of-day bucket derived directly from the user's device timezone (no GPS permission required). */
export function localTimeOfDay(date: Date = new Date()): TimeOfDay {
  const hour = date.getHours()
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  if (hour >= 17 && hour < 22) return 'evening'
  return 'night'
}

/** Composite local greeting slot (`YYYY-MM-DD:<period>`) used to gate per-launch and per-time-of-day check-ins. */
export function localGreetingSlot(date: Date = new Date()): string {
  return `${localDateKey(date)}:${localTimeOfDay(date)}`
}

export function readLastCoachGreetingSlot(storage?: Pick<Storage, 'getItem'> | null): string | null {
  try {
    const raw = (storage ?? globalThis.sessionStorage)?.getItem(DAILY_COACH_STORAGE_KEY)
    return typeof raw === 'string' && SLOT_KEY_RE.test(raw) ? raw : null
  } catch {
    return null
  }
}

export function writeLastCoachGreetingSlot(slot: string, storage?: Pick<Storage, 'setItem'> | null): void {
  if (!SLOT_KEY_RE.test(slot)) return
  try {
    ;(storage ?? globalThis.sessionStorage)?.setItem(DAILY_COACH_STORAGE_KEY, slot)
  } catch {
    // Blocked or unavailable storage should never crash boot or onboarding completion.
  }
}

export function clearLastCoachGreetingSlot(storage?: Pick<Storage, 'removeItem'> | null): void {
  try {
    ;(storage ?? globalThis.sessionStorage)?.removeItem(DAILY_COACH_STORAGE_KEY)
  } catch {
    // Blocked or unavailable storage should never crash boot.
  }
}

/**
 * True when an installed Home Screen PWA was cold-launched from its icon rather than reloaded in-place.
 * iOS standalone WebKit can persist sessionStorage (and URL hashes) across an App Switcher swipe-up
 * while still starting a fresh `navigate` load on relaunch.
 */
export function isStandaloneColdLaunch(standalone?: boolean, navType?: string | null): boolean {
  const isPwa =
    standalone ??
    (typeof window !== 'undefined' &&
      (Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true))
  if (!isPwa) return false
  const type =
    navType !== undefined
      ? navType
      : typeof performance !== 'undefined'
        ? (performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined)?.type
        : undefined
  return type !== 'reload' && type !== 'back_forward'
}

export interface DailyCoachGateInput {
  currentSlot: string
  lastGreetingSlot: string | null
  hasPlan: boolean
  showCoach: boolean
  firstOpen: boolean
  activeLoggedCount: number
  hasOverlayOrDeepLink: boolean
}

/**
 * Coach check-in gate: greets on every fresh app launch (sessionStorage clears on quit) and whenever the
 * user's local time-of-day window changes (morning -> afternoon -> evening -> night -> next day), while
 * staying out of the way of active workouts, deep links, onboarding, or same-slot refreshes.
 */
export function shouldShowDailyCoachCheckin(input: DailyCoachGateInput): boolean {
  if (!input.showCoach || input.firstOpen || !input.hasPlan) return false
  if (input.activeLoggedCount > 0 || input.hasOverlayOrDeepLink) return false
  return input.lastGreetingSlot !== input.currentSlot
}

/** Play the C' Lifts logo-to-greeting launch blend on a fresh app start (sessionStorage cleared on quit). */
export function shouldPlayLaunchLogo(isFreshBoot: boolean, lastGreetingSlot: string | null): boolean {
  return isFreshBoot && lastGreetingSlot === null
}

export const COACH_CHOICE_OPTIONS: readonly [CoachChoice, string][] = [
  ['female', 'Tess'],
  ['both', 'Both'],
  ['male', 'Theo'],
]

export const COACH_NAMES: Record<CoachSex, string> = { male: 'Theo', female: 'Tess' }

/** Onboarding intro. `firstName` is already cleaned by the caller. */
export function coachIntroLine(choice: CoachChoice, firstName: string): string {
  const intro =
    choice === 'both'
      ? `I'm ${COACH_NAMES.male}, this is ${COACH_NAMES.female}. We take turns coaching you.`
      : `I'm ${COACH_NAMES[choice]}. I'll be coaching you.`
  return firstName ? `Good to meet you, ${firstName}. ${intro}` : intro
}

export interface CoachAsset {
  assetId: string
  sex: CoachSex
  pose: CoachPose
  /** 1-based kit index (1..8 for male, 1..6 for female) for today's kit of the day. */
  kitNumber: number
  /** Public WebP path when redrawn coach art is present in public/coach/, else null (renders studio fallback). */
  artUrl: string | null
}

/** Stable integer day counter from local calendar Y/M/D so timezone offsets never flip today's kit mid-day. */
export function localDayNumber(date: Date = new Date()): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

/** Resolve which coach stands on screen today. "both" alternates cleanly day by day. */
export function pickCoachForDate(choice: CoachChoice = 'both', date: Date = new Date()): CoachSex {
  if (choice === 'male' || choice === 'female') return choice
  return Math.abs(localDayNumber(date)) % 2 === 0 ? 'male' : 'female'
}

/**
 * Deterministic 1-based kit number for the day.
 * Every kit in the active coach's wardrobe is used once before any repeat (8 male, 6 female).
 * Under "both", each coach steps sequentially on its own days so no kit is skipped.
 */
export function pickKitNumberForDate(sex: CoachSex, choice: CoachChoice = 'both', date: Date = new Date()): number {
  const day = localDayNumber(date)
  const step = choice === 'both' ? Math.floor(day / 2) : day
  const total = sex === 'male' ? MALE_KIT_COUNT : FEMALE_KIT_COUNT
  const mod = ((step % total) + total) % total
  return mod + 1
}

/** Check whether the redrawn WebP asset exists in the current build (auto-discovered from public/coach/*.webp). */
export function coachArtUrl(assetId: string, available?: readonly string[]): string | null {
  const list = available ?? (typeof __COACH_ART__ !== 'undefined' ? __COACH_ART__ : [])
  return list.includes(assetId) ? `/coach/${assetId}.webp` : null
}

/** Resolve today's asset ID and WebP URL (when ready) for a given placement pose. */
export function coachAssetFor(
  choice: CoachChoice = 'both',
  pose: CoachPose = 'kit',
  date: Date = new Date(),
  available?: readonly string[],
): CoachAsset {
  const sex = pickCoachForDate(choice, date)
  const kitNumber = pickKitNumberForDate(sex, choice, date)
  const prefix = sex === 'male' ? 'm' : 'f'
  const assetId = pose === 'kit' ? `${prefix}-kit${kitNumber}` : `${prefix}-${pose}`
  return {
    assetId,
    sex,
    pose,
    kitNumber,
    artUrl: coachArtUrl(assetId, available),
  }
}

export interface WeekCoachDay {
  dayIndex: number
  label: string
  isToday: boolean
  asset: CoachAsset
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/** Mon–Sun daily kit strip for the current week, matching WeekStrip's Monday-first order. */
export function weekCoachSchedule(
  choice: CoachChoice = 'both',
  now: Date = new Date(),
  available?: readonly string[],
): WeekCoachDay[] {
  const monday = weekStart(now)
  const todayIdx = dayIndex(now)
  return SHORT_DAYS.map((label, idx) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx)
    return {
      dayIndex: idx,
      label,
      isToday: idx === todayIdx,
      asset: coachAssetFor(choice, 'kit', d, available),
    }
  })
}
