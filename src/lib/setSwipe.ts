// Pure gesture math for optional swipe-to-complete on LiveSession SetTimeline rows.
// Leaves the left-edge zone (> 40 px) exclusively to Sheet's left-edge swipe-back.

export const SET_SWIPE_EDGE_GUARD_PX = 40
export const SET_SWIPE_DEADZONE_PX = 12
export const SET_SWIPE_HORIZONTAL_RATIO = 1.4
export const SET_SWIPE_THRESHOLD_PX = 76
export const SET_SWIPE_MAX_PX = 120
export const SET_SWIPE_FLICK_VELOCITY = 0.48
export const SET_SWIPE_FLICK_MIN_PX = 42

export type SetSwipeDecision = 'pending' | 'engage' | 'cancel'

/** Guardrail ensuring set-row swipe never collides with left-edge swipe-back or blank-weight sets. */
export function canStartSetSwipe({
  clientX,
  sheetLeft,
  disabled,
  hasWeight,
}: {
  clientX: number
  sheetLeft: number
  disabled: boolean
  hasWeight: boolean
}): boolean {
  if (disabled || !hasWeight) return false
  return clientX - sheetLeft > SET_SWIPE_EDGE_GUARD_PX
}

/** Distinguishes intentional horizontal right swipes from vertical list scrolling and leftward drags. */
export function classifySetSwipe(dx: number, dy: number): SetSwipeDecision {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < SET_SWIPE_DEADZONE_PX && absY < SET_SWIPE_DEADZONE_PX) return 'pending'
  if (dx <= 0) return 'cancel'
  if (dx >= absY * SET_SWIPE_HORIZONTAL_RATIO && dx >= SET_SWIPE_DEADZONE_PX) return 'engage'
  if (absY >= SET_SWIPE_DEADZONE_PX) return 'cancel'
  return 'pending'
}

/** 1:1 tracking up to threshold, then soft resistance capped below SET_SWIPE_MAX_PX. */
export function dampSetSwipe(rawDx: number): number {
  if (rawDx <= 0) return 0
  if (rawDx <= SET_SWIPE_THRESHOLD_PX) return rawDx
  const extra = rawDx - SET_SWIPE_THRESHOLD_PX
  const head = SET_SWIPE_MAX_PX - SET_SWIPE_THRESHOLD_PX
  return SET_SWIPE_THRESHOLD_PX + (head * extra) / (extra + head * 1.1)
}

/** Normalized 0..1 progress toward arming set completion. */
export function setSwipeProgress(distance: number): number {
  if (distance <= 0) return 0
  return Math.min(1, distance / SET_SWIPE_THRESHOLD_PX)
}

/** Commits logging the set when swiped past threshold or briskly flicked right. */
export function shouldCommitSetSwipe({
  distance,
  velocityX,
}: {
  distance: number
  velocityX: number
}): boolean {
  if (distance >= SET_SWIPE_THRESHOLD_PX) return true
  return velocityX >= SET_SWIPE_FLICK_VELOCITY && distance >= SET_SWIPE_FLICK_MIN_PX
}
