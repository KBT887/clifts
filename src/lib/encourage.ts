import { epley, liftSeries, type SetRow } from './analytics'
import type { Exercise } from '../db/schema'
import type { CoachSex, CoachStyle } from './coach'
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
  /** Optional coach persona and delivery style; when omitted, uses the plain neutral pools. */
  coachSex?: CoachSex
  style?: CoachStyle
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

type FactKey = keyof typeof FACTS
type FactPool = readonly [plain: readonly string[], named: readonly string[]]

const STYLED_FACTS: Record<CoachSex, Record<CoachStyle, Record<FactKey, FactPool>>> = {
  male: {
    straight: {
      pr: [['New best estimate for this lift.', 'Strongest set yet.'], ['New best for this lift, {name}.', 'Strongest set yet, {name}.']],
      heavier: [['Heavier than last time.', 'More weight than last session.'], ['Heavier than last time, {name}.', 'More weight than last session, {name}.']],
      reps: [['More reps than last time.', "Beat last time's reps."], ['More reps than last time, {name}.', "Beat last time's reps, {name}."]],
      hold: [['Longer hold than last time.', "Beat last time's hold."], ['Longer hold than last time, {name}.', "Beat last time's hold, {name}."]],
      lastSet: [['Last set here.', 'Final set on this lift.'], ['Last set here, {name}.', 'Final set on this lift, {name}.']],
      half: [['Halfway through.', 'Half done.'], ['Halfway through, {name}.', 'Half done, {name}.']],
    },
    encouraging: {
      pr: [['New best for this lift. Earned.', 'Strongest set yet. Clean work.'], ['New best, {name}. Earned.', 'Strongest set yet, {name}. Clean work.']],
      heavier: [['Heavier than last time. Earned.', 'More weight than last time. Solid work.'], ['Heavier than last time, {name}. Earned.', 'More weight than last time, {name}. Solid work.']],
      reps: [['More reps than last time. Good work.', "Beat last time's reps. Earned."], ['More reps than last time, {name}. Good work.', "Beat last time's reps, {name}. Earned."]],
      hold: [['Longer hold than last time. Steady.', "Beat last time's hold. Clean work."], ['Longer hold than last time, {name}. Steady.', "Beat last time's hold, {name}. Clean work."]],
      lastSet: [['Last set here. Finish it clean.', 'Final set here. Make it count.'], ['Last set here, {name}. Finish it clean.', 'Final set here, {name}. Make it count.']],
      half: [['Halfway through. Keep it steady.', 'Half done. Good pace.'], ['Halfway through, {name}. Keep it steady.', 'Half done, {name}. Good pace.']],
    },
    explain: {
      pr: [['New best for this lift. Consistent sessions built that.', 'Strongest set yet. Steady weeks move numbers up.'], ['New best, {name}. Consistent sessions built that.', 'Strongest set yet, {name}. Steady weeks move numbers up.']],
      heavier: [['Heavier than last time. Small jumps keep the bar moving up.', 'More weight than last session. Steady steps build strength.'], ['Heavier than last time, {name}. Small jumps keep the bar moving up.', 'More weight than last session, {name}. Steady steps build strength.']],
      reps: [['More reps than last time. Extra reps earn the next jump.', "Beat last time's reps. That is how load moves up safely."], ['More reps than last time, {name}. Extra reps earn the next jump.', "Beat last time's reps, {name}. That is how load moves up safely."]],
      hold: [['Longer hold than last time. Time under tension builds control.', "Beat last time's hold. Extra seconds build steady bracing."], ['Longer hold than last time, {name}. Time under tension builds control.', "Beat last time's hold, {name}. Extra seconds build steady bracing."]],
      lastSet: [['Last set here. Same form as set one.', 'Final set here. Holding form late builds real strength.'], ['Last set here, {name}. Same form as set one.', 'Final set here, {name}. Holding form late builds real strength.']],
      half: [['Halfway through. Full rests keep late sets strong.', 'Half done. Take the rest so the second half stays crisp.'], ['Halfway through, {name}. Full rests keep late sets strong.', 'Half done, {name}. Take the rest so the second half stays crisp.']],
    },
  },
  female: {
    straight: {
      pr: [['That is a new best estimate for this lift.', 'That is your strongest set yet.'], ['New best for this lift, {name}.', 'That is your strongest set yet, {name}.']],
      heavier: [['That is heavier than last time.', 'More weight on the bar than last session.'], ['That is heavier than last time, {name}.', 'More weight than last session, {name}.']],
      reps: [['That is more reps than last time.', "You beat last time's reps."], ['More reps than last time, {name}.', "You beat last time's reps, {name}."]],
      hold: [['That is a longer hold than last time.', "You beat last time's hold."], ['Longer hold than last time, {name}.', "You beat last time's hold, {name}."]],
      lastSet: [['Last set of this lift.', 'Final set on this one.'], ['Last set of this lift, {name}.', 'Final set on this one, {name}.']],
      half: [['Halfway through the workout.', 'You are half done.'], ['Halfway through, {name}.', 'Half done, {name}.']],
    },
    encouraging: {
      pr: [['New best for this lift. You earned that one.', 'Your strongest set yet. Steady work paid off.'], ['New best for you, {name}. You earned that one.', 'Your strongest set yet, {name}. Steady work paid off.']],
      heavier: [['That is heavier than last time. You earned that one.', 'More weight than last time. Good work staying steady.'], ['That is heavier than last time, {name}. You earned that one.', 'More weight than last time, {name}. Good work staying steady.']],
      reps: [['More reps than last time. You stayed with it.', "You beat last time's reps. Steady push."], ['More reps than last time, {name}. You stayed with it.', "You beat last time's reps, {name}. Steady push."]],
      hold: [['Longer hold than last time. Good patience.', "You beat last time's hold. Steady work."], ['Longer hold than last time, {name}. Good patience.', "You beat last time's hold, {name}. Steady work."]],
      lastSet: [['Last set of this lift. Make it your cleanest.', 'Final set here. You have this one.'], ['Last set of this lift, {name}. Make it your cleanest.', 'Final set here, {name}. You have this one.']],
      half: [['Halfway through. You are moving well today.', 'Half done. Steady pace so far.'], ['Halfway through, {name}. You are moving well today.', 'Half done, {name}. Steady pace so far.']],
    },
    explain: {
      pr: [['New best for this lift. Showing up week after week built this.', 'Your strongest set yet. Small gains stack over time.'], ['New best, {name}. Showing up week after week built this.', 'Your strongest set yet, {name}. Small gains stack over time.']],
      heavier: [['That is heavier than last time. Small steps like this are what add up.', 'More weight than last session. Gradual jumps keep progress reliable.'], ['That is heavier than last time, {name}. Small steps like this add up.', 'More weight than last session, {name}. Gradual jumps keep progress reliable.']],
      reps: [['More reps than last time. Adding reps first makes the next jump smoother.', "You beat last time's reps. Rep strength sets up heavier loads."], ['More reps than last time, {name}. Adding reps first makes the next jump smoother.', "You beat last time's reps, {name}. Rep strength sets up heavier loads."]],
      hold: [['Longer hold than last time. Holding longer builds control under fatigue.', "You beat last time's hold. Calm breathing stretches each hold."], ['Longer hold than last time, {name}. Holding longer builds control.', "You beat last time's hold, {name}. Calm breathing stretches each hold."]],
      lastSet: [['Last set of this lift. Keep it as tidy as your first.', 'Final set here. Clean late reps teach good habits.'], ['Last set of this lift, {name}. Keep it as tidy as your first.', 'Final set here, {name}. Clean late reps teach good habits.']],
      half: [['Halfway through. Full rests now keep the second half feeling sharp.', 'Half done. Resting well keeps your form tidy to the end.'], ['Halfway through, {name}. Full rests keep the second half sharp.', 'Half done, {name}. Resting well keeps your form tidy to the end.']],
    },
  },
}

