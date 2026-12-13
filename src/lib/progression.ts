import { barAndPlates } from '../db/gymReads'
import type { Exercise, GymProfile, LoggedSet, ProgressionState, RoutineSlot } from '../db/schema'
import { loadBar } from './plates'
import {
  barbellMinStep,
  cleanWeight as clean,
  fallbackStep,
  firstWeight,
  HISTORY_REASON,
  isStarterBeginner,
  MAX_LOGGABLE_WEIGHT,
  progressionStateKey,
  repRangeKey,
  roundToGymWeight,
  roundToStep,
  sortedDumbbells,
  STARTER_REASON,
  starterWeight,
  weightFromHistory,
} from './progressionCore'
import type { ProgressionRule } from './progressionRules'
import { formatSeconds, isTimedLift } from './timed'
import { displayWeightIn, LB_PER_KG, makeStoredWeight, type Unit } from './units'

export {
  firstWeight,
  HISTORY_REASON,
  isStarterBeginner,
  MAX_LOGGABLE_WEIGHT,
  progressionStateKey,
  repRangeKey,
  roundToGymWeight,
  STARTER_REASON,
  starterWeight,
  weightFromHistory,
}

const WARMUP_MIN_WEIGHT: Record<Unit, number> = { lb: 95, kg: 45 }
const SMALL_DUMBBELL_JUMP_RATIO = 0.12
const SMALL_DUMBBELL_REP_BONUS = 2

/** Next weight strictly above `current` in the gym's dumbbell rack (or top-gap step if past rack max). */
export function nextDumbbellWeight(current: number, gym: GymProfile, unit: Unit): number {
  const list = sortedDumbbells(gym, unit)
  const fallback = unit === 'lb' ? 5 : 2.5
  if (list.length === 0) return clean(current + fallback)
  const higher = list.find((w) => w > current + 1e-9)
  if (higher !== undefined) return higher
  const topGap = list.length >= 2 ? clean(list[list.length - 1] - list[list.length - 2]) : fallback
  return clean(Math.min(MAX_LOGGABLE_WEIGHT[unit], current + topGap))
}

/** One tactile UI stepper step (-1 or +1) respecting the active gym's bar/plates or dumbbell rack. */
export function stepWeight(
  current: number | null,
  delta: -1 | 1,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
  incrementOverrideKg?: number,
): number {
  const max = MAX_LOGGABLE_WEIGHT[unit]

  if (exercise.equipment === 'barbell' && exercise.loadMode === 'external') {
    const { bar, plates } = barAndPlates(gym, unit)
    if (current === null) return bar
    const step = barbellMinStep(gym, unit)
    const raw = current + delta * step
    if (raw <= bar) return bar
    const loaded = loadBar(Math.min(max, raw), bar, plates)
    if (loaded.loadable) return clean(Math.min(max, raw))
    return clean(delta > 0 ? Math.min(max, loaded.above ?? raw) : Math.max(bar, loaded.below ?? bar))
  }

  if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external') {
    const list = sortedDumbbells(gym, unit)
    if (current === null) return list[0] ?? (unit === 'lb' ? 10 : 5)
    if (list.length > 0) {
      if (delta > 0) return nextDumbbellWeight(current, gym, unit)
      let prev: number | undefined
      for (const w of list) if (w < current - 1e-9) prev = w
      if (prev !== undefined) return prev
      return list[0]
    }
  }

  const override =
    incrementOverrideKg && incrementOverrideKg > 0
      ? unit === 'kg'
        ? clean(incrementOverrideKg)
        : roundToStep(incrementOverrideKg * LB_PER_KG, 0.5, 'nearest')
      : null
  const step = override ?? fallbackStep(exercise, unit)
  if (current === null) return exercise.loadMode === 'bodyweight_plus_extra' ? 0 : step
  return clean(Math.min(max, Math.max(0, current + delta * step)))
}

