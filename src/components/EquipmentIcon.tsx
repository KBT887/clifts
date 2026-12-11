import type { EquipmentId } from '../data/equipment'
import { EQUIPMENT_ICON_PATHS } from '../data/equipmentIcons'

export function EquipmentIcon({ id, size = 24 }: { id: EquipmentId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={EQUIPMENT_ICON_PATHS[id]} />
    </svg>
  )
}
