import { availableEquipment, canDo, type EquipmentId } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import type { Exercise, PlanDay } from '../db/schema'
import { guideKey } from '../screens/body/guide'

// Reviewed strength variations only. Each keeps its parent movement's tracking and equipment,
// plus the gear listed here. Guide categories alone don't capture bench or rack requirements.
export const variations: Record<string, [string, ...EquipmentId[]]> = {
  push_up: ['Clock Push-Up'],
  dumbbell_bench_press: ['Dumbbell Bench Press with Neutral Grip'],
  dumbbell_goblet_squat: ['Dumbbell Squat'],
  bodyweight_split_squat: ['Bodyweight Walking Lunge'],
  dumbbell_curl: ['Concentration Curls', 'flat_bench'],
  dumbbell_hammer_curl: ['Cross Body Hammer Curl'],
  cable_curl: ['Standing One-Arm Cable Curl'],
  cable_triceps_pushdown: ['Reverse Grip Triceps Pushdown'],
  crunch: ['Reverse Crunch'],
  cable_chest_fly: ['Low Cable Crossover'],
  barbell_bent_over_row: ['Reverse Grip Bent-Over Rows'],
}

export function guidePlan(days: PlanDay[], saved: Exercise[], equipment: readonly string[], hidden: ReadonlySet<string>) {
  const gym = availableEquipment(equipment)
  const choices = new Map<string, Exercise>()
  const used = new Set<string>()
  const updated = days.map(day => ({
    ...day,
    slots: day.slots.map(slot => {
      const parent = LIFTS.find(l => l.id === slot.exerciseId)
      const variant = variations[slot.exerciseId]
      if (!variant || !parent || used.has(parent.id)) return slot
      const [name, ...extra] = variant
      const existing = saved.find(l => [l.name, ...l.aliases].some(n => guideKey(n) === guideKey(name)))
      const lift: Exercise = existing ?? {
        ...parent, name, id: 'guide_' + parent.id, requiredEquipment: [...parent.requiredEquipment, ...extra],
        cues: null, aliases: [], isCustom: true,
      }
      if (hidden.has(lift.id) || hidden.has(parent.id) || !canDo(lift, gym) || !canDo(parent, gym) ||
          !extra.every(e => gym.has(e)) || lift.trackingMode === 'seconds' || lift.equipment !== parent.equipment ||
          lift.loadMode !== parent.loadMode || lift.primaryMuscles[0] !== parent.primaryMuscles[0] ||
          day.slots.some(other => other.exerciseId === lift.id)) return slot
      used.add(parent.id)
      choices.set(lift.id, lift)
      return { ...slot, exerciseId: lift.id }
    }),
  }))
  return { days: updated, choices }
}
