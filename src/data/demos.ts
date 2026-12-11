export interface LiftDemoSource {
  video: string
  poster: string
  /** Remote watermarked preview (dev:previews only), never shipped. */
  preview?: true
}

/** The demo clip for a lift: the local licensed one, else a dev preview, else none. Custom lifts never match. */
export function demoFor(liftId: string): LiftDemoSource | undefined {
  if (__LIFT_DEMOS__.includes(liftId)) return { video: `/demos/${liftId}.mp4`, poster: `/demos/${liftId}.webp` }
  const p = __LIFT_DEMO_PREVIEWS__[liftId]
  return p ? { ...p, preview: true } : undefined
}