/** Label shown under the Weight stepper on the Live Set screen. */
export function weightStepHint(
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
): string {
  if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external') return `${unit} per hand`
  if (exercise.loadMode === 'bodyweight_plus_extra') return `${unit}, 0 = BW`
  if (exercise.loadMode === 'assisted') return `${unit} assistance`
  if (exercise.equipment === 'barbell') return `${unit}, ${barbellMinStep(gym, unit)} ${unit} steps`
  return `${unit}, ${fallbackStep(exercise, unit)} ${unit} steps`
}

/** Next progression target weight after hitting the top of the rep range on all prescribed working sets. */
export function nextProgressionWeight(
  current: number,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
  incrementOverrideKg?: number,
): number {
  const max = MAX_LOGGABLE_WEIGHT[unit]
  const overrideStep =
    incrementOverrideKg && incrementOverrideKg > 0
      ? unit === 'kg'
        ? clean(incrementOverrideKg)
        : roundToStep(incrementOverrideKg * LB_PER_KG, 0.5, 'nearest')
      : null

  if (exercise.loadMode === 'assisted') {
    const step = overrideStep ?? (unit === 'lb' ? 5 : 2.5)
    return clean(Math.max(0, current - step))
  }

  if (exercise.loadMode === 'bodyweight_plus_extra') {
    const step = overrideStep ?? (exercise.progressionCategory === 'isolation' ? (unit === 'lb' ? 2.5 : 1.25) : unit === 'lb' ? 5 : 2.5)
    return clean(Math.min(max, current + step))
  }

  if (exercise.equipment === 'dumbbell') {
    if (overrideStep !== null) return roundToGymWeight(current + overrideStep, exercise, gym, unit, 'up')
    return nextDumbbellWeight(current, gym, unit)
  }

  if (exercise.equipment === 'barbell') {
    let delta: number
    if (overrideStep !== null) {
      delta = overrideStep
    } else if (exercise.progressionCategory === 'lower_compound') {
      const heavyThreshold = unit === 'lb' ? 225 : 100
      delta = current < heavyThreshold ? (unit === 'lb' ? 10 : 5) : unit === 'lb' ? 5 : 2.5
    } else {
      delta = unit === 'lb' ? 5 : 2.5
    }
    const minStep = barbellMinStep(gym, unit)
    const rawTarget = current + Math.max(delta, minStep)
    return roundToGymWeight(rawTarget, exercise, gym, unit, 'up')
  }

  const step = overrideStep ?? fallbackStep(exercise, unit)
  return clean(Math.min(max, current + step))
}

/** Proposed -10% stall reset weight (+10% assistance for assisted lifts; 0 for unadded bodyweight). */
export function computeResetWeight(
  current: number,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
): number {
  if (exercise.loadMode === 'assisted') {
    const step = unit === 'lb' ? 5 : 2.5
    const raw = Math.max(current + step, current * 1.1)
    return roundToStep(Math.min(MAX_LOGGABLE_WEIGHT[unit], raw), step, 'up')
  }
  if (exercise.loadMode === 'bodyweight_plus_extra') {
    if (current <= 0) return 0
    const step = fallbackStep(exercise, unit)
    const cut = roundToStep(current * 0.9, step, 'nearest')
    return clean(Math.max(0, Math.min(cut, current - step)))
  }
  const reduced = roundToGymWeight(current * 0.9, exercise, gym, unit, 'nearest')
  if (reduced < current) return reduced
  return stepWeight(current, -1, exercise, gym, unit)
}

/**
 * One-off lighter start after `gapDays` away from a lift: 10% from 14 days, 20% from 28 (more assistance for
 * assisted lifts), gym-rounded and never under the lightest loadable weight. Null when nothing changes.
 */
