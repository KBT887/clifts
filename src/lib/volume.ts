// CONTRACT STUB (Milestone 2). The exports and comments are the agreed interface: keep them, replace the body.
import type { MuscleId } from '../data/muscles'
import type { Exercise, LoggedSet, Routine } from '../db/schema'

export interface MuscleVolume {
  muscle: MuscleId
  done: number
  target: number
}

/**
 * Weekly working sets for all 14 muscles, in MUSCLES order.
 * target: every slot of every routine, once per day in its scheduleDays; a primary muscle counts targetSets, a secondary half.
 * done: sets logged since Monday 00:00 local of `now`'s week; working, failure and drop sets count 1 (secondary 0.5), warm-ups 0.
 */
export function weeklyVolume(routines: readonly Routine[], lifts: readonly Exercise[], loggedSets: readonly LoggedSet[], now?: Date): MuscleVolume[] {
  void routines
  void lifts
  void loggedSets
  void now
  throw new Error('Weekly volume is not built yet.')
}
