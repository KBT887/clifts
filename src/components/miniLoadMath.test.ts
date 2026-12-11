import { describe, expect, it } from 'vitest'
import { bumperPlateSpec, cablePinPlate, dumbbellSize } from './miniLoadMath'

describe('dumbbellSize', () => {
  it('returns the balanced medium profile when weight is unset or non-positive', () => {
    expect(dumbbellSize(undefined, 'lb')).toEqual({ headW: 10.2, headH: 23, capW: 1.8, bev: 2.2 })
    expect(dumbbellSize(0, 'kg')).toEqual({ headW: 10.2, headH: 23, capW: 1.8, bev: 2.2 })
  })

  it('scales head proportions across light, medium and heavy tiers in both units', () => {
    const light = dumbbellSize(15, 'lb')
    const med = dumbbellSize(55, 'lb')
    const heavy = dumbbellSize(90, 'lb')
    expect(light.headH).toBeLessThan(med.headH)
    expect(med.headH).toBeLessThan(heavy.headH)
    expect(dumbbellSize(10, 'kg')).toEqual(light)
    expect(dumbbellSize(24, 'kg')).toEqual(med)
    expect(dumbbellSize(40, 'kg')).toEqual(heavy)
  })
})

describe('cablePinPlate', () => {
  it('returns undefined when weight is unset or non-positive', () => {
    expect(cablePinPlate(undefined, 'lb')).toBeUndefined()
    expect(cablePinPlate(0, 'lb')).toBeUndefined()
  })

  it('maps light, medium and heavy stack loads to plates 1..5 in both units', () => {
    expect(cablePinPlate(15, 'lb')).toBe(1)
    expect(cablePinPlate(50, 'lb')).toBe(2)
    expect(cablePinPlate(85, 'lb')).toBe(3)
    expect(cablePinPlate(115, 'lb')).toBe(4)
    expect(cablePinPlate(140, 'lb')).toBe(5)
    expect(cablePinPlate(7.5, 'kg')).toBe(1)
    expect(cablePinPlate(22.5, 'kg')).toBe(2)
    expect(cablePinPlate(62.5, 'kg')).toBe(5)
  })
})

describe('bumperPlateSpec', () => {
  it('maps standard competition bumper weights in lb and kg to their Direction E plate tokens', () => {
    expect(bumperPlateSpec(55, 'lb').fillVar).toBe('--plate-red')
    expect(bumperPlateSpec(45, 'lb').fillVar).toBe('--plate-blue')
    expect(bumperPlateSpec(35, 'lb').fillVar).toBe('--plate-yellow')
    expect(bumperPlateSpec(25, 'lb').fillVar).toBe('--plate-green')
    expect(bumperPlateSpec(10, 'lb')).toMatchObject({ fillVar: '--plate-white', white: true })
    expect(bumperPlateSpec(5, 'lb').fillVar).toBe('--plate-change')
    expect(bumperPlateSpec(2.5, 'lb').fillVar).toBe('--plate-change')

    expect(bumperPlateSpec(25, 'kg').fillVar).toBe('--plate-red')
    expect(bumperPlateSpec(20, 'kg').fillVar).toBe('--plate-blue')
    expect(bumperPlateSpec(15, 'kg').fillVar).toBe('--plate-yellow')
    expect(bumperPlateSpec(10, 'kg').fillVar).toBe('--plate-green')
    expect(bumperPlateSpec(5, 'kg')).toMatchObject({ fillVar: '--plate-white', white: true })
    expect(bumperPlateSpec(2.5, 'kg').fillVar).toBe('--plate-change')
    expect(bumperPlateSpec(1.25, 'kg').fillVar).toBe('--plate-change')
  })

  it('keeps custom or fractional plates strictly on neutral --plate-change', () => {
    expect(bumperPlateSpec(1.25, 'lb').fillVar).toBe('--plate-change')
    expect(bumperPlateSpec(0.5, 'kg').fillVar).toBe('--plate-change')
    expect(bumperPlateSpec(45, 'lb').radius).toBeGreaterThan(bumperPlateSpec(2.5, 'lb').radius)
  })
})
