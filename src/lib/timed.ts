import type { Exercise } from '../db/schema'
import type { Unit } from './units'

/** True when a lift is tracked by hold duration in seconds rather than repetitions. */
export function isTimedLift(ex?: Pick<Exercise, 'trackingMode'> | null): boolean {
  return ex?.trackingMode === 'seconds'
}

/**
 * Crisp duration label for timed holds (tabular-nums friendly):
 * under 60s -> "45s"; 60s and up -> "1:00", "1:15", "2:00".
 */
export function formatSeconds(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.round(sec)) : 0
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

/** Running hold clock formatted as m:ss (e.g. "0:00", "0:18", "1:05"). */
export function formatHoldClock(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

/** Target range label: "30–60s" / "45s" for timed lifts, "8–12" / "5" for rep lifts. */
export function formatTargetRange(min: number, max: number, timed: boolean): string {
  if (timed) return min === max ? `${min}s` : `${min}–${max}s`
  return min === max ? `${min}` : `${min}–${max}`
}

/** Score label for a single logged or draft set (e.g. "BW × 45s", "40 lb × 1:15", "185 lb × 8"). */
export function formatSetScore(
  weight: number | null,
  unit: Unit,
  reps: number,
  timed: boolean,
  exercise?: Pick<Exercise, 'equipment' | 'loadMode'>,
): string {
  let load: string
  if (weight === null) {
    load = `— ${unit}`
  } else if (exercise) {
    if (exercise.loadMode === 'bodyweight_plus_extra' && weight === 0) load = 'BW'
    else if (exercise.loadMode === 'bodyweight_plus_extra') load = `BW + ${weight} ${unit}`
    else if (exercise.equipment === 'dumbbell' && exercise.loadMode === 'external') load = `${weight} ${unit} ea`
    else if (exercise.loadMode === 'assisted') load = `${weight} ${unit} assist`
    else load = `${weight} ${unit}`
  } else {
    load = weight === 0 ? 'BW' : `${weight} ${unit}`
  }
  const score = timed ? formatSeconds(reps) : String(reps)
  return `${load} × ${score}`
}
