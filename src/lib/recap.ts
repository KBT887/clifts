import { muscleName, type MuscleId } from '../data/muscles'
import type { Exercise, LoggedSet } from '../db/schema'
import { liftSeries, newRecord, type SetRow } from './analytics'
import { isTimedLift } from './timed'
import { displayWeightIn, type Unit } from './units'
import { weeklyVolume } from './volume'
import { weekStart } from './week'

/** The fields of a set the recaps read. */
export type RecapSet = SetRow & Pick<LoggedSet, 'exerciseId'>

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
/** Same rule as "Sets this week": warm-ups are out, everything else counts. */
const isWorking = (s: RecapSet) => s.setType !== 'warmup'
const inWeek = (iso: string, monday: Date) => weekStart(new Date(iso)).getTime() === monday.getTime()
const shiftWeeks = (monday: Date, n: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7 * n)
export const previousWeek = (monday: Date) => shiftWeeks(monday, -1)
export const nextWeek = (monday: Date) => shiftWeeks(monday, 1)

export interface WeekCounts {
  workouts: number
  sets: number
}

/** Workouts finished and working sets logged in the local week starting `monday`. Sets of unknown lifts are skipped, as on the Sets screen. */
export function weekCounts(dates: readonly string[], sets: readonly RecapSet[], lifts: readonly Pick<Exercise, 'id'>[], monday: Date): WeekCounts {
  const known = new Set(lifts.map((l) => l.id))
  return {
    workouts: dates.filter((d) => inWeek(d, monday)).length,
    sets: sets.filter((s) => isWorking(s) && known.has(s.exerciseId) && inWeek(s.completedAt, monday)).length,
  }
}

/** The muscle with the most working sets in the week, primary muscles only; the first in body order wins a tie. */
export function topMuscle(sets: readonly RecapSet[], lifts: readonly Exercise[], monday: Date): MuscleId | null {
  const primaryOnly = lifts.map((l) => ({ ...l, secondaryMuscles: [] }))
  let top: MuscleId | null = null
  let best = 0
  for (const v of weeklyVolume([], primaryOnly, sets as LoggedSet[], monday)) {
    if (v.done > best) {
      best = v.done
      top = v.muscle
    }
  }
  return top
}

/** Names of the lifts whose best beat every earlier workout during the week. Needs every set of the lifts trained that week. */
export function weekRecords(sets: readonly RecapSet[], lifts: readonly Exercise[], unit: Unit, monday: Date): string[] {
  const from = monday.getTime()
  const next = nextWeek(monday).getTime()
  const names: string[] = []
  for (const lift of lifts) {
    const own = sets.filter((s) => s.exerciseId === lift.id)
    const time = (s: RecapSet) => new Date(s.completedAt).getTime()
    const current = own.filter((s) => time(s) >= from && time(s) < next)
    if (current.length === 0) continue
    if (newRecord(current, own.filter((s) => time(s) < from), lift, unit)) names.push(lift.name)
  }
  return names.sort((a, b) => a.localeCompare(b))
}

export interface WeekFacts {
  workouts: number
  /** Workouts the saved routines plan for a week; 0 with no plan. */
  planned: number
  sets: number
  /** Last week's numbers, or null when last week has no workouts and no sets. */
  before: WeekCounts | null
  topMuscle: MuscleId | null
  records: readonly string[]
}

export function weekFacts(i: { dates: readonly string[]; sets: readonly RecapSet[]; lifts: readonly Exercise[]; planned: number; monday: Date; records: readonly string[] }): WeekFacts {
  const now = weekCounts(i.dates, i.sets, i.lifts, i.monday)
  const prev = weekCounts(i.dates, i.sets, i.lifts, previousWeek(i.monday))
  return {
    ...now,
    planned: i.planned,
    before: prev.workouts > 0 || prev.sets > 0 ? prev : null,
    topMuscle: topMuscle(i.sets, i.lifts, i.monday),
    records: i.records,
  }
}

/** Two to four plain sentences. `which` is the week shown: 'last' reads as the week before and compares with the one before that. */
export function weekSentences(f: WeekFacts, which: 'this' | 'last' = 'this'): string {
  if (f.workouts === 0 && f.sets === 0) return which === 'this' ? 'No workouts yet this week.' : 'No workouts last week.'
  const out: string[] = []
  out.push(f.planned > 0 && f.workouts <= f.planned ? `${f.workouts} of ${plural(f.planned, 'planned workout')} done.` : `${plural(f.workouts, 'workout')}.`)
  let sets = plural(f.sets, 'working set')
  if (f.before) {
    const d = f.sets - f.before.sets
    const other = which === 'this' ? 'last week' : 'the week before'
    sets += d === 0 ? `, the same as ${other}` : `, ${Math.abs(d)} ${d > 0 ? 'more' : 'fewer'} than ${other}`
  }
  out.push(`${sets}.`)
  if (f.topMuscle) out.push(`${muscleName(f.topMuscle)} got the most work.`)
  if (f.records.length > 0) {
    const shown = f.records.slice(0, 3).join(', ')
    const rest = f.records.length - 3
    out.push(`${plural(f.records.length, 'record')}: ${rest > 0 ? `${shown} and ${rest} more` : shown}.`)
  }
  return out.join(' ')
}

// ---- Yearly recap ----

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

