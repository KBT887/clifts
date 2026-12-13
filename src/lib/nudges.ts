/**
 * The quiet part of the retention idea: whether to say anything today, what to say,
 * and how to learn which kind of note actually gets this person moving.
 *
 * Rules live here as plain data so the Settings copy, the tests and the decision can never drift apart.
 */
import type { Exercise } from '../db/schema'
import { liftSeries, type SetRow } from './analytics'
import { inQuietHours, NUDGE_CONTRACT, type NudgePref } from './nudgeContract'
import { momentumScore, sameLocalDay, type RetentionSignals } from './momentum'
import type { Unit } from './units'

export type NudgeTopic = 'plan' | 'streak' | 'comeback' | 'progress' | 'milestone'

export const ALL_TOPICS: readonly NudgeTopic[] = ['plan', 'streak', 'comeback', 'progress', 'milestone']

/** How a note ended. `shown` is the only open state; settleLog closes it the next day. */
export type NudgeAction = 'shown' | 'opened' | 'dismissed' | 'ignored' | 'worked'

export interface NudgeRecord {
  id: string
  topic: NudgeTopic
  shownAt: string
  action: NudgeAction
  /** When the opt-in notifications copy of this note was delivered, if it was. */
  notifiedAt?: string | null
}

export type { NudgePref }

/** Shows and wins per topic. Derived from the log, so there is nothing extra to store or restore. */
export type NudgeArms = Partial<Record<NudgeTopic, { shows: number; wins: number }>>

export interface PrFact {
  lift: string
  gain: number
  unit: Unit
}

export interface NudgeFacts {
  /** The routine planned for today, if any. */
  routineName: string | null
  liftCount: number
  minutes: number
  weeklyTarget: number
  thisWeek: number
  streakWeeks: number
  workoutCount: number
  gapDays: number | null
  /** A lift whose best estimate rose in the last two weeks. */
  pr: PrFact | null
}

export interface Nudge {
  id: string
  topic: NudgeTopic
  /** Small label above the title, so the note never pretends to be an order. */
  label: string
  title: string
  body: string
  cta: string
  /** Short line for the opt-in notification. */
  notify: string
  day: string
}

export type QuietReason =
  | 'off'
  | 'in-progress'
  | 'already-trained'
  | 'one-a-day'
  | 'pause'
  | 'quiet-hours'
  | 'weekly-cap'
  | 'no-history'
  | 'strong'
  | 'no-reason'

export interface NudgeInput {
  now: Date
  signals: RetentionSignals
  facts: NudgeFacts
  pref: NudgePref
  log: readonly NudgeRecord[]
  quietUntil: string | null
  /** Local ISO of the last finished workout, for the "already trained today" gate. */
  lastWorkoutAt: string | null
  /** Optional first name, used sparingly. */
  name?: string
}

export interface NudgeDecision {
  nudge: Nudge | null
  quiet: QuietReason | null
}

export { NUDGE_CONTRACT }

export const TOPIC_LABEL: Record<NudgeTopic, string> = {
  plan: "Today's plan",
  streak: 'Your streak',
  comeback: 'Welcome back',
  progress: 'Your progress',
  milestone: 'Milestone',
}

const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

/** Notes shown in the last `days` days, oldest first. */
export function nudgesInLastDays(log: readonly NudgeRecord[], days: number, now: Date): NudgeRecord[] {
  const from = now.getTime() - days * DAY_MS
  return log.filter((r) => {
    const t = new Date(r.shownAt).getTime()
    return Number.isFinite(t) && t >= from && t <= now.getTime()
  })
}

/** Trailing run of notes that ended in nothing: dismissed by hand or never touched. */
export function ignoresInARow(log: readonly NudgeRecord[]): number {
  let count = 0
  for (let i = log.length - 1; i >= 0; i--) {
    const a = log[i].action
    if (a === 'ignored' || a === 'dismissed') count++
    else if (a === 'opened' || a === 'worked') break
  }
  return count
}

/**
 * Closes yesterday's open notes with what actually happened: a workout after the note means it
 * worked (neutral, so it neither rewards nor punishes the topic), otherwise it was ignored.
 */
