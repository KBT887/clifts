import type { DraftSet, Exercise, LoggedSet, UnitSystem } from '../../db'
import { formatSeconds, isTimedLift } from '../../lib/timed'
import { displayWeightIn } from '../../lib/units'

type LoadInfo = Pick<Exercise, 'equipment' | 'loadMode' | 'trackingMode'>

export function formatWeightShort(weight: number | null, unit: UnitSystem, exercise: LoadInfo): string {
  if (weight === null) return `— ${unit}`
  if (exercise.loadMode === 'bodyweight_plus_extra' && weight === 0) return 'BW'
  if (exercise.loadMode === 'bodyweight_plus_extra') return `BW + ${weight} ${unit}`
  if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external') return `${weight} ${unit} ea`
  if (exercise.loadMode === 'assisted') return `${weight} ${unit} assist`
  return `${weight} ${unit}`
}

/**
 * Label per today's set id ("Last: 185 lb × 6") from the previous completed session's sets.
 * Matches warm-ups to warm-ups and every other type to non-warm-ups, by position. No match: no entry.
 */
export function lastTimeLabels(
  prev: readonly LoggedSet[],
  today: readonly DraftSet[],
  unit: UnitSystem,
  exercise: LoadInfo,
): Map<string, string> {
  const ordered = [...prev].sort((a, b) => a.setOrder - b.setOrder)
  const pools = {
    warm: ordered.filter((s) => s.setType === 'warmup'),
    work: ordered.filter((s) => s.setType !== 'warmup'),
  }
  const seen = { warm: 0, work: 0 }
  const out = new Map<string, string>()
  for (const d of today) {
    const kind = d.setType === 'warmup' ? 'warm' : 'work'
    const p = pools[kind][seen[kind]++]
    if (!p) continue
    const w = displayWeightIn(p, unit)
    const timed = isTimedLift(exercise)
    out.set(
      d.id,
      exercise.loadMode === 'bodyweight_plus_extra' && w === 0
        ? timed
          ? `Last: ${formatSeconds(p.reps)}`
          : `Last: ${p.reps} reps`
        : `Last: ${formatWeightShort(w, unit, exercise)} × ${timed ? formatSeconds(p.reps) : p.reps}`,
    )
  }
  return out
}
