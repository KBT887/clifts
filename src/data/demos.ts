export type DemoCoach = 'theo' | 'tess'

export interface LiftDemoSource {
  liftId: string
  coach: DemoCoach
  video: string
  poster: string
}

/** Honest disclosure line shown beneath every animated coach demo frame. */
export function demoDisclosureText(coach: DemoCoach): string {
  return coach === 'tess' ? 'Animated demo. Tess is not a real person.' : 'Animated demo. Theo is not a real person.'
}

/** The local form demo clip for a lift, if encoded into this build. Custom lifts never match. */
export function demoFor(liftId: string): LiftDemoSource | undefined {
  const entry = __LIFT_DEMOS__[liftId]
  if (!entry) return undefined
  return {
    liftId,
    coach: entry.coach,
    video: `/demos/${liftId}.${entry.hash}.mp4`,
    poster: `/demos/${liftId}.${entry.hash}.webp`,
  }
}

/** Set of all current demo URL pathnames (video + poster) for Cache Storage pruning. */
export function currentDemoUrls(): Set<string> {
  const urls = new Set<string>()
  for (const [liftId, entry] of Object.entries(__LIFT_DEMOS__)) {
    urls.add(`/demos/${liftId}.${entry.hash}.mp4`)
    urls.add(`/demos/${liftId}.${entry.hash}.webp`)
  }
  return urls
}