const STYLED_GENERAL: Record<CoachSex, Record<CoachStyle, FactPool>> = {
  male: {
    straight: [
      ['Take the full rest. Next set is yours.', 'Catch your breath. Keep it smooth.', 'Reset your stance for the next set.', 'Steady breath. Same form next set.'],
      ['Take the full rest, {name}. Next set is yours.', 'Catch your breath, {name}. Keep it smooth.', 'Reset for the next set, {name}.'],
    ],
    encouraging: [
      ['Good pace. Next set is yours.', 'Clean work so far. Stay with it.', 'You are doing the work. Keep it simple.', 'Steady sets add up. Ready when you are.'],
      ['Good pace, {name}. Next set is yours.', 'Clean work so far, {name}. Stay with it.', 'You are doing the work, {name}.'],
    ],
    explain: [
      ['Take the full rest. Recovered muscles lift better.', 'Good form beats a heavier bar.', 'Steady weeks beat one hard session.', 'Calm breathing brings your output back faster.'],
      ['Take the full rest, {name}. Recovered muscles lift better.', 'Good form beats a heavier bar, {name}.', 'Steady weeks beat one hard session, {name}.'],
    ],
  },
  female: {
    straight: [
      ['Take your rest. Next set when ready.', 'Catch your breath before the next set.', 'Keep the next set smooth and simple.', 'Reset and take your time.'],
      ['Take your rest, {name}. Next set when ready.', 'Catch your breath, {name}. Next set is yours.', 'Keep the next set smooth, {name}.'],
    ],
    encouraging: [
      ['You are doing the work. Take your rest.', 'Every set counts, even the quiet ones.', 'Steady work today. Take a breath.', 'You showed up and stayed with it.'],
      ['You are doing the work, {name}. Take your rest.', 'Every set counts, {name}.', 'Steady work today, {name}. Take a breath.'],
    ],
    explain: [
      ['Full rests let you bring the same quality to the next set.', 'Good form beats a heavier bar every time.', 'Small steady steps are what build lasting strength.', 'Resting between sets keeps your form crisp.'],
      ['Full rests help you keep the next set crisp, {name}.', 'Good form beats a heavier bar, {name}.', 'Small steady steps build lasting strength, {name}.'],
    ],
  },
}

