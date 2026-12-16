// Pure gesture math for horizontal lift swiping on the LiveSession stage host.
// Leaves the left-edge zone (<= 40 px) exclusively to Sheet's left-edge swipe-back.

export const LIFT_SWIPE_EDGE_GUARD_PX = 40
export const LIFT_SWIPE_DEADZONE_PX = 14
export const LIFT_SWIPE_HORIZONTAL_RATIO = 1.4
export const LIFT_SWIPE_THRESHOLD_PX = 56
export const LIFT_SWIPE_FLICK_VELOCITY = 0.42
export const LIFT_SWIPE_FLICK_MIN_PX = 28
export const LIFT_SWIPE_MAX_OFFSET = 64

const BOUNDARY_MAX_OFFSET = Math.round(LIFT_SWIPE_MAX_OFFSET * 0.34)

export type LiftSwipeDecision = 'pending' | 'engage' | 'cancel'
export type LiftSwipeStep = -1 | 0 | 1

/** Guardrail ensuring lift swiping never collides with left-edge swipe-back or runs on single-lift sessions. */
export function canStartLiftSwipe({
  clientX,
  sheetLeft,
  disabled,
  liftCount,
}: {
  clientX: number
  sheetLeft: number
  disabled: boolean
  liftCount: number
}): boolean {
  if (disabled || liftCount < 2) return false
  return clientX - sheetLeft > LIFT_SWIPE_EDGE_GUARD_PX
}

/** Distinguishes intentional horizontal left/right swipes from vertical page scrolling. */
export function classifyLiftSwipe(dx: number, dy: number): LiftSwipeDecision {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < LIFT_SWIPE_DEADZONE_PX && absY < LIFT_SWIPE_DEADZONE_PX) return 'pending'
  if (absX >= absY * LIFT_SWIPE_HORIZONTAL_RATIO && absX >= LIFT_SWIPE_DEADZONE_PX) return 'engage'
  if (absY >= LIFT_SWIPE_DEADZONE_PX) return 'cancel'
  return 'pending'
}

/** Tracks smoothly up to threshold and caps below LIFT_SWIPE_MAX_OFFSET; rubber-bands softly at session boundaries. */
export function dampLiftSwipe(
  rawDx: number,
  { canPrev, canNext }: { canPrev: boolean; canNext: boolean },
): number {
  if (rawDx === 0) return 0
  const sign = Math.sign(rawDx)
  const abs = Math.abs(rawDx)
  const allowed = rawDx < 0 ? canNext : canPrev

  if (!allowed) {
    return sign * ((BOUNDARY_MAX_OFFSET * abs) / (abs + BOUNDARY_MAX_OFFSET * 2.2))
  }

  if (abs <= LIFT_SWIPE_THRESHOLD_PX) return rawDx
  const extra = abs - LIFT_SWIPE_THRESHOLD_PX
  const head = LIFT_SWIPE_MAX_OFFSET - LIFT_SWIPE_THRESHOLD_PX
  return sign * (LIFT_SWIPE_THRESHOLD_PX + (head * extra) / (extra + head * 1.1))
}

/**
 * Returns 1 (next lift) on left swipe, -1 (prev lift) on right swipe, or 0 to snap back.
 * Left swipes carry negative dx / velocityX; right swipes carry positive dx / velocityX.
 */
export function shouldCommitLiftSwipe({
  dx,
  velocityX,
  canPrev,
  canNext,
}: {
  dx: number
  velocityX: number
  canPrev: boolean
  canNext: boolean
}): LiftSwipeStep {
  if (dx < 0) {
    if (!canNext) return 0
    const dist = -dx
    if (dist >= LIFT_SWIPE_THRESHOLD_PX) return 1
    if (-velocityX >= LIFT_SWIPE_FLICK_VELOCITY && dist >= LIFT_SWIPE_FLICK_MIN_PX) return 1
    return 0
  }
  if (dx > 0) {
    if (!canPrev) return 0
    if (dx >= LIFT_SWIPE_THRESHOLD_PX) return -1
    if (velocityX >= LIFT_SWIPE_FLICK_VELOCITY && dx >= LIFT_SWIPE_FLICK_MIN_PX) return -1
    return 0
  }
  return 0
}
