import { EquipmentIcon } from '../../components/EquipmentIcon'
import type { Exercise } from '../../db'
import { primaryEquipmentId } from '../../lib/liftEquipment'

/** Mini barbell for the Progress header, loaded like a real bar: heavy 45 inside, lighter 25 outside, [25][45]---[45][25]. */
export function MiniBarbell() {
  return (
    <svg width="52" height="24" viewBox="0 0 52 24" aria-hidden="true" className="block shrink-0">
      <rect x="1" y="11" width="50" height="2.4" rx="1.2" fill="var(--hw-steel-mid)" />
      <rect x="6.5" y="6" width="4" height="12" rx="1" fill="var(--plate-green)" />
      <rect x="11.5" y="2" width="5.5" height="20" rx="1.2" fill="var(--plate-blue)" />
      <rect x="35" y="2" width="5.5" height="20" rx="1.2" fill="var(--plate-blue)" />
      <rect x="41.5" y="6" width="4" height="12" rx="1" fill="var(--plate-green)" />
    </svg>
  )
}

/** Icon beside the lift picker: the loaded barbell for barbell lifts, the lift's own equipment icon otherwise. */
export function LiftGlyph({ lift }: { lift: Pick<Exercise, 'requiredEquipment' | 'equipment'> | undefined }) {
  const id = primaryEquipmentId(lift)
  if (!id) return null
  if (id === 'barbell') return <MiniBarbell />
  return <EquipmentIcon id={id} size={32} />
}
