import { describe, expect, it } from 'vitest'
import { elapsedLabel, formatElapsed } from './liveExtras'

describe('formatElapsed', () => {
  it('shows m:ss under an hour and h:mm:ss after', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(65_000)).toBe('1:05')
    expect(formatElapsed(3_599_999)).toBe('59:59')
    expect(formatElapsed(3_600_000)).toBe('1:00:00')
    expect(formatElapsed(3_725_000)).toBe('1:02:05')
  })
  it('never goes negative (clock set back)', () => {
    expect(formatElapsed(-5000)).toBe('0:00')
  })
})

describe('elapsedLabel', () => {
  it('uses whole minutes', () => {
    expect(elapsedLabel(12 * 60_000 + 40_000)).toBe('Elapsed 12 minutes')
    expect(elapsedLabel(60_000)).toBe('Elapsed 1 minute')
  })
})
