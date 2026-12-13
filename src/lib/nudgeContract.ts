/** The promise, as data. Kept free of imports so the Today screen can read it without loading the note engine. */

export type NudgePref = 'off' | 'quiet' | 'balanced'

export const NUDGE_CONTRACT = {
  /** A note may appear between these local hours only. */
  quietStartHour: 21,
  quietEndHour: 7,
  /** Notes per rolling seven days, by preference. Backing off after two ignored notes drops it to one. */
  weeklyCap: { balanced: 2, quiet: 1, off: 0 } as const satisfies Record<NudgePref, number>,
  /** Above this score the person needs nothing, so only a milestone is worth a note. */
  strongScore: 72,
  /** This many ignored notes in a row pauses the app. */
  pauseAfterIgnores: 3,
  pauseDays: 10,
  /** This many ignored notes in a row halves the weekly cap. */
  backoffAfterIgnores: 2,
  /** A shown note older than this is settled as worked or ignored. */
  settleHours: 18,
} as const

/** Local hours only: the phone's clock, never a timezone from a server. */
export const inQuietHours = (now: Date): boolean => {
  const h = now.getHours()
  return h >= NUDGE_CONTRACT.quietStartHour || h < NUDGE_CONTRACT.quietEndHour
}
