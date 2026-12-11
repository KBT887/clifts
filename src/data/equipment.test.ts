import { describe, expect, it } from 'vitest'
import { EQUIPMENT, EQUIPMENT_CATEGORIES, availableEquipment, canDo } from './equipment'

describe('equipment list', () => {
  it('has 21 unique items, each in a known category, in category order', () => {
    expect(EQUIPMENT).toHaveLength(21)
    expect(new Set(EQUIPMENT.map((e) => e.id)).size).toBe(21)
    const order = EQUIPMENT_CATEGORIES.map((c) => c.id as string)
    const idx = EQUIPMENT.map((e) => order.indexOf(e.category))
    expect(idx.every((i) => i >= 0)).toBe(true)
    expect(idx).toEqual([...idx].sort((a, b) => a - b))
  })
})

describe('availableEquipment', () => {
  it('lets an adjustable bench stand in for a flat bench', () => {
    expect([...availableEquipment(['adjustable_bench'])].sort()).toEqual(['adjustable_bench', 'flat_bench'])
  })
  it('does not imply the reverse', () => {
    expect([...availableEquipment(['flat_bench'])]).toEqual(['flat_bench'])
  })
  it('ignores unknown ids', () => {
    expect([...availableEquipment(['barbell', 'jetpack', ''])]).toEqual(['barbell'])
  })
})

describe('canDo', () => {
  const have = availableEquipment(['barbell', 'flat_bench'])
  it('needs nothing for an empty requirement', () => {
    expect(canDo({ requiredEquipment: [] }, new Set())).toBe(true)
  })
  it('requires every id (AND), not any', () => {
    expect(canDo({ requiredEquipment: ['barbell', 'flat_bench'] }, have)).toBe(true)
    expect(canDo({ requiredEquipment: ['barbell', 'squat_rack'] }, have)).toBe(false)
  })
})
