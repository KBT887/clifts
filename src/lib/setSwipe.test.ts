import { describe, expect, it } from 'vitest'
import {
  SET_SWIPE_EDGE_GUARD_PX,
  SET_SWIPE_FLICK_MIN_PX,
  SET_SWIPE_FLICK_VELOCITY,
  SET_SWIPE_MAX_PX,
  SET_SWIPE_THRESHOLD_PX,
  canStartSetSwipe,
  classifySetSwipe,
  dampSetSwipe,
  setSwipeProgress,
  shouldCommitSetSwipe,
} from './setSwipe'

describe('setSwipe live row swipe-to-complete math', () => {
  it('protects the left edge strip and blocks disabled or blank-weight sets', () => {
    expect(canStartSetSwipe({ clientX: SET_SWIPE_EDGE_GUARD_PX, sheetLeft: 0, disabled: false, hasWeight: true })).toBe(false)
    expect(canStartSetSwipe({ clientX: SET_SWIPE_EDGE_GUARD_PX + 1, sheetLeft: 0, disabled: false, hasWeight: true })).toBe(true)
    expect(canStartSetSwipe({ clientX: 140, sheetLeft: 0, disabled: true, hasWeight: true })).toBe(false)
    expect(canStartSetSwipe({ clientX: 140, sheetLeft: 0, disabled: false, hasWeight: false })).toBe(false)
  })

  it('distinguishes horizontal right swipes from vertical list scrolling and leftward drags', () => {
    expect(classifySetSwipe(5, 3)).toBe('pending')
    expect(classifySetSwipe(24, 4)).toBe('engage')
    expect(classifySetSwipe(-18, 2)).toBe('cancel')
    expect(classifySetSwipe(10, 18)).toBe('cancel')
  })

  it('tracks 1:1 up to threshold, damps smoothly past it, and commits on threshold or brisk flick', () => {
    expect(dampSetSwipe(0)).toBe(0)
    expect(dampSetSwipe(50)).toBe(50)
    expect(dampSetSwipe(SET_SWIPE_THRESHOLD_PX)).toBe(SET_SWIPE_THRESHOLD_PX)
    expect(dampSetSwipe(400)).toBeGreaterThan(SET_SWIPE_THRESHOLD_PX)
    expect(dampSetSwipe(400)).toBeLessThan(SET_SWIPE_MAX_PX)

    expect(setSwipeProgress(0)).toBe(0)
    expect(setSwipeProgress(SET_SWIPE_THRESHOLD_PX)).toBe(1)

    expect(shouldCommitSetSwipe({ distance: SET_SWIPE_THRESHOLD_PX, velocityX: 0.05 })).toBe(true)
    expect(shouldCommitSetSwipe({ distance: SET_SWIPE_FLICK_MIN_PX, velocityX: SET_SWIPE_FLICK_VELOCITY })).toBe(true)
    expect(shouldCommitSetSwipe({ distance: SET_SWIPE_FLICK_MIN_PX - 1, velocityX: 1.5 })).toBe(false)
    expect(shouldCommitSetSwipe({ distance: 40, velocityX: 0.1 })).toBe(false)
  })
})
