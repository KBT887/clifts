import type { EquipmentId } from '../data/equipment'
import type { Exercise } from '../db'

/** Primary equipment icon id for a lift, or null for pure bodyweight / unmapped custom lifts. */
export function primaryEquipmentId(lift: Pick<Exercise, 'requiredEquipment' | 'equipment'> | undefined): EquipmentId | null {
  if (!lift) return null
  if (lift.requiredEquipment.length > 0) return lift.requiredEquipment[0]
  if (lift.equipment === 'barbell') return 'barbell'
  if (lift.equipment === 'dumbbell') return 'dumbbells'
  if (lift.equipment === 'cable') return 'cable_station'
  return null
}
