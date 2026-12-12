import { epley, liftSeries, type SetRow } from './analytics'
import type { Exercise } from '../db/schema'
import { isTimedLift } from './timed'
import { displayWeightIn, type Unit } from './units'

/** Longest first name kept. */
export const MAX_NAME = 30

/** Trimmed, single-spaced, capped. Empty string means no name. */
export const cleanFirstName = (raw: string | undefined | null): string => (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

export interface PastSet {
  weight: number
  reps: number
}

export interface HistoryFacts {
  /** Working sets of the newest earlier session at this lift. */
  lastSession: PastSet[]
  /** Best e1RM from earlier sessions (external-load lifts only). */
  bestE1rm: number | null
}

/** Reduce `listExerciseHistory` output (newest first) to what the rest line needs. */
export function historyFacts(entries: readonly { sets: readonly SetRow[] }[], lift: Pick<Exercise, 'loadMode' | 'trackingMode'>, unit: Unit): HistoryFacts {
  const working = (sets: readonly SetRow[]) => sets.filter((s) => (s.setType === 'working' || s.setType === 'failure') && s.reps >= 1)
  const lastSession = working(entries[0]?.sets ?? []).map((s) => ({ weight: displayWeightIn(s, unit), reps: s.reps }))
  const series = lift.loadMode === 'external' && !isTimedLift(lift) ? liftSeries(entries.flatMap((e) => e.sets), lift, unit) : []
  return { lastSession, bestE1rm: series.length ? Math.max(...series.map((p) => p.value)) : null }
}

export interface RestLineInput {
  /** Session start time: ids are all 'current', so this is what tells sessions apart. */
  seed: string
  /** Sets completed so far in the session, so the line changes on every set and not on re-render. */
  index: number
  name?: string
  setType: 'warmup' | 'working' | 'drop' | 'failure'
  weight: number | null
  reps: number
  /** Undefined while history is still loading. */
  history?: HistoryFacts
  external: boolean
  timed?: boolean
  /** Working sets still to do at this lift. */
  liftSetsLeft: number
  doneTotal: number
  totalSets: number
}

const GENERAL = [
  'One percent better every day.',
  'Breathe. Next set is yours.',
  'You can do this.',
  'Small steps add up.',
  'Show up again tomorrow. That is how it works.',
  'Slow and steady counts.',
  'You are building something.',
  'Stay with it. You are doing the work.',
  'Easy breath in. Slow breath out.',
  'Good form beats a heavier bar.',
  'Every set counts, even the quiet ones.',
  'Nothing to prove. Just the next set.',
  'Strong is a habit.',
  'Keep it smooth. Keep it simple.',
]
const GENERAL_NAMED = [
  'You can do this, {name}.',
  'One percent better every day, {name}.',
  'Breathe, {name}. Next set is yours.',
  'You are doing the work, {name}.',
  'Keep going, {name}. It adds up.',
  '{name}, you showed up. That is the hard part.',
  'Good work, {name}.',
]

/** Two plain and two named wordings per fact, so back-to-back facts of one kind differ. */
const FACTS = {
  pr: [['New best estimate for this lift.', 'That is your strongest set yet.'], ['New best for you, {name}.', 'Your strongest set yet, {name}.']],
  heavier: [['Heavier than last time.', 'More weight than last session.'], ['Heavier than last time, {name}.', 'More weight than last time. Nice, {name}.']],
  reps: [['More reps than last time.', "You beat last time's reps."], ['More reps than last time, {name}.', "You beat last time's reps, {name}."]],
  hold: [['Longer hold than last time.', "You beat last time's hold."], ['Longer hold than last time, {name}.', "You beat last time's hold, {name}."]],
  lastSet: [['Last set of this lift.', 'Final set here. Finish it clean.'], ['Last set of this lift, {name}.', 'Final set here, {name}.']],
  half: [['Halfway through the workout.', 'Half done. Keep going.'], ['Halfway there, {name}.', 'Half done, {name}.']],
} as const

const FINISH_GENERAL = ['One percent better every day.', 'Rest well. Come back strong.', 'You showed up. That counts.', 'Good work today.']
const FINISH_NAMED = ['Good work today, {name}.', 'You showed up, {name}. That counts.', 'Rest well, {name}. See you next time.']

/** FNV-1a: small, stable, the same on every device. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const fill = (t: string, name: string) => t.replace('{name}', name)

/** Seeded pick: consecutive indices always step to a different entry, and the name shows on about every third. */
function pick(seed: string, index: number, name: string, kind: readonly [readonly string[], readonly string[]] | null, plain: readonly string[], named: readonly string[]): string {
  const i = hash(seed) + index
  const useName = name !== '' && i % 3 === 0
  if (kind) return fill(kind[useName ? 1 : 0][i % 2], name)
  const pool = useName ? named : plain
  return fill(pool[i % pool.length], name)
}

/** The one line shown under the rest countdown. A real fact from the person's own numbers comes first. */
export function restLine(input: RestLineInput): string {
  const name = cleanFirstName(input.name)
  const { seed, index } = input
  const general = () => pick(seed, index, name, null, GENERAL, GENERAL_NAMED)
  const fact = (k: keyof typeof FACTS) => pick(seed, index, name, FACTS[k], GENERAL, GENERAL_NAMED)

  const { history, weight, reps } = input
  if (input.setType === 'warmup' || !history || weight === null) return general()

  if (input.external && history.bestE1rm !== null) {
    const e = epley(weight, reps)
    if (e !== null && Math.round(e * 10) / 10 > history.bestE1rm) return fact('pr')
  }
  const prev = history.lastSession
  if (prev.length) {
    const topWeight = Math.max(...prev.map((s) => s.weight))
    if (weight > topWeight && weight > 0) return fact('heavier')
    const sameLoad = prev.filter((s) => s.weight === weight)
    if (sameLoad.length && reps > Math.max(...sameLoad.map((s) => s.reps))) return fact(input.timed ? 'hold' : 'reps')
  }
  if (input.liftSetsLeft === 0) return fact('lastSet')
  if (input.totalSets >= 4 && input.doneTotal === Math.ceil(input.totalSets / 2)) return fact('half')
  return general()
}

export interface FinishLineInput {
  seed: string
  index: number
  name?: string
  /** This workout included, so the first ever is 1. */
  workoutCount: number
}

/** The line on the finish screen. */
export function finishLine({ seed, index, name: rawName, workoutCount }: FinishLineInput): string {
  const name = cleanFirstName(rawName)
  const named = name !== ''
  if (workoutCount === 1) return named ? `First workout done, ${name}. That is the hard part.` : 'First workout done. That is the hard part.'
  if (workoutCount % 10 === 0) return named ? `Workout ${workoutCount} done, ${name}.` : `Workout ${workoutCount} done.`
  return pick(seed, index, name, null, FINISH_GENERAL, FINISH_NAMED)
}

export const ALL_POOL_LINES: readonly string[] = [
  ...GENERAL,
  ...GENERAL_NAMED,
  ...Object.values(FACTS).flatMap(([p, n]) => [...p, ...n]),
  ...FINISH_GENERAL,
  ...FINISH_NAMED,
]
