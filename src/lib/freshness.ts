import { MUSCLES, type MuscleId } from '../data/muscles'
import type { Exercise, LoggedSet } from '../db/schema'

export type Freshness = 'just' | 'recovering' | 'fresh'

export interface MuscleFreshness {
  muscle: MuscleId
  status: Freshness
  /** Hours since the latest working set in the window; null when none. Never negative. */
  hoursSince: number | null
  /** Weighted working sets in the window: 1 per primary muscle, 0.5 per secondary. */
  load: number
}

export const FRESHNESS_WINDOW_HOURS = 72
const HOUR_MS = 3_600_000

/**
 * An estimate from logged sets, not advice. Looks at working sets (no warm-ups) in the last 72 hours, by each set's time.
 * Off-day sets count, the same as the weekly sets on the Body tab.
 * Just worked: under 24 h. Recovering: 24 to under 48 h, or 48 to under 72 h when the load is 8 or more. Fresh: the rest.
 */
export function muscleFreshness(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): MuscleFreshness[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const nowMs = now.getTime()
  const load = new Map<MuscleId, number>()
  const latest = new Map<MuscleId, number>()
  for (const s of sets) {
    const lift = byId.get(s.exerciseId)
    const at = new Date(s.completedAt).getTime()
    // A stamp after `now` (clock set back) counts as just now; NaN fails the comparison and is skipped.
    if (!lift || s.setType === 'warmup' || !(nowMs - at < FRESHNESS_WINDOW_HOURS * HOUR_MS)) continue
    const age = Math.max(nowMs - at, 0)
    const add = (m: MuscleId, w: number) => {
      load.set(m, (load.get(m) ?? 0) + w)
      latest.set(m, Math.min(latest.get(m) ?? age, age))
    }
    for (const m of lift.primaryMuscles) add(m, 1)
    for (const m of lift.secondaryMuscles) add(m, 0.5)
  }
  return MUSCLES.map(({ id }) => {
    const age = latest.get(id)
    const l = load.get(id) ?? 0
    if (age === undefined) return { muscle: id, status: 'fresh', hoursSince: null, load: 0 }
    const hours = age / HOUR_MS
    const status: Freshness = hours < 24 ? 'just' : hours < 48 || l >= 8 ? 'recovering' : 'fresh'
    return { muscle: id, status, hoursSince: hours, load: l }
  })
}

/** Muscle ids per group, in body order. */
export function freshnessGroups(sets: readonly LoggedSet[], lifts: readonly Exercise[], now: Date): Record<Freshness, MuscleId[]> {
  const out: Record<Freshness, MuscleId[]> = { just: [], recovering: [], fresh: [] }
  for (const m of muscleFreshness(sets, lifts, now)) out[m.status].push(m.muscle)
  return out
}
