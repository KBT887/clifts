/** Width of the active left-edge gesture strip in CSS pixels. */
export const EDGE_ZONE_PX = 36
/** Minimum horizontal travel before locking into a back swipe. */
export const EDGE_DEADZONE_PX = 10
/** Required dx / |dy| ratio so diagonal scrolling never misfires as swipe-back. */
export const EDGE_HORIZONTAL_RATIO = 1.35
/** Distance in CSS pixels needed to arm a step-back swipe (e.g. Onboarding / Import). */
export const EDGE_STEP_ARM_PX = 56
/** Max damped pill travel for step-back mode. */
export const EDGE_STEP_MAX_PULL = 84
/** Fraction of sheet width required to commit a slow sheet-dismiss drag. */
export const EDGE_DISMISS_RATIO = 0.28
/** Cap on sheet-dismiss commit distance so wide/tablet sheets stay effortless. */
export const EDGE_DISMISS_MAX_PX = 112
/** Fast right-flick velocity (px/ms) that commits early once minimum distance is reached. */
export const EDGE_FLICK_VELOCITY = 0.45
/** Minimum horizontal travel required even on a fast right flick. */
export const EDGE_FLICK_MIN_PX = 36

export type EdgeGestureDecision = 'pending' | 'engage' | 'cancel'

/** Whether a pointer/touch starting at `clientX` inside a sheet whose left edge is `sheetLeft` may start an edge swipe. */
export function canStartEdgeSwipe({
  clientX,
  sheetLeft,
  full,
  disabled,
  isTopmost,
}: {
  clientX: number
  sheetLeft: number
  full: boolean
  disabled: boolean
  isTopmost: boolean
}): boolean {
  if (disabled || !isTopmost) return false
  const localX = clientX - sheetLeft
  if (localX >= 0 && localX <= EDGE_ZONE_PX) return true
  if (full && clientX >= 0 && clientX <= EDGE_ZONE_PX) return true
  return false
}

/** Classifies initial movement into pending (still inside deadzone), engage (horizontal right), or cancel (scroll/left). */
export function classifyEdgeGesture(dx: number, dy: number): EdgeGestureDecision {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < EDGE_DEADZONE_PX && absY < EDGE_DEADZONE_PX) return 'pending'
  if (dx <= 0) return 'cancel'
  if (absX >= absY * EDGE_HORIZONTAL_RATIO && dx >= EDGE_DEADZONE_PX) return 'engage'
  if (absY >= EDGE_DEADZONE_PX) return 'cancel'
  return 'pending'
}

/** Asymptotic iOS-style rubber-band pull curve for step-back mode. */
export function dampEdgePull(rawDx: number, maxPull = EDGE_STEP_MAX_PULL): number {
  if (rawDx <= 0 || maxPull <= 0) return 0
  return (maxPull * rawDx) / (rawDx + maxPull * 0.78)
}

/** Distance threshold (px) needed to commit a slow sheet-dismiss drag. */
export function edgeDismissThreshold(sheetWidth: number): number {
  const safeW = sheetWidth > 0 ? sheetWidth : 390
  return Math.min(EDGE_DISMISS_MAX_PX, Math.max(72, safeW * EDGE_DISMISS_RATIO))
}

/** Normalized 0..1 progress toward arming the back gesture. */
export function edgeProgress(distance: number, threshold: number): number {
  if (threshold <= 0 || distance <= 0) return 0
  return Math.min(1, distance / threshold)
}

/** Whether releasing the gesture commits the back action (either past distance threshold or brisk right flick). */
export function shouldCommitEdgeSwipe({
  distance,
  velocityX,
  threshold,
}: {
  distance: number
  velocityX: number
  threshold: number
}): boolean {
  if (distance >= threshold) return true
  return velocityX >= EDGE_FLICK_VELOCITY && distance >= EDGE_FLICK_MIN_PX
}

/** Clamps the floating back-chevron pill vertically to a comfortable thumb-level zone. */
export function clampIndicatorY(clientY: number, viewportHeight: number): number {
  const h = viewportHeight > 0 ? viewportHeight : 844
  const minY = Math.round(h * 0.22)
  const maxY = Math.round(h * 0.78)
  return Math.max(minY, Math.min(maxY, Math.round(clientY)))
}
