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

// Reference build-time macro in one helper so Vite emits the compact manifest once and Node/Vitest stays safe.
function liftDemos(): Readonly<Record<string, string>> {
  return typeof __LIFT_DEMOS__ !== 'undefined' ? __LIFT_DEMOS__ : {}
}

/** The local form demo clip for a lift, if encoded into this build. Custom lifts never match. */
export function demoFor(liftId: string): LiftDemoSource | undefined {
  const entry = liftDemos()[liftId]
  if (!entry) return undefined
  const hash = entry.slice(1)
  return {
    liftId,
    coach: entry[0] === 'f' ? 'tess' : 'theo',
    video: `/demos/${liftId}.${hash}.mp4`,
    poster: `/demos/${liftId}.${hash}.webp`,
  }
}

/** Set of all current demo URL pathnames (video + poster) for Cache Storage pruning. */
export function currentDemoUrls(): Set<string> {
  const urls = new Set<string>()
  for (const [liftId, entry] of Object.entries(liftDemos())) {
    const hash = entry.slice(1)
    urls.add(`/demos/${liftId}.${hash}.mp4`)
    urls.add(`/demos/${liftId}.${hash}.webp`)
  }
  return urls
}
