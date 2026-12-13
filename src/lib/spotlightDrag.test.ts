import { describe, expect, it } from 'vitest'
import {
  SPOTLIGHT_FLICK_VELOCITY,
  SPOTLIGHT_MAX_DRAG,
  SPOTLIGHT_SNAP_RATIO,
  fitProgress,
  resolveFitSnap,
  rubberBandOffset,
} from './spotlightDrag'

describe('spotlightDrag physics', () => {
  it('passes through offsets linearly inside [min, max]', () => {
    expect(rubberBandOffset(0, 0, SPOTLIGHT_MAX_DRAG)).toBe(0)
    expect(rubberBandOffset(64, 0, SPOTLIGHT_MAX_DRAG)).toBe(64)
    expect(rubberBandOffset(SPOTLIGHT_MAX_DRAG, 0, SPOTLIGHT_MAX_DRAG)).toBe(SPOTLIGHT_MAX_DRAG)
  })

  it('applies bounded rubber-band damping past top and bottom limits', () => {
    const pulledUp = rubberBandOffset(-40, 0, SPOTLIGHT_MAX_DRAG)
    expect(pulledUp).toBeLessThan(0)
    expect(pulledUp).toBeGreaterThan(-18)

    const pulledWayUp = rubberBandOffset(-500, 0, SPOTLIGHT_MAX_DRAG)
    expect(pulledWayUp).toBe(-18)

    const pulledDown = rubberBandOffset(SPOTLIGHT_MAX_DRAG + 40, 0, SPOTLIGHT_MAX_DRAG)
    expect(pulledDown).toBeGreaterThan(SPOTLIGHT_MAX_DRAG)
    expect(pulledDown).toBeLessThan(SPOTLIGHT_MAX_DRAG + 20)

    const pulledWayDown = rubberBandOffset(SPOTLIGHT_MAX_DRAG + 500, 0, SPOTLIGHT_MAX_DRAG)
    expect(pulledWayDown).toBe(SPOTLIGHT_MAX_DRAG + 20)
  })

  it('snaps open or closed based on flick velocity before distance', () => {
    expect(resolveFitSnap(12, SPOTLIGHT_FLICK_VELOCITY)).toBe(true)
    expect(resolveFitSnap(SPOTLIGHT_MAX_DRAG - 10, -SPOTLIGHT_FLICK_VELOCITY)).toBe(false)
  })

  it('falls back to distance threshold when released slowly', () => {
    const threshold = SPOTLIGHT_MAX_DRAG * SPOTLIGHT_SNAP_RATIO
    expect(resolveFitSnap(threshold - 1, 0)).toBe(false)
    expect(resolveFitSnap(threshold + 1, 0)).toBe(true)
  })

  it('clamps normalized fitProgress cleanly to [0, 1]', () => {
    expect(fitProgress(-20)).toBe(0)
    expect(fitProgress(0)).toBe(0)
    expect(fitProgress(SPOTLIGHT_MAX_DRAG / 2)).toBeCloseTo(0.5, 5)
    expect(fitProgress(SPOTLIGHT_MAX_DRAG)).toBe(1)
    expect(fitProgress(SPOTLIGHT_MAX_DRAG + 30)).toBe(1)
    expect(fitProgress(50, 0)).toBe(0)
  })
})
