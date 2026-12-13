import { describe, expect, it } from 'vitest'
import {
  MAX_HEIGHT_CM,
  MIN_HEIGHT_CM,
  cleanHeightCm,
  cleanHeightUnit,
  cmToFeetInches,
  defaultHeightUnit,
  feetInchesToCm,
  formatHeight,
  parseHeightCm,
} from './height'

describe('height conversions and formatting', () => {
  it('converts cm to feet/inches and back cleanly', () => {
    expect(cmToFeetInches(180)).toEqual({ feet: 5, inches: 11 })
    expect(cmToFeetInches(182.9)).toEqual({ feet: 6, inches: 0 })
    expect(cmToFeetInches(165.1)).toEqual({ feet: 5, inches: 5 })

    expect(feetInchesToCm(5, 11)).toBe(180.3)
    expect(feetInchesToCm(5, 10)).toBe(177.8)
    expect(feetInchesToCm(6, 0)).toBe(182.9)
    expect(cmToFeetInches(feetInchesToCm(5, 11))).toEqual({ feet: 5, inches: 11 })
  })

  it('formats height in cm or ft/in', () => {
    expect(formatHeight(180, 'cm')).toBe('180 cm')
    expect(formatHeight(180.3, 'cm')).toBe('180.3 cm')
    expect(formatHeight(180.3, 'ft_in')).toBe('5 ft 11 in')
    expect(formatHeight(182.9, 'ft_in')).toBe('6 ft 0 in')
  })

  it('derives default height unit from weight unit system', () => {
    expect(defaultHeightUnit('lb')).toBe('ft_in')
    expect(defaultHeightUnit('kg')).toBe('cm')
  })
})

describe('parseHeightCm', () => {
  it('accepts blank inputs as empty', () => {
    expect(parseHeightCm({ unit: 'cm', cm: '' })).toEqual({ empty: true, cm: null })
    expect(parseHeightCm({ unit: 'cm', cm: '   ' })).toEqual({ empty: true, cm: null })
    expect(parseHeightCm({ unit: 'ft_in', feet: '', inches: '' })).toEqual({ empty: true, cm: null })
  })

  it('parses valid cm inputs and rejects out-of-range or non-numeric values', () => {
    expect(parseHeightCm({ unit: 'cm', cm: '180' })).toEqual({ empty: false, cm: 180 })
    expect(parseHeightCm({ unit: 'cm', cm: '175,5' })).toEqual({ empty: false, cm: 175.5 })
    expect(parseHeightCm({ unit: 'cm', cm: String(MIN_HEIGHT_CM) })).toEqual({ empty: false, cm: MIN_HEIGHT_CM })
    expect(parseHeightCm({ unit: 'cm', cm: String(MAX_HEIGHT_CM) })).toEqual({ empty: false, cm: MAX_HEIGHT_CM })
    expect(parseHeightCm({ unit: 'cm', cm: '99.9' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'cm', cm: '250.1' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'cm', cm: 'abc' })).toHaveProperty('error')
  })

  it('parses valid ft/in inputs and rejects out-of-range values', () => {
    expect(parseHeightCm({ unit: 'ft_in', feet: '5', inches: '11' })).toEqual({ empty: false, cm: 180.3 })
    expect(parseHeightCm({ unit: 'ft_in', feet: '6', inches: '' })).toEqual({ empty: false, cm: 182.9 })
    expect(parseHeightCm({ unit: 'ft_in', feet: '', inches: '10' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'ft_in', feet: '2', inches: '10' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'ft_in', feet: '9', inches: '0' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'ft_in', feet: '5', inches: '12' })).toHaveProperty('error')
    expect(parseHeightCm({ unit: 'ft_in', feet: '3', inches: '0' })).toHaveProperty('error') // 91.4 cm < 100 cm
    expect(parseHeightCm({ unit: 'ft_in', feet: '8', inches: '6' })).toHaveProperty('error') // 259.1 cm > 250 cm
  })
})

describe('cleanHeightCm and cleanHeightUnit', () => {
  it('sanitizes stored values safely', () => {
    expect(cleanHeightCm(180)).toBe(180)
    expect(cleanHeightCm(180.34)).toBe(180.3)
    expect(cleanHeightCm(99)).toBeNull()
    expect(cleanHeightCm(251)).toBeNull()
    expect(cleanHeightCm(NaN)).toBeNull()
    expect(cleanHeightCm('180')).toBeNull()
    expect(cleanHeightCm(null)).toBeNull()

    expect(cleanHeightUnit('ft_in')).toBe('ft_in')
    expect(cleanHeightUnit('cm')).toBe('cm')
    expect(cleanHeightUnit('in')).toBeUndefined()
    expect(cleanHeightUnit(null)).toBeUndefined()
  })
})
