import type { Exercise } from '../db/schema'
import { epley, type SetRow } from './analytics'
import { isTimedLift } from './timed'
import { displayWeightIn, makeStoredWeight, type Unit } from './units'

export type RecordKind = 'weight' | 'e1rm' | 'reps' | 'seconds'

/** The tag text, and the accessible name is "Record: " plus it in lower case. */
export const RECORD_LABEL: Record<RecordKind, string> = {
  weight: 'Best weight',
  e1rm: 'Best estimate',
  reps: 'Most reps',
  seconds: 'Longest hold',
}

/** A set from an earlier workout; `isOffDayFrozen` rows are not history. */
export type PriorSet = SetRow & { isOffDayFrozen?: boolean }

/** The fields of a draft set this needs. */
export interface RecordSet {
  id: string
  setType: SetRow['setType']
  weight: number | null
  unit: Unit
  reps: number
  completed: boolean
}

interface Point {
  w: number
  reps: number
  e1: number | null
}

const round1 = (n: number) => Math.round(n * 10) / 10
const measures = (s: { setType: SetRow['setType']; reps: number }) => (s.setType === 'working' || s.setType === 'failure') && s.reps >= 1

/**
 * Which logged set hit a record, judged against `prior` (earlier finished workouts) and the earlier sets of
 * this workout. At most one mark per set: best weight, then best estimate (same e1RM as the finish screen), then
 * most reps at that weight or heavier. Lifts with no external load only get most reps; assisted lifts count less
 * assistance as heavier. Warm-ups and drop sets never count, a tie is not a record, and a lift with no history
 * has no marks (its first workout would be one long record). Sets are read in list order.
 */
export function setRecords(
  prior: readonly PriorSet[],
  sets: readonly RecordSet[],
  lift: Pick<Exercise, 'loadMode' | 'trackingMode'>,
  unit: Unit,
): Map<string, RecordKind> {
  const timed = isTimedLift(lift)
  const external = lift.loadMode === 'external'
  const assisted = lift.loadMode === 'assisted'
  const point = (w: number, reps: number): Point | null =>
    external && !(w > 0) ? null : { w, reps, e1: external && !timed ? epley(w, reps) : null }
  const pool = prior
    .filter((s) => measures(s) && !s.isOffDayFrozen)
    .map((s) => point(displayWeightIn(s, unit), s.reps))
    .filter((p): p is Point => p !== null)
  const marks = new Map<string, RecordKind>()
  if (pool.length === 0) return marks
  // Same load or harder: heavier, or for assisted lifts less assistance.
  const sameOrHarder = (a: Point, b: Point) => (assisted ? a.w <= b.w : a.w >= b.w)
  for (const s of sets) {
    if (!s.completed || !measures(s)) continue
    const p = point(displayWeightIn(makeStoredWeight(s.weight ?? 0, s.unit), unit), s.reps)
    if (!p) continue
    if (external && p.w > Math.max(...pool.map((q) => q.w))) marks.set(s.id, 'weight')
    else if (p.e1 !== null && round1(p.e1) > Math.max(...pool.map((q) => round1(q.e1 ?? 0)))) marks.set(s.id, 'e1rm')
    else {
      const best = Math.max(0, ...pool.filter((q) => sameOrHarder(q, p)).map((q) => q.reps))
      if (best > 0 && p.reps > best) marks.set(s.id, timed ? 'seconds' : 'reps')
    }
    pool.push(p)
  }
  return marks
}
