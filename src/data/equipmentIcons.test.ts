import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from './equipment'
import icons from './equipmentIcons'

const LAYERS = ['tint', 'fine', 'frame', 'mass']

describe('equipment icons', () => {
  it('has exactly one icon per equipment id', () => {
    expect(Object.keys(icons).sort()).toEqual(EQUIPMENT.map((e) => e.id).sort())
  })

  it('gives every icon at least one layer, only from the four allowed', () => {
    for (const [id, icon] of Object.entries(icons)) {
      const keys = Object.keys(icon)
      expect(keys.length, id).toBeGreaterThan(0)
      for (const k of keys) expect(LAYERS, `${id}.${k}`).toContain(k)
    }
  })

  it('holds only non-empty SVG path data, 10,000 bytes at most in total', () => {
    let bytes = 0
    for (const [id, icon] of Object.entries(icons)) {
      for (const [layer, d] of Object.entries(icon)) {
        expect(d, `${id}.${layer}`).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9.,\-\s]+$/)
        bytes += new TextEncoder().encode(d).length
      }
    }
    expect(bytes).toBeLessThanOrEqual(10000)
  })
})
