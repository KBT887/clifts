import { describe, expect, it } from 'vitest'
import { displayWeightIn, formatWeight, makeStoredWeight, type Unit } from './units'

describe('units', () => {
  it('135 lb toggled lb -> kg -> lb 10 times still shows 135 lb', () => {
    const w = makeStoredWeight(135, 'lb')
    let unit: Unit = 'lb'
    for (let i = 0; i < 10; i++) {
      unit = unit === 'lb' ? 'kg' : 'lb'
      formatWeight(w, unit)
    }
    expect(unit).toBe('lb')
    expect(formatWeight(w, 'lb')).toBe('135 lb')
    expect(w.weightKg).toBe(61.235)
  })
  it('converts to the other unit with sensible rounding', () => {
    expect(displayWeightIn(makeStoredWeight(135, 'lb'), 'kg')).toBe(61.25)
    expect(displayWeightIn(makeStoredWeight(100, 'kg'), 'lb')).toBe(220.5)
    expect(displayWeightIn(makeStoredWeight(62.5, 'kg'), 'kg')).toBe(62.5)
  })
})
