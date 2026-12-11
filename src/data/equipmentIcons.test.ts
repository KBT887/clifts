import { describe, expect, it } from 'vitest'
import { EQUIPMENT, type EquipmentId } from './equipment'
import icons, { type PathSet } from './equipmentIcons'

const LAYERS = [
  'shadow', 'shroud', 'steelH', 'steelV', 'steelD', 'cable',
  'stackRest', 'stackActive', 'pad',
  'plateBlue', 'plateGreen', 'plateYellow', 'plateRed',
  'steelFront', 'bore', 'groove', 'edge',
] as const

const PLATE_LAYERS = new Set(['plateBlue', 'plateGreen', 'plateYellow', 'plateRed'])
const PLATE_ALLOWED_IDS: ReadonlySet<EquipmentId> = new Set(['barbell', 'ez_bar', 'squat_rack', 'leg_press', 'smith_machine'])
const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\-\s]+$/

function pathsOf(v: PathSet): readonly string[] {
  return typeof v === 'string' ? [v] : v
}

describe('equipment icons', () => {
  it('has exactly one icon per equipment id', () => {
    expect(Object.keys(icons).sort()).toEqual(EQUIPMENT.map((e) => e.id).sort())
  })

  it('gives every icon at least one layer, only from the allowed material layers', () => {
    for (const [id, icon] of Object.entries(icons)) {
      const keys = Object.keys(icon)
      expect(keys.length, id).toBeGreaterThan(0)
      for (const k of keys) expect(LAYERS, `${id}.${k}`).toContain(k)
    }
  })

  it('restricts bumper plate colours strictly to plate-loaded equipment (Direction E)', () => {
    for (const [id, icon] of Object.entries(icons)) {
      const usesPlateColour = Object.keys(icon).some((k) => PLATE_LAYERS.has(k))
      if (usesPlateColour) {
        expect(PLATE_ALLOWED_IDS.has(id as EquipmentId), `${id} should stay monochrome`).toBe(true)
      }
    }
  })

  it('holds only non-empty SVG path data within the lazy chunk path budget', () => {
    let bytes = 0
    for (const [id, icon] of Object.entries(icons)) {
      for (const [layer, val] of Object.entries(icon)) {
        const list = pathsOf(val as PathSet)
        expect(list.length, `${id}.${layer}`).toBeGreaterThan(0)
        for (const d of list) {
          expect(d, `${id}.${layer}`).toMatch(PATH_RE)
          bytes += new TextEncoder().encode(d).length
        }
      }
    }
    expect(bytes).toBeLessThanOrEqual(45000)
  })
})
