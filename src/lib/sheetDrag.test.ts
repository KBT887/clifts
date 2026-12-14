import { describe, expect, it } from 'vitest'
import {
  SHEET_DRAG_DISMISS_MAX_PX,
  SHEET_DRAG_DISMISS_MIN_PX,
  SHEET_DRAG_FLICK_MIN_PX,
  SHEET_DRAG_FLICK_VELOCITY,
  SHEET_DRAG_UP_MAX_PX,
  canStartSheetDrag,
  classifySheetDrag,
  sheetDismissThreshold,
  sheetDragOffset,
  shouldCommitSheetDismiss,
} from './sheetDrag'

describe('sheetDrag vertical pull-to-dismiss math', () => {
  it('blocks full-screen and non-topmost sheets, and respects scrollTop when outside grab handle', () => {
    expect(canStartSheetDrag({ full: true, isTopmost: true, fromHandle: true, scrollTop: 0 })).toBe(false)
    expect(canStartSheetDrag({ full: false, isTopmost: false, fromHandle: true, scrollTop: 0 })).toBe(false)
    expect(canStartSheetDrag({ full: false, isTopmost: true, fromHandle: true, scrollTop: 120 })).toBe(true)
    expect(canStartSheetDrag({ full: false, isTopmost: true, fromHandle: false, scrollTop: 0 })).toBe(true)
    expect(canStartSheetDrag({ full: false, isTopmost: true, fromHandle: false, scrollTop: 24 })).toBe(false)
  })

  it('distinguishes downward dismiss drags from horizontal edge-swipes and content scrolling', () => {
    expect(classifySheetDrag(3, 4, true)).toBe('pending')
    expect(classifySheetDrag(4, 18, true)).toBe('engage')
    expect(classifySheetDrag(4, 18, false)).toBe('engage')
    // Horizontal movement cancels vertical drag so left-edge swipe-back wins cleanly.
    expect(classifySheetDrag(16, 6, true)).toBe('cancel')
    // Upward pull inside sheet content cancels so normal scrolling works natively.
    expect(classifySheetDrag(0, -18, false)).toBe('cancel')
    // Upward pull on grab handle engages rubber-band resistance instead of a hard wall.
    expect(classifySheetDrag(0, -18, true)).toBe('engage')
  })

  it('tracks downward 1:1 and applies smooth asymptotic upward damping', () => {
    expect(sheetDragOffset(0)).toBe(0)
    expect(sheetDragOffset(84)).toBe(84)
    const upSmall = sheetDragOffset(-20)
    const upLarge = sheetDragOffset(-300)
    expect(upSmall).toBeLessThan(0)
    expect(upLarge).toBeLessThan(upSmall)
    expect(Math.abs(upLarge)).toBeLessThan(SHEET_DRAG_UP_MAX_PX)
  })

  it('bounds dismiss threshold and commits on distance or brisk downward flick', () => {
    expect(sheetDismissThreshold(200)).toBe(SHEET_DRAG_DISMISS_MIN_PX)
    expect(sheetDismissThreshold(900)).toBe(SHEET_DRAG_DISMISS_MAX_PX)
    const threshold = sheetDismissThreshold(500)
    expect(shouldCommitSheetDismiss({ distance: threshold, velocityY: 0.05, threshold })).toBe(true)
    expect(shouldCommitSheetDismiss({ distance: SHEET_DRAG_FLICK_MIN_PX, velocityY: SHEET_DRAG_FLICK_VELOCITY, threshold })).toBe(true)
    expect(shouldCommitSheetDismiss({ distance: SHEET_DRAG_FLICK_MIN_PX - 1, velocityY: 1.5, threshold })).toBe(false)
    expect(shouldCommitSheetDismiss({ distance: 45, velocityY: 0.1, threshold })).toBe(false)
  })
})
