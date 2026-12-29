import { describe, expect, it } from 'vitest'
import { axisLabels } from './axisLabels'

const day = (m: number, d: number, y = 2026) => new Date(y, m, d, 12).getTime()

describe('axisLabels', () => {
  it('labels a one-month span by day, so the two ends differ', () => {
    const [a, b] = axisLabels(day(10, 21), day(11, 21))
    expect(a).not.toBe(b)
    expect(a).toMatch(/21/)
    expect(b).toMatch(/21/)
    const [c, d] = axisLabels(day(11, 2), day(11, 20))
    expect(c).not.toBe(d)
  })
  it('labels a long span by month and year', () => {
    const [a, b] = axisLabels(day(0, 5, 2025), day(11, 20, 2026))
    expect(a).toMatch(/2025/)
    expect(b).toMatch(/2026/)
  })
})
