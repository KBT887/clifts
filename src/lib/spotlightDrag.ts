export const SPOTLIGHT_STAGE_HEIGHT = 388
export const SPOTLIGHT_CARD_OVERLAP = 132
export const SPOTLIGHT_MAX_DRAG = 140
export const SPOTLIGHT_DRAG_DEADZONE = 6
export const SPOTLIGHT_FLICK_VELOCITY = 0.25
export const SPOTLIGHT_SNAP_RATIO = 0.36

/**
 * Progressive rubber-band damping past the top/bottom snap points so the briefing card
 * never feels like it hits a rigid wall when pulled slightly past its rest limits.
 */
export function rubberBandOffset(raw: number, min: number, max: number): number {
  if (raw < min) {
    const over = min - raw
    return min - Math.min(18, Math.pow(over, 0.72) * 0.45)
  }
  if (raw > max) {
    const over = raw - max
    return max + Math.min(20, Math.pow(over, 0.72) * 0.45)
  }
  return raw
}

/**
 * Decides whether a released drag snaps open to Full Fit (`true`) or back to Briefing (`false`).
 * Honors quick flick momentum (`velocityY` in px/ms) in either direction as well as drag distance.
 */
export function resolveFitSnap(
  offset: number,
  velocityY: number,
  maxTravel = SPOTLIGHT_MAX_DRAG,
): boolean {
  if (velocityY >= SPOTLIGHT_FLICK_VELOCITY) return true
  if (velocityY <= -SPOTLIGHT_FLICK_VELOCITY) return false
  return offset >= maxTravel * SPOTLIGHT_SNAP_RATIO
}

/** Normalized 0..1 progress from Briefing (0) to Full Fit (1). */
export function fitProgress(offset: number, maxTravel = SPOTLIGHT_MAX_DRAG): number {
  if (maxTravel <= 0) return 0
  return Math.max(0, Math.min(1, offset / maxTravel))
}