export function breakRestart(
  current: number,
  gapDays: number,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
): { weight: number; reason: string } | null {
  const pct = gapDays >= 28 ? 20 : gapDays >= 14 ? 10 : 0
  if (!pct) return null
  const f = pct / 100
  const assisted = exercise.loadMode === 'assisted'
  let w: number
  if (assisted) {
    const step = unit === 'lb' ? 5 : 2.5
    w = roundToStep(Math.min(MAX_LOGGABLE_WEIGHT[unit], Math.max(current + step, current * (1 + f))), step, 'up')
  } else if (exercise.loadMode === 'bodyweight_plus_extra') {
    const step = fallbackStep(exercise, unit)
    w = clean(Math.max(0, Math.min(roundToStep(current * (1 - f), step, 'nearest'), current - step)))
  } else {
    w = roundToGymWeight(current * (1 - f), exercise, gym, unit, 'nearest')
    if (w >= current) w = stepWeight(current, -1, exercise, gym, unit)
    w = Math.max(w, stepWeight(null, 1, exercise, gym, unit))
  }
  if (assisted ? w <= current : w >= current) return null
  const how = assisted ? `with ${pct}% more assistance` : `${pct}% lighter`
  return { weight: w, reason: `${gapDays} days since you last did this lift. Starting ${how} today; change it if it feels easy.` }
}

export interface WarmupSetSpec {
  weight: number
  reps: number
}

/**
 * Auto Warm-up Sets (spec §3.3): 1–2 gym-rounded ramp sets (50% x 5, 75% x 3) on compound external
 * lifts with working weight >= 95 lb / 45 kg when enabled on the active Gym Profile.
 */
export function generateWarmups(
  workingWeight: number | null,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory'>,
  gym: GymProfile,
  unit: Unit,
): WarmupSetSpec[] {
  if (!gym.autoWarmupSets) return []
  if (workingWeight === null || !Number.isFinite(workingWeight)) return []
  if (exercise.loadMode !== 'external' || exercise.progressionCategory === 'isolation') return []
  if (workingWeight < WARMUP_MIN_WEIGHT[unit]) return []

  const w1 = roundToGymWeight(workingWeight * 0.5, exercise, gym, unit, 'nearest')
  const w2 = roundToGymWeight(workingWeight * 0.75, exercise, gym, unit, 'nearest')
  const out: WarmupSetSpec[] = []
  if (w1 < workingWeight) out.push({ weight: w1, reps: 5 })
  if (w2 < workingWeight && (out.length === 0 || w2 > out[0].weight)) out.push({ weight: w2, reps: 3 })
  return out
}

export interface EvaluateProgressionInput {
  exercise: Pick<Exercise, 'id' | 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'>
  slot: Pick<RoutineSlot, 'targetSets' | 'repMin' | 'repMax' | 'incrementOverrideKg'>
  gym: GymProfile
  unit: Unit
  sessionId: string
  prevState: ProgressionState | null
  loggedSets: readonly Pick<LoggedSet, 'setType' | 'weightKg' | 'displayWeight' | 'loggedUnit' | 'reps' | 'isOffDayFrozen' | 'repsLeft'>[]
  isOffDayFrozen: boolean
  /** Target before a lighter after-break start (session unit); absent when the slot was not lightened. */
  breakFromWeight?: number
  /** Per-lift progression rule (defaults to `'double'`, Reps first). */
  rule?: ProgressionRule
}

export type ProgressionOutcome = 'no_sets' | 'frozen' | 'increase' | 'bonus_reps' | 'hold' | 'miss' | 'reset_pending'

export interface EvaluateProgressionResult {
  nextState: ProgressionState | null
  outcome: ProgressionOutcome
}

