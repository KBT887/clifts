export type DemoCoach = 'theo' | 'tess' | 'anatomy'

export interface LiftDemoSource {
  liftId: string
  coach: DemoCoach
  video: string
  poster: string
}

/** Honest disclosure line shown beneath every animated coach or 3D anatomy demo frame. */
export function demoDisclosureText(coach: DemoCoach): string {
  if (coach === 'anatomy') return '3D anatomy demo. General technique guide.'
  return coach === 'tess' ? 'Animated demo. Tess is not a real person.' : 'Animated demo. Theo is not a real person.'
}

// Reference build-time macros in helpers so Vite emits compact manifests once and Node/Vitest stays safe.
function liftDemos(): Readonly<Record<string, string>> {
  return typeof __LIFT_DEMOS__ !== 'undefined' ? __LIFT_DEMOS__ : {}
}

/** Compact build-time map `{ [liftId]: "<stageHash>.<jsonHash>" }`. */
export function formGuideManifest(): Readonly<Record<string, string>> {
  return typeof __FORM_GUIDES__ !== 'undefined' ? __FORM_GUIDES__ : {}
}

/** URL of the hashed JSON listing all current `/demos/fg_*` URLs for Cache Storage pruning. */
export function formGuideUrlsManifestUrl(): string {
  return typeof __FORM_GUIDE_URLS_FILE__ !== 'undefined' ? __FORM_GUIDE_URLS_FILE__ : ''
}

/** Whether this build includes an approved 3D Form Guide for a lift. */
export function hasFormGuide(liftId: string): boolean {
  return Boolean(formGuideManifest()[liftId])
}

/** Runtime-cached JSON URL containing the resolved 3D Form Guide copy & checkpoint asset URLs. */
export function formGuideJsonUrl(liftId: string): string | undefined {
  const entry = formGuideManifest()[liftId]
  if (!entry) return undefined
  const dot = entry.indexOf('.')
  const jsonHash = dot === -1 ? '' : entry.slice(dot + 1)
  return jsonHash ? `/form-guides/${liftId}.${jsonHash}.json` : undefined
}

/** The local form demo clip for a lift, if encoded into this build. Prefers 3D anatomy when available. Custom lifts never match. */
export function demoFor(liftId: string): LiftDemoSource | undefined {
  const fgEntry = formGuideManifest()[liftId]
  if (fgEntry) {
    const dot = fgEntry.indexOf('.')
    const stageHash = dot === -1 ? fgEntry : fgEntry.slice(0, dot)
    if (stageHash) {
      return {
        liftId,
        coach: 'anatomy',
        video: `/demos/fg_${liftId}_stage.${stageHash}.mp4`,
        poster: `/demos/fg_${liftId}_stage.${stageHash}.webp`,
      }
    }
  }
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

/** Synchronous set of current Seedance + 3D stage URL pathnames (full fg_* set lives in formGuideUrlsManifestUrl()). */
export function currentDemoUrls(): Set<string> {
  const urls = new Set<string>()
  for (const [liftId, entry] of Object.entries(liftDemos())) {
    const hash = entry.slice(1)
    urls.add(`/demos/${liftId}.${hash}.mp4`)
    urls.add(`/demos/${liftId}.${hash}.webp`)
  }
  for (const [liftId, entry] of Object.entries(formGuideManifest())) {
    const dot = entry.indexOf('.')
    const stageHash = dot === -1 ? entry : entry.slice(0, dot)
    if (!stageHash) continue
    urls.add(`/demos/fg_${liftId}_stage.${stageHash}.mp4`)
    urls.add(`/demos/fg_${liftId}_stage.${stageHash}.webp`)
  }
  return urls
}
