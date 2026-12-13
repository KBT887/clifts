/**
 * A local "will they come back?" score, the number Duolingo calls churn.
 *
 * Everything is computed on the device from the workout log alone. No location, no Wi-Fi,
 * no device fingerprint, no analytics: the app is offline and stays that way.
 */

export type MomentumBand = 'strong' | 'steady' | 'slipping' | 'dormant'

export interface RetentionSignals {
  /** Whole local days since the last finished workout; null when there is none. */
  gapDays: number | null
  /** Whole local days since the first finished workout; null when there is none. */
  tenureDays: number | null
  /** Finished workouts in the last 28 days. */
  sessionsLast28: number
  weeklyTarget: number
  thisWeek: number
  streakWeeks: number
  plannedToday: boolean
  activeSession: boolean
  /** Notes shown, then neither acted on nor followed by a workout. */
  ignoresInARow: number
  /** Notes shown in the last 7 days, so a heavy run of them counts against a further one. */
  nudgesLast7: number
  workoutsTotal: number
}

export interface SignalInput {
  now: Date
  /** Local ISO timestamps of finished workouts, any order. */
  workouts: readonly string[]
  /** Weekday indices (0 = Monday ... 6 = Sunday) with a planned session. */
  plannedDays: readonly number[]
  weeklyTarget: number
  thisWeek: number
  streakWeeks: number
  activeSession: boolean
  ignoresInARow: number
  nudgesLast7: number
}

const DAY_MS = 86_400_000

/**
 * Whole calendar days from `from` to `to`, compared at local midnight so a DST change
 * never shifts the answer. Negative when `to` is earlier.
 */
export function daysBetween(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((b.getTime() - a.getTime()) / DAY_MS)
}

/** Same local calendar day, which is what "today" means to the person holding the phone. */
export const sameLocalDay = (iso: string | Date, now: Date): boolean => {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

/** Local YYYY-MM-DD, the key for "already today". */
export const localDayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function retentionSignals(input: SignalInput): RetentionSignals {
  const nowMs = input.now.getTime()
  const times = input.workouts.map((iso) => new Date(iso).getTime()).filter((t) => Number.isFinite(t) && t <= nowMs)
  const last = times.length ? Math.max(...times) : null
  const first = times.length ? Math.min(...times) : null
  return {
    gapDays: last === null ? null : Math.max(0, daysBetween(new Date(last), input.now)),
    tenureDays: first === null ? null : Math.max(0, daysBetween(new Date(first), input.now)),
    sessionsLast28: times.filter((t) => t >= nowMs - 28 * DAY_MS).length,
    weeklyTarget: Math.max(1, input.weeklyTarget),
    thisWeek: Math.max(0, input.thisWeek),
    streakWeeks: Math.max(0, input.streakWeeks),
    plannedToday: input.plannedDays.includes(((input.now.getDay() + 6) % 7)),
    activeSession: input.activeSession,
    ignoresInARow: Math.max(0, Math.min(5, input.ignoresInARow)),
    nudgesLast7: Math.max(0, input.nudgesLast7),
    workoutsTotal: times.length,
  }
}

/**
 * The number, as odds the person trains again in the next two days.
 * Weights are plain and readable on purpose: each one is a habit signal Duolingo also uses,
 * minus the ones that need permissions (Wi-Fi, silent mode, crashes).
 */
export function momentumScore(s: RetentionSignals): number {
  let logit = 0

  // Time since the last workout. This is the strongest single signal, as it is for real churn models.
  const gap = s.gapDays
  if (gap === null) logit += 0
  else if (gap <= 1) logit += 1.5
  else if (gap === 2) logit += 0.7
  else if (gap === 3) logit += 0
  else if (gap <= 5) logit -= 0.9
  else if (gap <= 9) logit -= 1.6
  else if (gap <= 20) logit -= 2.2
  else logit -= 2.6

  // A planned session today means the chance to act is right here.
  if (s.plannedToday) logit += 0.6

  // Recent follow-through against their own plan, not against an ideal.
  const rate = Math.min(1.2, s.sessionsLast28 / (4 * s.weeklyTarget))
  logit += (rate - 0.6) * 1.5

  // A streak is habit strength: the longer it runs, the less likely it simply stops.
  logit += Math.min(8, s.streakWeeks) * 0.12

  // Newer users are more fragile than settled ones.
  if (s.tenureDays !== null) logit += Math.min(60, s.tenureDays) / 60 * 0.3

  // Notes that were ignored lower the odds a further note lands, so they also lower the case for sending one.
  logit -= s.ignoresInARow * 0.35
  logit -= Math.max(0, s.nudgesLast7 - 2) * 0.12

  // A workout already underway is the strongest sign of all.
  if (s.activeSession) logit += 0.9

  const p = 1 / (1 + Math.exp(-logit))
  return Math.round(p * 100)
}

export function momentumBand(score: number): MomentumBand {
  if (score >= 72) return 'strong'
  if (score >= 46) return 'steady'
  if (score >= 26) return 'slipping'
  return 'dormant'
}

export interface Momentum {
  score: number
  band: MomentumBand
  signals: RetentionSignals
}

export const momentum = (input: SignalInput): Momentum => {
  const signals = retentionSignals(input)
  const score = momentumScore(signals)
  return { score, band: momentumBand(score), signals }
}

/** Plain-language status, for Settings. Never a percentage: a number invites arguing with it. */
export function momentumNote(m: Momentum): string {
  const gap = m.signals.gapDays
  if (m.signals.workoutsTotal === 0) return 'No workouts logged yet, so the app is only guessing.'
  switch (m.band) {
    case 'strong':
      return gap === 0 ? 'You trained today. That is a strong rhythm.' : 'You are in a strong rhythm. Notes stay out of the way.'
    case 'steady':
      return 'You are holding a steady rhythm. The app only speaks up when it matters.'
    case 'slipping':
      return gap === null ? 'A little drift from your plan. Nothing dramatic.' : `${gap} days since your last workout. A short session is enough to restart.`
    case 'dormant':
      return gap === null ? 'Quiet lately. The app backs off rather than piling on.' : `${gap} days off. The app is backing off, not piling on.`
  }
}
