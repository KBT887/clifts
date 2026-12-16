import { describe, expect, it } from 'vitest'
import {
  LIFT_SWIPE_DEADZONE_PX,
  LIFT_SWIPE_EDGE_GUARD_PX,
  LIFT_SWIPE_FLICK_MIN_PX,
  LIFT_SWIPE_FLICK_VELOCITY,
  LIFT_SWIPE_MAX_OFFSET,
  LIFT_SWIPE_THRESHOLD_PX,
  canStartLiftSwipe,
  classifyLiftSwipe,
  dampLiftSwipe,
  shouldCommitLiftSwipe,
} from './liftSwipe'

describe('liftSwipe live stage horizontal gesture math', () => {
  it('leaves the <= 40 px left-edge strip to Sheet swipe-back and blocks disabled or single-lift sessions', () => {
    expect(canStartLiftSwipe({ clientX: LIFT_SWIPE_EDGE_GUARD_PX, sheetLeft: 0, disabled: false, liftCount: 5 })).toBe(false)
    expect(canStartLiftSwipe({ clientX: LIFT_SWIPE_EDGE_GUARD_PX + 1, sheetLeft: 0, disabled: false, liftCount: 5 })).toBe(true)
    expect(canStartLiftSwipe({ clientX: 60, sheetLeft: 20, disabled: false, liftCount: 5 })).toBe(false)
    expect(canStartLiftSwipe({ clientX: 61, sheetLeft: 20, disabled: false, liftCount: 5 })).toBe(true)
    expect(canStartLiftSwipe({ clientX: 200, sheetLeft: 0, disabled: true, liftCount: 5 })).toBe(false)
    expect(canStartLiftSwipe({ clientX: 200, sheetLeft: 0, disabled: false, liftCount: 1 })).toBe(false)
    expect(canStartLiftSwipe({ clientX: 200, sheetLeft: 0, disabled: false, liftCount: 0 })).toBe(false)
  })

  it('classifies horizontal left/right drags as engage, vertical scrolling as cancel, and small jitter as pending', () => {
    expect(classifyLiftSwipe(0, 0)).toBe('pending')
    expect(classifyLiftSwipe(LIFT_SWIPE_DEADZONE_PX - 1, 2)).toBe('pending')
    expect(classifyLiftSwipe(-(LIFT_SWIPE_DEADZONE_PX - 1), -2)).toBe('pending')
    expect(classifyLiftSwipe(-24, 5)).toBe('engage')
    expect(classifyLiftSwipe(24, -5)).toBe('engage')
    expect(classifyLiftSwipe(8, 18)).toBe('cancel')
    expect(classifyLiftSwipe(-8, -18)).toBe('cancel')
    // Diagonal below 1.4 ratio stays cancelled once vertical travel clears deadzone
    expect(classifyLiftSwipe(18, 16)).toBe('cancel')
    expect(classifyLiftSwipe(-18, 16)).toBe('cancel')
  })

  it('tracks 1:1 up to threshold when allowed, caps below max offset, and rubber-bands softly at boundaries', () => {
    expect(dampLiftSwipe(0, { canPrev: true, canNext: true })).toBe(0)
    expect(dampLiftSwipe(-40, { canPrev: true, canNext: true })).toBe(-40)
    expect(dampLiftSwipe(40, { canPrev: true, canNext: true })).toBe(40)
    expect(dampLiftSwipe(-LIFT_SWIPE_THRESHOLD_PX, { canPrev: true, canNext: true })).toBe(-LIFT_SWIPE_THRESHOLD_PX)

    const farLeft = dampLiftSwipe(-400, { canPrev: true, canNext: true })
    expect(farLeft).toBeLessThan(-LIFT_SWIPE_THRESHOLD_PX)
    expect(farLeft).toBeGreaterThan(-LIFT_SWIPE_MAX_OFFSET)

    const farRight = dampLiftSwipe(400, { canPrev: true, canNext: true })
    expect(farRight).toBeGreaterThan(LIFT_SWIPE_THRESHOLD_PX)
    expect(farRight).toBeLessThan(LIFT_SWIPE_MAX_OFFSET)

    // Rubber-banding at first lift (cannot swipe right to prev) and last lift (cannot swipe left to next)
    const blockedPrev = dampLiftSwipe(120, { canPrev: false, canNext: true })
    expect(blockedPrev).toBeGreaterThan(0)
    expect(blockedPrev).toBeLessThan(24)

    const blockedNext = dampLiftSwipe(-120, { canPrev: true, canNext: false })
    expect(blockedNext).toBeLessThan(0)
    expect(blockedNext).toBeGreaterThan(-24)
  })

  it('commits +1 on left swipe, -1 on right swipe, and snaps back on short drag or blocked boundary', () => {
    // Threshold commits
    expect(shouldCommitLiftSwipe({ dx: -LIFT_SWIPE_THRESHOLD_PX, velocityX: -0.05, canPrev: true, canNext: true })).toBe(1)
    expect(shouldCommitLiftSwipe({ dx: LIFT_SWIPE_THRESHOLD_PX, velocityX: 0.05, canPrev: true, canNext: true })).toBe(-1)

    // Brisk flick commits
    expect(
      shouldCommitLiftSwipe({ dx: -LIFT_SWIPE_FLICK_MIN_PX, velocityX: -LIFT_SWIPE_FLICK_VELOCITY, canPrev: true, canNext: true }),
    ).toBe(1)
    expect(
      shouldCommitLiftSwipe({ dx: LIFT_SWIPE_FLICK_MIN_PX, velocityX: LIFT_SWIPE_FLICK_VELOCITY, canPrev: true, canNext: true }),
    ).toBe(-1)

    // Too short even on fast flick, or too slow below threshold
    expect(shouldCommitLiftSwipe({ dx: -(LIFT_SWIPE_FLICK_MIN_PX - 1), velocityX: -1.2, canPrev: true, canNext: true })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: LIFT_SWIPE_FLICK_MIN_PX - 1, velocityX: 1.2, canPrev: true, canNext: true })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: -40, velocityX: -0.1, canPrev: true, canNext: true })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: 40, velocityX: 0.1, canPrev: true, canNext: true })).toBe(0)
    // Opposing velocity on short drag does not commit
    expect(shouldCommitLiftSwipe({ dx: -36, velocityX: 0.8, canPrev: true, canNext: true })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: 36, velocityX: -0.8, canPrev: true, canNext: true })).toBe(0)

    // Blocked at boundaries
    expect(shouldCommitLiftSwipe({ dx: -120, velocityX: -1.0, canPrev: true, canNext: false })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: 120, velocityX: 1.0, canPrev: false, canNext: true })).toBe(0)
    expect(shouldCommitLiftSwipe({ dx: 0, velocityX: 0, canPrev: true, canNext: true })).toBe(0)
  })
})