function makeState(
  exerciseId: string,
  slot: Pick<RoutineSlot, 'repMin' | 'repMax'>,
  weight: number,
  unit: Unit,
  opts: {
    consecutiveMissCount: number
    pendingResetConfirm: boolean
    tempRepMaxBonus: number
    sessionId: string | null
    reasonSummary: string
  },
): ProgressionState {
  const stored = makeStoredWeight(weight, unit)
  return {
    stateKey: progressionStateKey(exerciseId, slot.repMin, slot.repMax),
    exerciseId,
    repRangeKey: repRangeKey(slot.repMin, slot.repMax),
    currentTargetWeightKg: stored.weightKg,
    currentTargetDisplayWeight: stored.displayWeight,
    currentUnit: stored.loggedUnit,
    consecutiveMissCount: opts.consecutiveMissCount,
    pendingResetConfirm: opts.pendingResetConfirm,
    tempRepMaxBonus: opts.tempRepMaxBonus,
    lastEvaluatedSessionId: opts.sessionId,
    reasonSummary: opts.reasonSummary,
  }
}

/**
 * Deterministic category-aware double progression keyed by (exerciseId, repRangeKey).
 * Evaluates only working and failure sets; warm-up and drop sets never affect load or stalls.
 */
export function evaluateProgression(input: EvaluateProgressionInput): EvaluateProgressionResult {
  const { exercise, slot, gym, unit, sessionId, prevState, loggedSets, isOffDayFrozen } = input
  const evaluated = loggedSets.filter((s) => s.setType === 'working' || s.setType === 'failure')
  if (evaluated.length === 0) return { nextState: prevState, outcome: 'no_sets' }

  const weights = evaluated.map((s) => displayWeightIn(s, unit))
  const repsList = evaluated.map((s) => s.reps)
  const minWeight = Math.min(...weights)
  const maxWeight = Math.max(...weights)
  const ea = exercise.equipment === 'dumbbell' && exercise.loadMode === 'external' ? ' ea' : ''
  const timed = isTimedLift(exercise)
  const scored = timed ? repsList.map(formatSeconds).join(', ') : repsList.join(', ')
  const targetMinText = timed ? formatSeconds(slot.repMin) : `${slot.repMin} reps`
  const loadText = (w: number) => (exercise.loadMode === 'bodyweight_plus_extra' && w === 0 ? 'bodyweight' : `${w} ${unit}${ea}`)

  // Off-day freeze: log volume normally, never penalise misses or shift progression baselines.
  const frozen = isOffDayFrozen || evaluated.some((s) => s.isOffDayFrozen)
  if (frozen) {
    const keptWeight = prevState
      ? displayWeightIn(
          {
            weightKg: prevState.currentTargetWeightKg,
            displayWeight: prevState.currentTargetDisplayWeight,
            loggedUnit: prevState.currentUnit,
          },
          unit,
        )
      : maxWeight
    return {
      outcome: 'frozen',
      nextState: makeState(exercise.id, slot, keptWeight, unit, {
        consecutiveMissCount: prevState?.consecutiveMissCount ?? 0,
        pendingResetConfirm: prevState?.pendingResetConfirm ?? false,
        tempRepMaxBonus: prevState?.tempRepMaxBonus ?? 0,
        sessionId,
        reasonSummary: 'Off day: logged normally, progression held steady.',
      }),
    }
  }

  const prevBonus = prevState?.tempRepMaxBonus ?? 0
  const from = input.breakFromWeight
  const rule: ProgressionRule = input.rule ?? 'double'
  // A lighter after-break day: no increase, no miss, back to the old target next time. At or past it: a normal day.
  if (from !== undefined && (exercise.loadMode === 'assisted' ? maxWeight > from : minWeight < from)) {
    return {
      outcome: 'hold',
      nextState: makeState(exercise.id, slot, from, unit, {
        consecutiveMissCount: prevState?.consecutiveMissCount ?? 0,
        pendingResetConfirm: false,
        tempRepMaxBonus: prevBonus,
        sessionId,
        reasonSummary: `Lighter restart done. Back to ${from} ${unit}${exercise.loadMode === 'assisted' ? ' assist' : ea} next time.`,
      }),
    }
  }

  // Hold steady: keep the current working weight, never increase load or trigger a stall reset.
  if (rule === 'hold') {
    const kept = minWeight
    const reason =
      exercise.loadMode === 'assisted'
        ? `Hold steady: weight stays at ${kept} ${unit} assist until you change it.`
        : exercise.loadMode === 'bodyweight_plus_extra' && kept === 0
          ? 'Hold steady: weight stays at bodyweight until you change it.'
          : `Hold steady: weight stays at ${kept} ${unit}${ea} until you change it.`
    return {
      outcome: 'hold',
      nextState: makeState(exercise.id, slot, kept, unit, {
        consecutiveMissCount: 0,
        pendingResetConfirm: false,
        tempRepMaxBonus: 0,
        sessionId,
        reasonSummary: reason,
      }),
    }
  }

  const effectiveMax = slot.repMax + prevBonus
  const missed = evaluated.some((s) => s.reps < slot.repMin)

  if (missed) {
    const nextMiss = (prevState?.consecutiveMissCount ?? 0) + 1
    const pendingReset = nextMiss >= 2
    const proposed = computeResetWeight(maxWeight, exercise, gym, unit)
    let reason: string
    if (pendingReset) {
      if (exercise.loadMode === 'bodyweight_plus_extra' && maxWeight === 0) {
        reason = `Below ${targetMinText} twice at bodyweight. Reset target to ${targetMinText} and rebuild.`
      } else if (exercise.loadMode === 'assisted') {
        reason = `Below ${targetMinText} twice at ${maxWeight} ${unit} assist. Consider +10% assist (${proposed} ${unit}).`
      } else {
        reason = `Below ${targetMinText} twice at ${maxWeight} ${unit}${ea}. Consider a 10% reset to ${proposed} ${unit}${ea}.`
      }
    } else if (timed) {
      reason = `Held ${scored} at ${loadText(maxWeight)}. Hold weight and aim for ${targetMinText} across all sets.`
    } else {
      reason = `Got ${repsList.join(', ')} at ${maxWeight} ${unit}${ea}. Hold weight and aim for ${slot.repMin} reps across all sets.`
    }
    return {
      outcome: pendingReset ? 'reset_pending' : 'miss',
      nextState: makeState(exercise.id, slot, maxWeight, unit, {
        consecutiveMissCount: nextMiss,
        pendingResetConfirm: pendingReset,
        tempRepMaxBonus: prevBonus,
        sessionId,
        reasonSummary: reason,
      }),
    }
  }

  if (rule === 'linear') {
    if (evaluated.length >= slot.targetSets) {
      const nextWeight = nextProgressionWeight(minWeight, exercise, gym, unit, slot.incrementOverrideKg)
      const delta = clean(nextWeight - minWeight)
      const repText = timed
        ? repsList.every((r) => r === repsList[0])
          ? `${evaluated.length}×${formatSeconds(repsList[0])}`
          : scored
        : repsList.every((r) => r === repsList[0])
          ? `${evaluated.length}×${repsList[0]}`
          : repsList.join(', ')
      const verb = timed ? 'held' : 'hit'
      let reason: string
      if (exercise.loadMode === 'assisted') {
        reason =
          minWeight === 0
            ? `Every-session rule: ${verb} ${repText} @ 0 ${unit} assist. Ready for unassisted ${timed ? 'holds' : 'reps'}.`
            : `Every-session rule: ${verb} ${repText} @ ${minWeight} ${unit} assist → ${nextWeight} ${unit} assist.`
      } else if (exercise.loadMode === 'bodyweight_plus_extra' && minWeight === 0) {
        reason = `Every-session rule: ${verb} ${repText} at bodyweight → add ${nextWeight} ${unit}.`
      } else {
        reason = `Every-session rule: ${verb} ${repText} @ ${minWeight} ${unit}${ea} → +${delta} ${unit}${ea}.`
      }
      return {
        outcome: 'increase',
        nextState: makeState(exercise.id, slot, nextWeight, unit, {
          consecutiveMissCount: 0,
          pendingResetConfirm: false,
          tempRepMaxBonus: 0,
          sessionId,
          reasonSummary: reason,
        }),
      }
    }

    return {
      outcome: 'hold',
      nextState: makeState(exercise.id, slot, minWeight, unit, {
        consecutiveMissCount: 0,
        pendingResetConfirm: false,
        tempRepMaxBonus: 0,
        sessionId,
        reasonSummary: timed
          ? `Every-session rule: held ${scored} at ${loadText(minWeight)}. Complete all ${slot.targetSets} sets at ${formatSeconds(slot.repMin)}+ to add weight.`
          : `Every-session rule: got ${repsList.join(', ')} at ${minWeight} ${unit}${ea}. Complete all ${slot.targetSets} sets at ${slot.repMin}+ reps to add weight.`,
      }),
    }
  }

  const hitTop = evaluated.length >= slot.targetSets && evaluated.every((s) => s.reps >= effectiveMax)
  if (hitTop) {
    const rawLastEffort = evaluated[evaluated.length - 1]?.repsLeft
    const lastRepsLeft =
      typeof rawLastEffort === 'number' && Number.isInteger(rawLastEffort) && rawLastEffort >= 0 && rawLastEffort <= 10
        ? rawLastEffort >= 3
          ? 3
          : rawLastEffort
        : null
    if (lastRepsLeft === 0) {
      const stayLoad = exercise.loadMode === 'assisted' ? `${minWeight} ${unit} assist` : loadText(minWeight)
      return {
        outcome: 'hold',
        nextState: makeState(exercise.id, slot, minWeight, unit, {
          consecutiveMissCount: 0,
          pendingResetConfirm: false,
          tempRepMaxBonus: prevBonus,
          sessionId,
          reasonSummary: `You hit the ${timed ? 'target time' : 'reps'} with 0 reps left — staying at ${stayLoad} until it feels steadier.`,
        }),
      }
    }

    // Small dumbbell rule (spec §3.8): when next dumbbell jump exceeds 12%, expand ceiling first.
    if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external' && minWeight > 0 && prevBonus === 0) {
      const nextDb = nextDumbbellWeight(minWeight, gym, unit)
      const jump = clean(nextDb - minWeight)
      if (jump / minWeight > SMALL_DUMBBELL_JUMP_RATIO) {
        const bonus = timed ? 10 : SMALL_DUMBBELL_REP_BONUS
        return {
          outcome: 'bonus_reps',
          nextState: makeState(exercise.id, slot, minWeight, unit, {
            consecutiveMissCount: 0,
            pendingResetConfirm: false,
            tempRepMaxBonus: bonus,
            sessionId,
            reasonSummary: timed
              ? `Held ${scored} at ${minWeight} ${unit} ea. Next jump (+${jump} ${unit}) is over 12%, so build to ${formatSeconds(slot.repMax + bonus)} first.`
              : `Hit ${repsList.join(', ')} at ${minWeight} ${unit} ea. Next jump (+${jump} ${unit}) is over 12%, so build to ${slot.repMax + SMALL_DUMBBELL_REP_BONUS} reps first.`,
          }),
        }
      }
    }

    const nextWeight = nextProgressionWeight(minWeight, exercise, gym, unit, slot.incrementOverrideKg)
    const delta = clean(nextWeight - minWeight)
    const verb = timed ? 'Held' : 'Hit'
    let reason: string
    if (exercise.loadMode === 'assisted') {
      reason =
        minWeight === 0
          ? `${verb} ${scored} at 0 ${unit} assist. Ready for unassisted ${timed ? 'holds' : 'reps'}.`
          : `${verb} ${scored} at ${minWeight} ${unit} assist → ${nextWeight} ${unit} assist.`
    } else if (exercise.loadMode === 'bodyweight_plus_extra' && minWeight === 0) {
      reason = `${verb} ${scored} at bodyweight → add ${nextWeight} ${unit}.`
    } else if (exercise.loadMode === 'external' && lastRepsLeft === 3 && nextWeight > minWeight && !timed) {
      reason = `Hit the top reps with 3+ reps left — moving up to ${nextWeight} ${unit}${ea}.`
    } else {
      reason = `${verb} ${scored} at ${minWeight} ${unit}${ea} → +${delta} ${unit}${ea}.`
    }

    return {
      outcome: 'increase',
      nextState: makeState(exercise.id, slot, nextWeight, unit, {
        consecutiveMissCount: 0,
        pendingResetConfirm: false,
        tempRepMaxBonus: 0,
        sessionId,
        reasonSummary: reason,
      }),
    }
  }

  return {
    outcome: 'hold',
    nextState: makeState(exercise.id, slot, minWeight, unit, {
      consecutiveMissCount: 0,
      pendingResetConfirm: false,
      tempRepMaxBonus: prevBonus,
      sessionId,
      reasonSummary: timed
        ? `Held ${scored} at ${loadText(minWeight)}. Same weight, add a few seconds to one set.`
        : `Got ${repsList.join(', ')} at ${minWeight} ${unit}${ea}. Same weight, beat one set by a rep.`,
    }),
  }
}

