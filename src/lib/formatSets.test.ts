import { describe, expect, it } from 'vitest'
import { formatSets } from './formatSets'

describe('formatSets', () => {
  it('rounds half-set volume to whole sets for display', () => {
    expect(formatSets(20.5)).toBe(21)
    expect(formatSets(0.5)).toBe(1)
    expect(formatSets(3.5)).toBe(4)
    expect(formatSets(3)).toBe(3)
    expect(formatSets(0)).toBe(0)
  })
})
