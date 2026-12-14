import { describe, expect, it } from 'vitest'
import {
  EDGE_DISMISS_MAX_PX,
  EDGE_FLICK_MIN_PX,
  EDGE_FLICK_VELOCITY,
  EDGE_STEP_ARM_PX,
  EDGE_STEP_MAX_PULL,
  EDGE_ZONE_PX,
  canStartEdgeSwipe,
  clampIndicatorY,
  classifyEdgeGesture,
  dampEdgePull,
  edgeDismissThreshold,
  edgeProgress,
  shouldCommitEdgeSwipe,
} from './edgeSwipe'

describe('edgeSwipe gesture math', () => {
  it('permits starting only within the left edge zone on the topmost enabled sheet', () => {
    expect(canStartEdgeSwipe({ clientX: 8, sheetLeft: 0, full: true, disabled: false, isTopmost: true })).toBe(true)
    expect(canStartEdgeSwipe({ clientX: EDGE_ZONE_PX, sheetLeft: 0, full: false, disabled: false, isTopmost: true })).toBe(true)
    expect(canStartEdgeSwipe({ clientX: EDGE_ZONE_PX + 1, sheetLeft: 0, full: false, disabled: false, isTopmost: true })).toBe(false)
    // Centered sheet on tablet/desktop (sheetLeft = 124) accepts swipes from its own left edge too.
    expect(canStartEdgeSwipe({ clientX: 140, sheetLeft: 124, full: false, disabled: false, isTopmost: true })).toBe(true)
    // Non-topmost or disabled sheets never capture.
    expect(canStartEdgeSwipe({ clientX: 8, sheetLeft: 0, full: true, disabled: false, isTopmost: false })).toBe(false)
    expect(canStartEdgeSwipe({ clientX: 8, sheetLeft: 0, full: true, disabled: true, isTopmost: true })).toBe(false)
  })

  it('distinguishes horizontal right edge swipes from vertical scrolls and leftward drags', () => {
    expect(classifyEdgeGesture(4, 3)).toBe('pending')
    expect(classifyEdgeGesture(18, 2)).toBe('engage')
    expect(classifyEdgeGesture(20, 14)).toBe('engage')
    // Vertical scroll dominates -> cancels immediately so scrolling stays native.
    expect(classifyEdgeGesture(8, 16)).toBe('cancel')
    expect(classifyEdgeGesture(14, 15)).toBe('cancel')
    // Leftward swipe -> cancels.
    expect(classifyEdgeGesture(-12, 1)).toBe('cancel')
  })

  it('applies smooth monotonic rubber-band damping capped below maxPull', () => {
    expect(dampEdgePull(0)).toBe(0)
    expect(dampEdgePull(-10)).toBe(0)
    const a = dampEdgePull(40)
    const b = dampEdgePull(120)
    const c = dampEdgePull(600)
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(a)
    expect(c).toBeGreaterThan(b)
    expect(c).toBeLessThan(EDGE_STEP_MAX_PULL)
  })

  it('computes bounded dismiss thresholds across mobile and desktop widths', () => {
    expect(edgeDismissThreshold(390)).toBeCloseTo(109.2, 1)
    expect(edgeDismissThreshold(200)).toBe(72)
    expect(edgeDismissThreshold(520)).toBe(EDGE_DISMISS_MAX_PX)
    expect(edgeDismissThreshold(0)).toBeCloseTo(109.2, 1)
  })

  it('commits on crossing distance threshold or brisk right flick, and cancels short slow drags', () => {
    const threshold = edgeDismissThreshold(390)
    expect(shouldCommitEdgeSwipe({ distance: threshold, velocityX: 0.05, threshold })).toBe(true)
    expect(shouldCommitEdgeSwipe({ distance: EDGE_FLICK_MIN_PX, velocityX: EDGE_FLICK_VELOCITY, threshold })).toBe(true)
    expect(shouldCommitEdgeSwipe({ distance: EDGE_FLICK_MIN_PX - 1, velocityX: 1.2, threshold })).toBe(false)
    expect(shouldCommitEdgeSwipe({ distance: 45, velocityX: 0.15, threshold })).toBe(false)
    expect(shouldCommitEdgeSwipe({ distance: EDGE_STEP_ARM_PX, velocityX: 0, threshold: EDGE_STEP_ARM_PX })).toBe(true)
  })

  it('normalizes progress and clamps indicator Y to thumb-friendly bounds', () => {
    expect(edgeProgress(-5, 100)).toBe(0)
    expect(edgeProgress(50, 100)).toBe(0.5)
    expect(edgeProgress(180, 100)).toBe(1)
    expect(clampIndicatorY(40, 844)).toBe(Math.round(844 * 0.22))
    expect(clampIndicatorY(810, 844)).toBe(Math.round(844 * 0.78))
    expect(clampIndicatorY(460, 844)).toBe(460)
  })
})
