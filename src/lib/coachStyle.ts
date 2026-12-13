import type { Settings } from '../db/settings'

export type CoachStyle = 'explain' | 'encouraging' | 'straight'

export const COACH_STYLE_OPTIONS: readonly [CoachStyle, string][] = [
  ['explain', 'Explain why'],
  ['encouraging', 'Encouraging'],
  ['straight', 'Straight'],
]

const VALID_STYLES: ReadonlySet<string> = new Set<CoachStyle>(['explain', 'encouraging', 'straight'])

/** Sanitize a persisted or imported coaching style. Returns undefined when missing or unrecognized. */
export function cleanCoachStyle(raw: unknown): CoachStyle | undefined {
  return typeof raw === 'string' && VALID_STYLES.has(raw) ? (raw as CoachStyle) : undefined
}

/** Default coaching style derived from onboarding experience when the lifter has not chosen one explicitly. */
export function defaultCoachStyleForExperience(experience?: string | null): CoachStyle {
  if (experience === 'experienced') return 'straight'
  if (experience === 'some') return 'encouraging'
  return 'explain'
}

/** Resolve the active coaching style from settings, falling back cleanly to onboarding experience. */
export function resolveCoachStyle(
  settings?: Pick<Settings, 'coachStyle' | 'onboardingProfile'>,
): CoachStyle {
  const explicit = cleanCoachStyle(settings?.coachStyle)
  if (explicit) return explicit
  const profile = settings?.onboardingProfile as { experience?: string; tuning?: { beginner?: boolean } } | null | undefined
  if (profile?.experience) return defaultCoachStyleForExperience(profile.experience)
  if (profile?.tuning?.beginner) return 'explain'
  return defaultCoachStyleForExperience(null)
}

const STYLE_LABELS: Record<CoachStyle, string> = {
  explain: 'Explain why',
  encouraging: 'Encouraging',
  straight: 'Straight',
}

export function coachStyleLabel(style: CoachStyle): string {
  return STYLE_LABELS[style]
}

export function nextCoachStyle(style: CoachStyle): CoachStyle {
  if (style === 'explain') return 'encouraging'
  if (style === 'encouraging') return 'straight'
  return 'explain'
}