/** Apply a user-confirmed -10% stall reset (or +10% assist / rep reset at 0 BW). */
export function applyResetConfirm(
  state: ProgressionState,
  exercise: Pick<Exercise, 'equipment' | 'loadMode' | 'progressionCategory' | 'trackingMode'>,
  slot: Pick<RoutineSlot, 'repMin' | 'repMax'>,
  gym: GymProfile,
  unit: Unit,
): ProgressionState {
  const current = displayWeightIn(
    {
      weightKg: state.currentTargetWeightKg,
      displayWeight: state.currentTargetDisplayWeight,
      loggedUnit: state.currentUnit,
    },
    unit,
  )
  const reset = computeResetWeight(current, exercise, gym, unit)
  const ea = exercise.equipment === 'dumbbell' && exercise.loadMode === 'external' ? ' ea' : ''
  const timed = isTimedLift(exercise)
  const reason =
    exercise.loadMode === 'bodyweight_plus_extra' && current === 0
      ? timed
        ? `Reset target to ${formatSeconds(slot.repMin)} at bodyweight. Rebuild solid holds.`
        : `Reset target to ${slot.repMin} reps at bodyweight. Rebuild clean sets.`
      : exercise.loadMode === 'assisted'
        ? `Reset assistance to ${reset} ${unit}. Build ${timed ? 'solid holds' : 'clean reps'} back up.`
        : `Reset 10% to ${reset} ${unit}${ea}. Build ${timed ? 'solid holds' : 'clean reps'} back up.`
  return makeState(state.exerciseId, slot, reset, unit, {
    consecutiveMissCount: 0,
    pendingResetConfirm: false,
    tempRepMaxBonus: 0,
    sessionId: state.lastEvaluatedSessionId,
    reasonSummary: reason,
  })
}

/** Dismiss a pending reset prompt while keeping the current working weight. */
export function dismissResetConfirm(
  state: ProgressionState,
  unit: Unit,
  exercise?: Pick<Exercise, 'trackingMode'>,
): ProgressionState {
  const current = displayWeightIn(
    {
      weightKg: state.currentTargetWeightKg,
      displayWeight: state.currentTargetDisplayWeight,
      loggedUnit: state.currentUnit,
    },
    unit,
  )
  return {
    ...state,
    consecutiveMissCount: 0,
    pendingResetConfirm: false,
    reasonSummary: isTimedLift(exercise)
      ? `Keeping ${current} ${unit}. Focus on steady holds.`
      : `Keeping ${current} ${unit}. Focus on crisp reps.`,
  }
}
