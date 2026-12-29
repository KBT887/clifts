import type { Exercise, Routine } from '../../db'
import { FULL_DAY_NAMES } from '../routine/days'

export function weeklyPlan(routines: Routine[], lifts: Pick<Exercise, 'id' | 'name' | 'trackingMode'>[]) {
  const byId = new Map(lifts.map(lift => [lift.id, lift]))
  return FULL_DAY_NAMES.map((day, i) => {
    const routine = routines.find(r => r.scheduleDays.includes(i))
    if (!routine) return [day + ' · Rest']
    const lines = routine.slots.toSorted((a, b) => a.order - b.order).map(slot => {
      const lift = byId.get(slot.exerciseId)
      const range = slot.repMin === slot.repMax ? slot.repMin : slot.repMin + '–' + slot.repMax
      const unit = lift?.trackingMode === 'seconds' ? 's' : 'reps'
      return (lift?.name ?? 'Unavailable lift') + ' · ' + slot.targetSets + ' × ' + range + ' ' + unit + ' · ' + slot.restSeconds + ' s rest'
    })
    return [day + ' · ' + routine.name, ...lines]
  })
}