export function settleLog(
  log: readonly NudgeRecord[],
  workouts: readonly string[],
  now: Date,
): { log: NudgeRecord[]; changed: boolean } {
  const starts = workouts.map((iso) => new Date(iso).getTime()).filter(Number.isFinite)
  let changed = false
  const next = log.map((r) => {
    if (r.action !== 'shown') return r
    const shown = new Date(r.shownAt).getTime()
    if (!Number.isFinite(shown) || now.getTime() - shown < NUDGE_CONTRACT.settleHours * HOUR_MS) return r
    changed = true
    const worked = starts.some((t) => t >= shown)
    return { ...r, action: (worked ? 'worked' : 'ignored') as NudgeAction }
  })
  return { log: next, changed }
}

/** Shows and wins per topic, from the whole settled log. */
export function armsFromLog(log: readonly NudgeRecord[]): NudgeArms {
  const arms: NudgeArms = {}
  for (const r of log) {
    const arm = (arms[r.topic] ??= { shows: 0, wins: 0 })
    if (r.action !== 'shown') arm.shows++
    if (r.action === 'opened') arm.wins++
  }
  return arms
}

/**
 * Upper confidence bound per topic: unseen topics are tried, a topic that has been ignored
 * loses ground. Deterministic on purpose, so the same log always picks the same note.
 */
export function topicScores(log: readonly NudgeRecord[]): Record<NudgeTopic, number> {
  const arms = armsFromLog(log)
  const totalShows = ALL_TOPICS.reduce((sum, t) => sum + (arms[t]?.shows ?? 0), 0)
  const scores = {} as Record<NudgeTopic, number>
  for (const topic of ALL_TOPICS) {
    const arm = arms[topic] ?? { shows: 0, wins: 0 }
    // A topic never tried gets the optimistic end of the range, so it is tested instead of buried.
    const mean = (arm.wins + 1) / (arm.shows + 2)
    const bonus = Math.sqrt((2 * Math.log(totalShows + 1)) / (arm.shows + 1))
    scores[topic] = mean + bonus
  }
  return scores
}

/** The topic that has earned the most opens, once it has had a fair chance. Used for the Settings line. */
export function learnedTopic(log: readonly NudgeRecord[]): NudgeTopic | null {
  const arms = armsFromLog(log)
  let best: { topic: NudgeTopic; rate: number } | null = null
  for (const [topic, arm] of Object.entries(arms) as [NudgeTopic, { shows: number; wins: number }][]) {
    if (arm.shows < 2) continue
    const rate = arm.wins / arm.shows
    if (rate >= 0.5 && (!best || rate > best.rate)) best = { topic, rate }
  }
  return best?.topic ?? null
}

/** Round numbers only. A note about workout 7 is noise; workout 10 is a moment. */
const WORKOUT_MILESTONES = [5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 365]
const STREAK_MILESTONES = [2, 4, 8, 12, 26, 52]
export const isMilestone = (n: number, kind: 'workouts' | 'weeks'): boolean =>
  (kind === 'workouts' ? WORKOUT_MILESTONES : STREAK_MILESTONES).includes(n)

interface Idea {
  topic: NudgeTopic
  /** Contextual prior: how well this kind of note fits today, before anything has been learned. */
  weight: number
}

