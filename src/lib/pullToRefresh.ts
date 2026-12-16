export const PTR_DEADZONE = 10
/**
 * Finger travel (px) after which a downward touch at the top is claimed with preventDefault.
 * iOS WebKit lets the native scroll pan start as soon as the first touchmove passes unprevented and the pan's
 * own threshold is met; from then on every touchmove is non-cancelable and the rubber band owns the gesture.
 * Claiming must therefore happen well before the visual PTR_DEADZONE, yet above tap jitter (a prevented
 * touchmove cancels the tap on iOS).
 */
export const PTR_CLAIM_SLOP = 4
export const PTR_THRESHOLD = 64
export const PTR_MAX_PULL = 112
export const PTR_HOLD_OFFSET = 64

export type PullRefreshPhase = 'idle' | 'pulling' | 'armed' | 'refreshing'

/**
 * Classic iOS-style asymptotic rubber-band resistance curve:
 * responsive early (~130 px finger slide arms at 64 px), smooth physical tension beyond, never exceeds maxPull.
 */
export function dampPullDistance(rawDy: number, maxPull = PTR_MAX_PULL): number {
  if (rawDy <= 0 || maxPull <= 0) return 0
  return (maxPull * rawDy) / (rawDy + maxPull * 0.85)
}

/** Normalized 0..1 pull tension toward the refresh arming threshold. */
export function pullProgress(dampedPull: number, threshold = PTR_THRESHOLD): number {
  if (threshold <= 0 || dampedPull <= 0) return 0
  return Math.min(1, dampedPull / threshold)
}

/**
 * True at the top of the scroller. iOS reports negative scrollTop during the rubber band and fractional values
 * after momentum, so anything under 1 px counts as the top.
 */
export function isAtScrollTop(scrollTop: number): boolean {
  return scrollTop < 1
}

export type PullIntent = 'pending' | 'claim' | 'release'

/**
 * Decides, per touchmove, whether a gesture that began at the top belongs to pull-to-refresh.
 * - pending: not enough travel to tell (tap jitter); leave the event alone.
 * - claim: downward and at least as vertical as horizontal, still at the top; preventDefault from now on.
 * - release: upward, horizontal, or the content is scrolled; hand the gesture to native scrolling for good.
 */
export function resolvePullIntent({
  dx,
  dy,
  scrollTop,
  slop = PTR_CLAIM_SLOP,
}: {
  dx: number
  dy: number
  scrollTop: number
  slop?: number
}): PullIntent {
  if (!isAtScrollTop(scrollTop)) return 'release'
  const ax = Math.abs(dx)
  if (Math.max(ax, Math.abs(dy)) < slop) return 'pending'
  return dy > 0 && dy >= ax ? 'claim' : 'release'
}

/** Whether a pull-to-refresh gesture is permitted to begin on the main scroll container. */
export function canStartPullRefresh({
  disabled,
  refreshing,
  scrollTop,
  hasOpenDialog,
}: {
  disabled: boolean
  refreshing: boolean
  scrollTop: number
  hasOpenDialog: boolean
}): boolean {
  return !disabled && !refreshing && !hasOpenDialog && isAtScrollTop(scrollTop)
}
