import { describe, expect, it } from 'vitest'
import { stepScore } from './setStep'

describe('stepScore', () => {
  it('steps rep sets by 1 and stops at 100', () => {
    expect(stepScore(8, 1, false)).toBe(9)
    expect(stepScore(1, -1, false)).toBe(1)
    expect(stepScore(100, 1, false)).toBe(100)
  })

  it('steps timed holds by 5 seconds and never clamps a 120 s hold down to 100', () => {
    expect(stepScore(120, 1, true)).toBe(125)
    expect(stepScore(120, -1, true)).toBe(115)
    expect(stepScore(598, 1, true)).toBe(600)
    expect(stepScore(3, -1, true)).toBe(1)
  })
})