/** Only notes that are true today are candidates. No note invents a reason to exist. */
export function ideas(facts: NudgeFacts, signals: RetentionSignals): Idea[] {
  const out: Idea[] = []
  const weekShort = facts.thisWeek < facts.weeklyTarget
  if (facts.routineName && weekShort) out.push({ topic: 'plan', weight: 1.25 })
  if (signals.streakWeeks >= 1 && weekShort && signals.plannedToday) out.push({ topic: 'streak', weight: 1.5 })
  if (signals.gapDays !== null && signals.gapDays >= 4) out.push({ topic: 'comeback', weight: signals.gapDays >= 10 ? 1.6 : 1.3 })
  if (facts.pr) out.push({ topic: 'progress', weight: 1.1 })
  const nextWorkout = facts.workoutCount + 1
  const nextStreak = facts.streakWeeks + 1
  if (isMilestone(nextWorkout, 'workouts')) out.push({ topic: 'milestone', weight: 1.4 })
  else if (weekShort && isMilestone(nextStreak, 'weeks')) out.push({ topic: 'milestone', weight: 1.4 })
  return out
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const greeting = (name: string | undefined) => (name ? `${name}, ` : '')

/** Card copy. One sentence of fact, one nudge, no pressure and no exclamation marks. */
export function composeNudge(topic: NudgeTopic, facts: NudgeFacts, signals: RetentionSignals, name?: string): Omit<Nudge, 'id' | 'day'> {
  const who = greeting(name)
  switch (topic) {
    case 'plan': {
      const lifts = facts.liftCount > 0 ? `${plural(facts.liftCount, 'lift')}` : 'Your session'
      const time = facts.minutes > 0 ? `, about ${facts.minutes} min` : ''
      return {
        topic,
        label: TOPIC_LABEL.plan,
        title: `${facts.routineName ?? 'Your session'} is on today`,
        body: `${lifts}${time}. That is the whole ask today.`,
        cta: 'Start',
        notify: `${facts.routineName ?? 'Your session'} is on today. ${lifts}${time}.`,
      }
    }
    case 'streak': {
      const left = Math.max(1, facts.weeklyTarget - facts.thisWeek)
      const weeks = facts.streakWeeks
      return {
        topic,
        label: TOPIC_LABEL.streak,
        title: weeks > 0 ? `${plural(weeks, 'week')} in a row` : 'Keep the week alive',
        body: `You are ${facts.thisWeek} of ${facts.weeklyTarget} this week. ${plural(left, 'session')} and the run holds.`,
        cta: 'Start',
        notify: `${plural(left, 'session')} this week keeps your ${plural(weeks, 'week')} streak.`,
      }
    }
    case 'comeback': {
      const gap = signals.gapDays ?? 0
      return {
        topic,
        label: TOPIC_LABEL.comeback,
        title: who ? `${who}pick it back up` : 'Pick it back up',
        body: gap >= 10 ? `${gap} days off. Start with two lifts and leave. Coming back matters more than the volume.` : `${gap} days since the last one. A short session is enough to restart.`,
        cta: 'Start',
        notify: `${gap} days off. A short session is enough to restart.`,
      }
    }
    case 'progress': {
      const pr = facts.pr
      const gain = pr ? `${pr.gain > 0 ? '+' : ''}${pr.gain} ${pr.unit}` : ''
      return {
        topic,
        label: TOPIC_LABEL.progress,
        title: pr ? `${pr.lift} is up ${gain}` : 'Your numbers are moving',
        body: 'That came from showing up, not from luck. One session keeps it going.',
        cta: 'Start',
        notify: pr ? `${pr.lift} is up ${gain}. One session keeps it going.` : 'Your numbers are moving. One session keeps it going.',
      }
    }
    case 'milestone': {
      const workouts = facts.workoutCount + 1
      const streak = facts.streakWeeks + 1
      const byWorkout = isMilestone(workouts, 'workouts')
      return {
        topic,
        label: TOPIC_LABEL.milestone,
        title: byWorkout ? `Workout ${workouts}, if you want it` : `${plural(streak, 'week')} in a row`,
        body: byWorkout ? `${who ? `${who}that is` : 'That is'} ${plural(facts.workoutCount, 'session')} of showing up. This one would be a round number.` : 'One more session this week and the run goes round the number.',
        cta: 'Start',
        notify: byWorkout ? `Workout ${workouts} would be a round number.` : `One session makes it ${plural(streak, 'week')} in a row.`,
      }
    }
  }
}

/**
 * The one decision the app makes each day: stay quiet, or leave one note.
 * Order of the gates is the promise: nothing during a workout, nothing after one,
 * one a day, none at night, none when the person clearly needs no help.
 */
export function decideNudge(input: NudgeInput): NudgeDecision {
  const { now, signals, facts, pref, log } = input
  const quiet = (reason: QuietReason): NudgeDecision => ({ nudge: null, quiet: reason })

  if (pref === 'off') return quiet('off')
  if (signals.activeSession) return quiet('in-progress')
  if (input.lastWorkoutAt && sameLocalDay(input.lastWorkoutAt, now)) return quiet('already-trained')
  if (log.some((r) => sameLocalDay(r.shownAt, now))) return quiet('one-a-day')
  if (input.quietUntil && new Date(input.quietUntil).getTime() > now.getTime()) return quiet('pause')
  if (inQuietHours(now)) return quiet('quiet-hours')

  const ignores = ignoresInARow(log)
  const cap = Math.max(1, NUDGE_CONTRACT.weeklyCap[pref] - (ignores >= NUDGE_CONTRACT.backoffAfterIgnores ? 1 : 0))
  if (nudgesInLastDays(log, 7, now).length >= cap) return quiet('weekly-cap')
  if (signals.workoutsTotal === 0 && !facts.routineName) return quiet('no-history')

  const candidates = ideas(facts, signals)
  if (candidates.length === 0) return quiet('no-reason')

  // A note that only celebrates a count is worth sending to someone already in rhythm; nothing else is.
  if (momentumScore(signals) >= NUDGE_CONTRACT.strongScore && !candidates.some((c) => c.topic === 'milestone')) return quiet('strong')

  const lastTopic = [...log].reverse().find((r) => r.topic)?.topic
  const learned = topicScores(log)
  let best: { topic: NudgeTopic; value: number } | null = null
  for (const idea of candidates) {
    // The contextual fit sets the ranking; what this person has responded to can move it either way.
    const value = idea.weight * (1 + 0.5 * learned[idea.topic])
    const penalty = candidates.length > 1 && idea.topic === lastTopic ? 0.85 : 1
    const final = value * penalty
    if (!best || final > best.value) best = { topic: idea.topic, value: final }
  }
  if (!best) return quiet('no-reason')

  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const copy = composeNudge(best.topic, facts, signals, input.name)
  return {
    nudge: { ...copy, id: `nudge-${day}-${best.topic}`, day },
    quiet: null,
  }
}

/**
 * The biggest real gain in a lift's best estimate over the last `windowDays`, against the weeks before.
 * Returns null when nothing rose, so the progress note only ever states something the log proves.
 */
export function progressGain(
  sets: readonly (SetRow & { exerciseId: string })[],
  lifts: ReadonlyMap<string, Pick<Exercise, 'name' | 'loadMode'>>,
  unit: Unit,
  now: Date,
  windowDays = 14,
): PrFact | null {
  const nowMs = now.getTime()
  const from = nowMs - 3 * windowDays * DAY_MS
  const split = nowMs - windowDays * DAY_MS
  const byLift = new Map<string, SetRow[]>()
  for (const s of sets) {
    const t = new Date(s.completedAt).getTime()
    if (!Number.isFinite(t) || t < from || t > nowMs) continue
    const rows = byLift.get(s.exerciseId)
    if (rows) rows.push(s)
    else byLift.set(s.exerciseId, [s])
  }
  let best: { pr: PrFact; rate: number } | null = null
  for (const [id, rows] of byLift) {
    const lift = lifts.get(id)
    if (!lift || lift.loadMode !== 'external') continue
    const series = liftSeries(rows, lift, unit)
    const recent = series.filter((p) => p.t >= split)
    const prior = series.filter((p) => p.t < split)
    if (!recent.length || !prior.length) continue
    const nowBest = Math.max(...recent.map((p) => p.value))
    const before = Math.max(...prior.map((p) => p.value))
    const gain = Math.round((nowBest - before) * 10) / 10
    const rate = before > 0 ? gain / before : 0
    if (gain <= 0 || rate < 0.02) continue
    if (!best || rate > best.rate) best = { pr: { lift: lift.name, gain, unit }, rate }
  }
  return best?.pr ?? null
}

/** The promise, in one line, built from the numbers the decision actually uses. */
export const rulesLine = (): string =>
  `At most ${NUDGE_CONTRACT.weeklyCap.balanced} notes a week, never during a workout or on a day you already trained, and none between ${NUDGE_CONTRACT.quietStartHour}:00 and ${NUDGE_CONTRACT.quietEndHour}:00. Ignore ${NUDGE_CONTRACT.pauseAfterIgnores} in a row and it goes quiet for ${NUDGE_CONTRACT.pauseDays} days.`

/** Why it is quiet, in words for Settings. */
export const QUIET_COPY: Record<QuietReason, string> = {
  off: 'Notes are off.',
  'in-progress': 'A workout is already open.',
  'already-trained': 'You trained today, so the rest is silence.',
  'one-a-day': 'You have had your one note today.',
  pause: 'The app is in a quiet spell after a few notes went unanswered.',
  'quiet-hours': 'It is quiet hours. Notes wait until morning.',
  'weekly-cap': 'This week has had its notes. The next one waits.',
  'no-history': 'No workouts logged yet, so there is nothing to speak to.',
  strong: 'You are in a strong rhythm. Nothing needs saying.',
  'no-reason': 'No note would tell you anything true today.',
}
