import type { CoachChoice } from '../db/settings'
import { COACH_NAMES, coachAssetFor, type CoachAsset } from './coach'
import { dayIndex, weekStart } from './week'

// Coach helpers used only by lazy screens (Settings, Coach sheet, Onboarding). Kept out of lib/coach.ts, which the
// startup bundle needs for CoachFigure and the daily check-in gate, so none of this ships in the entry chunk.

export const COACH_CHOICE_OPTIONS: readonly [CoachChoice, string][] = [
  ['female', 'Tess'],
  ['both', 'Both'],
  ['male', 'Theo'],
]

/** Onboarding intro. `firstName` is already cleaned by the caller. */
export function coachIntroLine(choice: CoachChoice, firstName: string): string {
  const intro =
    choice === 'both'
      ? `I'm ${COACH_NAMES.male}, this is ${COACH_NAMES.female}. We take turns coaching you.`
      : `I'm ${COACH_NAMES[choice]}. I'll be coaching you.`
  return firstName ? `Good to meet you, ${firstName}. ${intro}` : intro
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
