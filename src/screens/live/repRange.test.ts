import { describe, expect, it } from 'vitest'
import { repRangeLabel, weightCardText } from './repRange'

describe('repRangeLabel', () => {
  it('formats rep ranges, single targets, timed ranges and a temporary bonus', () => {
    expect(repRangeLabel({ repMin: 5, repMax: 8, tempRepMaxBonus: 0 }, false)).toBe('5–8 reps')
    expect(repRangeLabel({ repMin: 8, repMax: 8, tempRepMaxBonus: 0 }, false)).toBe('8 reps')
    expect(repRangeLabel({ repMin: 30, repMax: 45, tempRepMaxBonus: 0 }, true)).toBe('30–45s')
    expect(repRangeLabel({ repMin: 5, repMax: 8, tempRepMaxBonus: 1 }, false)).toBe('5–9 reps (+1)')
    expect(repRangeLabel({ repMin: 30, repMax: 45, tempRepMaxBonus: 5 }, true)).toBe('30–50s (+5s)')
  })
})

describe('weightCardText', () => {
  it('splits barbell and plate-step hints into a title and a short step', () => {
    expect(weightCardText('lb, 5 lb steps', 'lb', true)).toEqual({ title: 'Total lb', step: '5 lb' })
    expect(weightCardText('kg, 2.5 kg steps', 'kg', false)).toEqual({ title: 'Weight kg', step: '2.5 kg' })
  })
  it('keeps per hand, bodyweight and assistance details', () => {
    expect(weightCardText('lb per hand', 'lb', false)).toEqual({ title: 'Weight lb', step: 'per hand' })
    expect(weightCardText('kg, 0 = BW', 'kg', false)).toEqual({ title: 'Weight kg', step: '0 = BW' })
    expect(weightCardText('lb assistance', 'lb', false)).toEqual({ title: 'Weight lb', step: 'assistance' })
  })
  it('falls back to the default step when no gym is loaded', () => {
    expect(weightCardText(null, 'lb', true)).toEqual({ title: 'Total lb', step: '5 lb' })
    expect(weightCardText(null, 'kg', false)).toEqual({ title: 'Weight kg', step: '2.5 kg' })
  })
})