export interface YearFacts {
  year: number
  workouts: number
  daysTrained: number
  workingSets: number
  /** Weight x reps over every non-warm-up set of external-load lifts, in `unit`, rounded. */
  totalWeight: number
  /** Longest run of weeks that each had at least `streakTarget` workouts. */
  longestWeeks: number
  streakTarget: number
  hasPlan: boolean
  topLifts: { name: string; sets: number }[]
  /** The lift whose estimated one-rep max grew the most between its first and last workout of the year, null when none grew. */
  biggestGain: { name: string; from: number; to: number } | null
  /** Workouts per month, January first. */
  months: readonly number[]
  busiestMonth: { name: string; workouts: number } | null
}

/** Years (newest first) that hold at least one workout. */
export const yearsWithWorkouts = (dates: readonly string[]): number[] => [...new Set(dates.map((d) => new Date(d).getFullYear()))].sort((a, b) => b - a)

const round1 = (n: number) => Math.round(n * 10) / 10

export function yearFacts(i: { year: number; dates: readonly string[]; sets: readonly RecapSet[]; lifts: readonly Exercise[]; unit: Unit; planned: number }): YearFacts {
  const { year, unit } = i
  const dates = i.dates.filter((d) => new Date(d).getFullYear() === year)
  const sets = i.sets.filter((s) => new Date(s.completedAt).getFullYear() === year)
  const byId = new Map(i.lifts.map((l) => [l.id, l]))
  const months = Array.from({ length: 12 }, () => 0)
  const days = new Set<string>()
  const perWeek = new Map<number, number>()
  for (const iso of dates) {
    const d = new Date(iso)
    months[d.getMonth()]++
    days.add(`${d.getMonth()}-${d.getDate()}`)
    const k = weekStart(d).getTime()
    perWeek.set(k, (perWeek.get(k) ?? 0) + 1)
  }

  const streakTarget = Math.max(i.planned, 1)
  // Walk the weeks that had workouts in order; a week that is missing, or short of the target, ends the run.
  let longestWeeks = 0
  let run = 0
  let prev: Date | null = null
  for (const k of [...perWeek.keys()].sort((a, b) => a - b)) {
    const monday = new Date(k)
    if ((perWeek.get(k) ?? 0) < streakTarget) run = 0
    else {
      run = prev && previousWeek(monday).getTime() === prev.getTime() ? run + 1 : 1
      prev = monday
    }
    longestWeeks = Math.max(longestWeeks, run)
  }

  const working = sets.filter((s) => isWorking(s) && byId.has(s.exerciseId))
  const perLift = new Map<string, number>()
  let totalWeight = 0
  for (const s of working) {
    perLift.set(s.exerciseId, (perLift.get(s.exerciseId) ?? 0) + 1)
    const lift = byId.get(s.exerciseId)
    // Timed lifts store seconds in `reps`: weight x seconds is not a lifted total.
    if (lift?.loadMode === 'external' && !isTimedLift(lift) && s.reps >= 1) totalWeight += displayWeightIn(s, unit) * s.reps
  }
  const topLifts = [...perLift]
    .map(([id, n]) => ({ name: byId.get(id)?.name ?? id, sets: n }))
    .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name))
    .slice(0, 3)

  let biggestGain: YearFacts['biggestGain'] = null
  for (const lift of i.lifts) {
    if (lift.loadMode !== 'external' || isTimedLift(lift)) continue
    const pts = liftSeries(working.filter((s) => s.exerciseId === lift.id), lift, unit)
    if (pts.length < 2) continue
    const from = pts[0].value
    const to = pts[pts.length - 1].value
    const gain = to - from
    const best = biggestGain ? biggestGain.to - biggestGain.from : 0
    if (gain > best || (gain > 0 && gain === best && biggestGain && lift.name.localeCompare(biggestGain.name) < 0)) biggestGain = { name: lift.name, from, to }
  }

  const topMonth = months.reduce((b, n, m) => (n > months[b] ? m : b), 0)
  return {
    year,
    workouts: dates.length,
    daysTrained: days.size,
    workingSets: working.length,
    totalWeight: Math.round(totalWeight),
    longestWeeks,
    streakTarget,
    hasPlan: i.planned > 0,
    topLifts,
    biggestGain,
    months,
    busiestMonth: months[topMonth] > 0 ? { name: MONTHS[topMonth], workouts: months[topMonth] } : null,
  }
}

export const monthName = (m: number) => MONTHS[m]

/** The yearly page as plain sentences, in reading order. */
export function yearSentences(f: YearFacts, unit: Unit, locale?: string): string[] {
  const out = [`You did ${plural(f.workouts, 'workout')} on ${plural(f.daysTrained, 'day')}, with ${plural(f.workingSets, 'working set')}.`]
  if (f.totalWeight > 0) out.push(`You lifted ${f.totalWeight.toLocaleString(locale)} ${unit} in total.`)
  if (f.longestWeeks > 0) {
    out.push(
      `Your longest run was ${plural(f.longestWeeks, 'week')} in a row with ${f.hasPlan ? `${plural(f.streakTarget, 'workout')} or more, as planned` : 'at least one workout'}.`,
    )
  }
  if (f.topLifts.length > 0) out.push(`Most worked lifts: ${f.topLifts.map((l) => `${l.name} (${plural(l.sets, 'set')})`).join(', ')}.`)
  if (f.biggestGain) out.push(`${f.biggestGain.name} grew the most: estimated one-rep max from ${round1(f.biggestGain.from)} ${unit} to ${round1(f.biggestGain.to)} ${unit}.`)
  if (f.busiestMonth) out.push(`Your busiest month was ${f.busiestMonth.name}, with ${plural(f.busiestMonth.workouts, 'workout')}.`)
  return out
}
