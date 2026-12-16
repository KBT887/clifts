import { describe, expect, it } from 'vitest'
import {
  PTR_CLAIM_SLOP,
  PTR_DEADZONE,
  PTR_MAX_PULL,
  PTR_THRESHOLD,
  canStartPullRefresh,
  dampPullDistance,
  isAtScrollTop,
  pullProgress,
  resolvePullIntent,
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

  it('treats the iOS rubber band (negative) and sub-pixel scrollTop as the top', () => {
    expect(isAtScrollTop(0)).toBe(true)
    expect(isAtScrollTop(-42)).toBe(true)
    expect(isAtScrollTop(0.5)).toBe(true)
    expect(isAtScrollTop(1)).toBe(false)
    expect(isAtScrollTop(300)).toBe(false)
    expect(canStartPullRefresh({ disabled: false, refreshing: false, scrollTop: -18, hasOpenDialog: false })).toBe(true)
    expect(canStartPullRefresh({ disabled: false, refreshing: false, scrollTop: 0.33, hasOpenDialog: false })).toBe(true)
  })

  it('claims a downward touch well before the visual deadzone so iOS never starts its native pan', () => {
    expect(PTR_CLAIM_SLOP).toBeLessThan(PTR_DEADZONE)
    expect(resolvePullIntent({ dx: 0, dy: PTR_CLAIM_SLOP, scrollTop: 0 })).toBe('claim')
    expect(resolvePullIntent({ dx: 1, dy: 4.5, scrollTop: 0 })).toBe('claim')
    expect(resolvePullIntent({ dx: 3, dy: 3, scrollTop: 0, slop: 3 })).toBe('claim')
    expect(resolvePullIntent({ dx: 0, dy: 6, scrollTop: -12 })).toBe('claim')
  })

  it('leaves tap jitter alone (a prevented touchmove cancels the tap on iOS)', () => {
    expect(resolvePullIntent({ dx: 0, dy: 0, scrollTop: 0 })).toBe('pending')
    expect(resolvePullIntent({ dx: 1.2, dy: 2.5, scrollTop: 0 })).toBe('pending')
    expect(resolvePullIntent({ dx: -1, dy: -2, scrollTop: 0 })).toBe('pending')
  })

  it('releases upward, horizontal, and scrolled-down gestures to native scrolling', () => {
    expect(resolvePullIntent({ dx: 0, dy: -6, scrollTop: 0 })).toBe('release')
    expect(resolvePullIntent({ dx: -9, dy: 2, scrollTop: 0 })).toBe('release')
    expect(resolvePullIntent({ dx: 8, dy: 7, scrollTop: 0 })).toBe('release')
    expect(resolvePullIntent({ dx: 0, dy: 40, scrollTop: 120 })).toBe('release')
    // Scrolled content releases even before the slop is reached.
    expect(resolvePullIntent({ dx: 0, dy: 1, scrollTop: 2 })).toBe('release')
  })

  it('keeps the mouse path on the visual deadzone', () => {
    expect(resolvePullIntent({ dx: 0, dy: 6, scrollTop: 0, slop: PTR_DEADZONE })).toBe('pending')
    expect(resolvePullIntent({ dx: 0, dy: 12, scrollTop: 0, slop: PTR_DEADZONE })).toBe('claim')
  })
})
