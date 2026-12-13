export const PTR_DEADZONE = 10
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
  return !disabled && !refreshing && !hasOpenDialog && scrollTop <= 0
}
