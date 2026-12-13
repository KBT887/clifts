import { describe, expect, it } from 'vitest'
import {
  PTR_MAX_PULL,
  PTR_THRESHOLD,
  canStartPullRefresh,
  dampPullDistance,
  pullProgress,
} from './pullToRefresh'

describe('pullToRefresh physics and guards', () => {
  it('applies smooth monotonic rubber-band damping that never exceeds PTR_MAX_PULL', () => {
    expect(dampPullDistance(-20)).toBe(0)
    expect(dampPullDistance(0)).toBe(0)

    const small = dampPullDistance(40)
    const arming = dampPullDistance(130)
    const huge = dampPullDistance(5000)

    expect(small).toBeGreaterThan(20)
    expect(small).toBeLessThan(PTR_THRESHOLD)
    expect(arming).toBeGreaterThanOrEqual(PTR_THRESHOLD)
    expect(huge).toBeGreaterThan(arming)
    expect(huge).toBeLessThan(PTR_MAX_PULL)
  })

  it('normalizes pullProgress cleanly to [0, 1]', () => {
    expect(pullProgress(0)).toBe(0)
    expect(pullProgress(-10)).toBe(0)
    expect(pullProgress(PTR_THRESHOLD / 2)).toBeCloseTo(0.5, 5)
    expect(pullProgress(PTR_THRESHOLD)).toBe(1)
    expect(pullProgress(PTR_THRESHOLD * 2)).toBe(1)
  })

  it('allows starting only at scrollTop <= 0 with no active modal, disable flag, or in-flight refresh', () => {
    expect(canStartPullRefresh({ disabled: false, refreshing: false, scrollTop: 0, hasOpenDialog: false })).toBe(true)
    expect(canStartPullRefresh({ disabled: true, refreshing: false, scrollTop: 0, hasOpenDialog: false })).toBe(false)
    expect(canStartPullRefresh({ disabled: false, refreshing: true, scrollTop: 0, hasOpenDialog: false })).toBe(false)
    expect(canStartPullRefresh({ disabled: false, refreshing: false, scrollTop: 12, hasOpenDialog: false })).toBe(false)
    expect(canStartPullRefresh({ disabled: false, refreshing: false, scrollTop: 0, hasOpenDialog: true })).toBe(false)
  })
})