const STYLED_FINISH: Record<CoachSex, Record<CoachStyle, FactPool>> = {
  male: {
    straight: [
      ['Session logged. Done.', 'That is the session. Done.'],
      ['Session logged, {name}. Done.', 'That is the session, {name}.'],
    ],
    encouraging: [
      ['Done. Good work today.', 'Session logged. Earned.'],
      ['Done, {name}. Good work today.', 'Session logged, {name}. Earned.'],
    ],
    explain: [
      ['Done. Sleep is where this session pays off.', 'Session logged. Rest builds what you just trained.'],
      ['Done, {name}. Sleep is where this session pays off.', 'Session logged, {name}. Rest builds what you trained.'],
    ],
  },
  female: {
    straight: [
      ['That is the session. Logged and saved.', 'Session complete.'],
      ['That is the session, {name}. Logged and saved.', 'Session complete, {name}.'],
    ],
    encouraging: [
      ['That is the session, and you showed up.', 'Good work today. You stayed with it.'],
      ['That is the session, {name}, and you showed up.', 'Good work today, {name}. You stayed with it.'],
    ],
    explain: [
      ['That is the session. A good night of sleep finishes the job.', 'Session logged. Rest between days is where strength grows.'],
      ['That is the session, {name}. A good night of sleep finishes the job.', 'Session logged, {name}. Rest between days is where strength grows.'],
    ],
  },
}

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
  const { seed, index, coachSex, style } = input
  const styled = coachSex !== undefined || style !== undefined
  const sex: CoachSex = coachSex ?? 'male'
  const activeStyle: CoachStyle = style ?? 'explain'
  const general = () => {
    if (styled) {
      const [plain, named] = STYLED_GENERAL[sex][activeStyle]
      return pick(seed, index, name, null, plain, named)
    }
    return pick(seed, index, name, null, GENERAL, GENERAL_NAMED)
  }
  const fact = (k: FactKey) => {
    if (styled) {
      const [plain, named] = STYLED_GENERAL[sex][activeStyle]
      return pick(seed, index, name, STYLED_FACTS[sex][activeStyle][k], plain, named)
    }
    return pick(seed, index, name, FACTS[k], GENERAL, GENERAL_NAMED)
  }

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
  coachSex?: CoachSex
  style?: CoachStyle
}

/** The line on the finish screen. */
export function finishLine({ seed, index, name: rawName, workoutCount, coachSex, style }: FinishLineInput): string {
  const name = cleanFirstName(rawName)
  const named = name !== ''
  if (workoutCount === 1) return named ? `First workout done, ${name}. That is the hard part.` : 'First workout done. That is the hard part.'
  if (workoutCount % 10 === 0) return named ? `Workout ${workoutCount} done, ${name}.` : `Workout ${workoutCount} done.`
  if (coachSex !== undefined || style !== undefined) {
    const [plain, namedPool] = STYLED_FINISH[coachSex ?? 'male'][style ?? 'explain']
    return pick(seed, index, name, null, plain, namedPool)
  }
  return pick(seed, index, name, null, FINISH_GENERAL, FINISH_NAMED)
}

export const ALL_STYLED_LINES: readonly string[] = [
  ...Object.values(STYLED_FACTS).flatMap((byStyle) =>
    Object.values(byStyle).flatMap((byFact) => Object.values(byFact).flatMap(([p, n]) => [...p, ...n])),
  ),
  ...Object.values(STYLED_GENERAL).flatMap((byStyle) => Object.values(byStyle).flatMap(([p, n]) => [...p, ...n])),
  ...Object.values(STYLED_FINISH).flatMap((byStyle) => Object.values(byStyle).flatMap(([p, n]) => [...p, ...n])),
]

export const ALL_POOL_LINES: readonly string[] = [
  ...GENERAL,
  ...GENERAL_NAMED,
  ...Object.values(FACTS).flatMap(([p, n]) => [...p, ...n]),
  ...FINISH_GENERAL,
  ...FINISH_NAMED,
]
