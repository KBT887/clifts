import { MUSCLES, type MuscleId } from '../data/muscles'
import { weekStart } from './week'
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
export function weeklyVolume(routines: readonly Routine[], lifts: readonly Exercise[], loggedSets: readonly LoggedSet[], now: Date = new Date()): MuscleVolume[] {
  const byId = new Map(lifts.map((l) => [l.id, l]))
  const done = new Map<MuscleId, number>()
  const target = new Map<MuscleId, number>()
  const add = (acc: Map<MuscleId, number>, lift: Exercise, sets: number) => {
    for (const m of lift.primaryMuscles) acc.set(m, (acc.get(m) ?? 0) + sets)
    for (const m of lift.secondaryMuscles) acc.set(m, (acc.get(m) ?? 0) + sets / 2)
  }
  for (const r of routines) {
    // A repeated day would double count; the schedule is a set of days.
    const days = new Set(r.scheduleDays).size
    for (const slot of r.slots) {
      const lift = byId.get(slot.exerciseId)
      if (lift) add(target, lift, slot.targetSets * days)
    }
  }
  // Compare instants: completedAt is an ISO timestamp, the week starts at local Monday midnight.
  const from = weekStart(now).getTime()
  for (const s of loggedSets) {
    const lift = byId.get(s.exerciseId)
    if (lift && s.setType !== 'warmup' && new Date(s.completedAt).getTime() >= from) add(done, lift, 1)
  }
  return MUSCLES.map(({ id }) => ({ muscle: id, done: done.get(id) ?? 0, target: target.get(id) ?? 0 }))
}
