import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from '../data/equipment'
import { LIFTS } from '../data/lifts'
import { primaryEquipmentId } from './liftEquipment'

const VALID_IDS = new Set<string>(EQUIPMENT.map((e) => e.id))

describe('primaryEquipmentId', () => {
  it('resolves a valid equipment icon id for every built-in lift with equipment, and null for pure bodyweight', () => {
    for (const lift of LIFTS) {
      const id = primaryEquipmentId(lift)
      if (lift.requiredEquipment.length > 0) {
        expect(id, lift.id).toBe(lift.requiredEquipment[0])
        expect(VALID_IDS.has(id!), lift.id).toBe(true)
      } else {
        expect(id, lift.id).toBeNull()
      }
    }
  })

  it('falls back cleanly for custom lifts that omit requiredEquipment', () => {
    expect(primaryEquipmentId({ equipment: 'barbell', requiredEquipment: [] })).toBe('barbell')
    expect(primaryEquipmentId({ equipment: 'dumbbell', requiredEquipment: [] })).toBe('dumbbells')
    expect(primaryEquipmentId({ equipment: 'cable', requiredEquipment: [] })).toBe('cable_station')
    expect(primaryEquipmentId({ equipment: 'machine', requiredEquipment: [] })).toBeNull()
    expect(primaryEquipmentId({ equipment: 'bodyweight', requiredEquipment: [] })).toBeNull()
    expect(primaryEquipmentId(undefined)).toBeNull()
  })
})
