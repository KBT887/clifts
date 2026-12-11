import { EQUIPMENT, type EquipmentId } from './equipment'

/** The three gyms offered in onboarding step 3. Each is seeded as a Gym Profile (same id) on first boot. */
export const GYM_PRESETS: readonly { id: string; name: string; blurb: string; equipmentIds: readonly EquipmentId[] }[] = [
  { id: 'gym_commercial', name: 'Commercial Gym', blurb: 'Full commercial gym', equipmentIds: EQUIPMENT.map((e) => e.id) },
  { id: 'gym_home', name: 'Home Gym', blurb: 'Barbell, rack and bench', equipmentIds: ['barbell', 'squat_rack', 'flat_bench'] },
  { id: 'gym_travel', name: 'Hotel / Travel', blurb: 'Dumbbells and bench only', equipmentIds: ['dumbbells', 'adjustable_bench'] },
]
