import type { Exercise, LoggedSet, Routine } from '../db/schema'
import { epley } from './epley'
import { formatSetScore, isTimedLift } from './timed'
import { displayWeightIn, type Unit } from './units'
import { dayIndex, weekStart } from './week'

export { epley }

export type SetRow = Pick<LoggedSet, 'sessionId' | 'setType' | 'reps' | 'weightKg' | 'displayWeight' | 'loggedUnit' | 'completedAt'>

/** Working and failure sets are the ones that measure strength; warm-ups and drop sets do not. */
const counts = (s: SetRow) => (s.setType === 'working' || s.setType === 'failure') && s.reps >= 1
const round1 = (n: number) => Math.round(n * 10) / 10
const weightOf = (s: SetRow, unit: Unit) => displayWeightIn(s, unit)

export type LiftMetric = 'e1rm' | 'reps' | 'seconds'

/** Timed lifts chart hold duration in seconds; bodyweight lifts chart reps; external rep lifts chart e1RM. */
export const metricFor = (lift: Pick<Exercise, 'loadMode' | 'trackingMode'>): LiftMetric =>
  isTimedLift(lift) ? 'seconds' : lift.loadMode === 'external' ? 'e1rm' : 'reps'

/**
 * What the Progress chart plots. Adds two metrics to `LiftMetric`: `weight` (best load, for external lifts whose sets are all above
 * the 12 reps Epley allows) and `assistance` (assistance load on an assisted lift, where lower is better).
 */
export type ChartMetric = LiftMetric | 'weight' | 'assistance'

/** True when a smaller value is the improvement (less assistance). */
export const lowerIsBetter = (metric: ChartMetric): boolean => metric === 'assistance'

/**
 * The metric to chart for a lift given its sets. Differs from `metricFor` only where that one would hide progress:
 * assisted rep lifts chart the assistance load, and an external lift with counting sets but none within Epley's 1-12 reps charts its best weight.
 */
export function chartMetric(lift: Pick<Exercise, 'loadMode' | 'trackingMode'>, sets: readonly SetRow[] = []): ChartMetric {
  const base = metricFor(lift)
  if (base === 'seconds') return base
  if (lift.loadMode === 'assisted') return 'assistance'
  if (base === 'e1rm') {
    const counting = sets.filter(counts)
    if (counting.length > 0 && counting.every((s) => epley(weightOf(s, 'kg'), s.reps) === null && weightOf(s, 'kg') > 0)) return 'weight'
  }
  return base
}

export interface Point {
  t: number
  value: number
}

/** Best value per session, oldest first: e1RM in `unit`, longest hold in seconds, or most reps for bodyweight lifts. */
export function liftSeries(
  sets: readonly SetRow[],
  lift: Pick<Exercise, 'loadMode' | 'trackingMode'>,
  unit: Unit,
  metric: ChartMetric = metricFor(lift),
): Point[] {
  const best = new Map<string, Point>()
  const lower = lowerIsBetter(metric)
  for (const s of sets) {
    if (!counts(s)) continue
    const w = weightOf(s, unit)
    const value = metric === 'e1rm' ? epley(w, s.reps) : metric === 'weight' ? (w > 0 ? w : null) : metric === 'assistance' ? w : s.reps
    if (value === null) continue
    const t = new Date(s.completedAt).getTime()
    const cur = best.get(s.sessionId)
    best.set(s.sessionId, {
      t: Math.max(t, cur?.t ?? 0),
      value: cur === undefined ? value : lower ? Math.min(value, cur.value) : Math.max(value, cur.value),
    })
  }
  return [...best.values()].map((p) => ({ t: p.t, value: round1(p.value) })).sort((a, b) => a.t - b.t)
}

export type Range = '1M' | '3M' | '1Y' | 'All'
const RANGE_DAYS: Record<Range, number> = { '1M': 30, '3M': 91, '1Y': 365, All: Infinity }

/** Points from the last `range` before `now`, boundary included. */
export const inRange = (points: readonly Point[], range: Range, now: number): Point[] =>
  points.filter((p) => p.t >= now - RANGE_DAYS[range] * 86_400_000)

export interface Pr {
  label: string
  value: number
  suffix: string
  at: number
  detail: string
}

