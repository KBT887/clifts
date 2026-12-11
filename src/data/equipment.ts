export const EQUIPMENT_CATEGORIES = [
  { id: 'free_weights', name: 'Free Weights' },
  { id: 'benches_racks', name: 'Benches & Racks' },
  { id: 'cables', name: 'Cables' },
  { id: 'machines', name: 'Machines' },
] as const
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number]['id']

export const EQUIPMENT = [
  { id: 'barbell', name: 'Barbell', category: 'free_weights', mostUsed: true },
  { id: 'dumbbells', name: 'Dumbbells', category: 'free_weights', mostUsed: true },
  { id: 'ez_bar', name: 'EZ curl bar', category: 'free_weights', mostUsed: false },
  { id: 'flat_bench', name: 'Flat bench', category: 'benches_racks', mostUsed: true },
  { id: 'adjustable_bench', name: 'Adjustable bench', category: 'benches_racks', mostUsed: true },
  { id: 'squat_rack', name: 'Squat rack', category: 'benches_racks', mostUsed: true },
  { id: 'pull_up_bar', name: 'Pull-up bar', category: 'benches_racks', mostUsed: true },
  { id: 'dip_bars', name: 'Dip bars', category: 'benches_racks', mostUsed: false },
  { id: 'back_extension_bench', name: 'Back extension bench', category: 'benches_racks', mostUsed: false },
  { id: 'cable_station', name: 'Cable station', category: 'cables', mostUsed: true },
  { id: 'lat_pulldown', name: 'Lat pulldown', category: 'cables', mostUsed: true },
  { id: 'cable_row', name: 'Seated cable row', category: 'cables', mostUsed: false },
  { id: 'leg_press', name: 'Leg press', category: 'machines', mostUsed: true },
  { id: 'leg_extension', name: 'Leg extension', category: 'machines', mostUsed: false },
  { id: 'leg_curl', name: 'Leg curl', category: 'machines', mostUsed: false },
  { id: 'chest_press_machine', name: 'Chest press machine', category: 'machines', mostUsed: false },
  { id: 'shoulder_press_machine', name: 'Shoulder press machine', category: 'machines', mostUsed: false },
  { id: 'pec_deck', name: 'Pec deck', category: 'machines', mostUsed: false },
  { id: 'smith_machine', name: 'Smith machine', category: 'machines', mostUsed: false },
  { id: 'calf_raise_machine', name: 'Calf raise machine', category: 'machines', mostUsed: false },
  { id: 'assisted_machine', name: 'Assisted pull-up and dip machine', category: 'machines', mostUsed: false },
] as const satisfies readonly { id: string; name: string; category: EquipmentCategory; mostUsed: boolean }[]
export type EquipmentId = (typeof EQUIPMENT)[number]['id']

const IDS: ReadonlySet<string> = new Set(EQUIPMENT.map((e) => e.id))

/** The checked ids that exist, plus what they imply (an adjustable bench also serves as a flat bench). */
export function availableEquipment(checked: readonly string[]): Set<EquipmentId> {
  const out = new Set(checked.filter((id): id is EquipmentId => IDS.has(id)))
  if (out.has('adjustable_bench')) out.add('flat_bench')
  return out
}

/** AND semantics: every required id must be available. Alternatives are separate lifts, never OR lists. */
export function canDo(lift: { requiredEquipment: readonly string[] }, available: ReadonlySet<string>): boolean {
  return lift.requiredEquipment.every((id) => available.has(id))
}