/** All-time bests, each dated by the first time it was reached. */
export function liftPrs(sets: readonly SetRow[], lift: Pick<Exercise, 'loadMode' | 'trackingMode'>, unit: Unit): Pr[] {
  const rows = sets.filter(counts).sort((a, b) => a.completedAt.localeCompare(b.completedAt))
  const prs: Pr[] = []
  const timed = isTimedLift(lift)
  // `better` is strict so a tie keeps the earlier date.
  const track = (label: string, suffix: string, score: (s: SetRow) => number | null, better: (a: number, b: number) => boolean) => {
    let top: { v: number; s: SetRow } | null = null
    for (const s of rows) {
      const v = score(s)
      if (v !== null && (!top || better(v, top.v))) top = { v, s }
    }
    if (top) {
      const detail = timed ? formatSetScore(weightOf(top.s, unit), unit, top.s.reps, true) : `${weightOf(top.s, unit)} ${unit} x ${top.s.reps}`
      prs.push({ label, value: round1(top.v), suffix, at: new Date(top.s.completedAt).getTime(), detail })
    }
  }
  const more = (a: number, b: number) => a > b
  const load = (s: SetRow) => (weightOf(s, unit) > 0 ? weightOf(s, unit) : null)
  if (timed) {
    track('Longest hold', 's', (s) => s.reps, more)
    if (lift.loadMode === 'external') track('Heaviest set', unit, (s) => load(s), more)
    else if (lift.loadMode === 'assisted') track('Least assistance', unit, (s) => weightOf(s, unit), (a, b) => a < b)
    else track('Heaviest added load', unit, (s) => load(s), more)
  } else if (lift.loadMode === 'external') {
    track('Heaviest set', unit, (s) => load(s), more)
    track('Best e1RM', unit, (s) => epley(weightOf(s, unit), s.reps), more)
    track('Best set volume', unit, (s) => (load(s) === null ? null : weightOf(s, unit) * s.reps), more)
  } else {
    track('Most reps', 'reps', (s) => s.reps, more)
    if (lift.loadMode === 'assisted') track('Least assistance', unit, (s) => weightOf(s, unit), (a, b) => a < b)
    else track('Heaviest added load', unit, (s) => load(s), more)
  }
  return prs
}

/** Total weight x reps over counting sets, in `unit`. The caller passes only sets of external-load lifts. */
export const sessionVolume = (sets: readonly SetRow[], unit: Unit): number => sets.filter(counts).reduce((t, s) => t + weightOf(s, unit) * s.reps, 0)

export interface NewRecord {
  metric: LiftMetric
  value: number
}

/**
 * Did this session beat everything the lift's earlier completed sessions reached (best e1RM, longest hold, or most reps)?
 * A lift with no earlier counting set has no record: a first-ever session would otherwise flag every lift after onboarding.
 */
export function newRecord(current: readonly SetRow[], prior: readonly SetRow[], lift: Pick<Exercise, 'loadMode' | 'trackingMode'>, unit: Unit): NewRecord | null {
  const best = (rows: readonly SetRow[]) => Math.max(0, ...liftSeries(rows, lift, unit).map((p) => p.value))
  const before = best(prior)
  const now = best(current)
  return before > 0 && now > before ? { metric: metricFor(lift), value: now } : null
}

export interface Streak {
  /** Consecutive finished weeks that met the target, plus this week once it is met. */
  weeks: number
  thisWeek: number
  /** Workouts a week needs to count. */
  target: number
  /** False when no routine has a day assigned: the target is then 1 workout a week. */
  hasPlan: boolean
  /** Unique day indices (0 = Mon ... 6 = Sun) with a completed workout in `now`'s local week. */
  doneDays: readonly number[]
  /** Distinct scheduled day indices (0 = Mon ... 6 = Sun) across the user's routines. */
  plannedDays: readonly number[]
}

/** Distinct scheduled day indices (0 = Mon ... 6 = Sun) across the user's routines, sorted ascending. */
export const plannedDayIndices = (routines: readonly Routine[]): number[] =>
  [...new Set(routines.flatMap((r) => r.scheduleDays).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)

/** Distinct days assigned across the user's routines. */
export const plannedPerWeek = (routines: readonly Routine[]): number => plannedDayIndices(routines).length

/** Weekly Consistency Streak: weeks (Mon-Sun, local time) with at least the planned number of workouts. Never daily. */
export function weeklyStreak(workoutDates: readonly string[], routines: readonly Routine[], now: Date = new Date()): Streak {
  const plannedDays = plannedDayIndices(routines)
  const planned = plannedDays.length
  const target = Math.max(planned, 1)
  const thisWeekStartMs = weekStart(now).getTime()
  const perWeek = new Map<number, number>()
  const doneDaySet = new Set<number>()
  for (const iso of workoutDates) {
    const d = new Date(iso)
    const k = weekStart(d).getTime()
    perWeek.set(k, (perWeek.get(k) ?? 0) + 1)
    if (k === thisWeekStartMs) doneDaySet.add(dayIndex(d))
  }
  let cursor = new Date(thisWeekStartMs)
  const thisWeek = perWeek.get(thisWeekStartMs) ?? 0
  // An unfinished current week never breaks the streak; it adds one only once met.
  let weeks = thisWeek >= target ? 1 : 0
  for (;;) {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 7)
    if ((perWeek.get(cursor.getTime()) ?? 0) < target) break
    weeks++
  }
  const doneDays = [...doneDaySet].sort((a, b) => a - b)
  return { weeks, thisWeek, target, hasPlan: planned > 0, doneDays, plannedDays }
}

const pluralWord = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Calm coach status line for the weekly streak card (Progress tab or Finish summary). */
export function streakNote(streak: Streak, before?: Streak): string {
  if (before) {
    if (streak.weeks > before.weeks) return `Weekly target met. Streak is now ${pluralWord(streak.weeks, 'week')}.`
    if (streak.thisWeek >= streak.target) return `Weekly target met (${streak.thisWeek} of ${streak.target} this week).`
    const left = streak.target - streak.thisWeek
    return `${pluralWord(left, 'more workout')} this week to extend your streak.`
  }
  return streak.hasPlan
    ? `Weeks with ${pluralWord(streak.target, 'workout')} or more, as planned.`
    : 'No plan yet, so a week counts with 1 workout.'
}
