// Slim runtime loader & coaching helper for 3D Form Guides (copy lives in build-only scripts/form-guide-copy.mjs).
import { useEffect, useState } from 'react'
import { formGuideJsonUrl, hasFormGuide } from './demos'

/** Checkpoint slug from the factory still names (e.g. `wrists`, `chest_triceps`, `headpath`); unique per lift. */
export type CheckpointId = string

export interface FormGuideMediaPair {
  video: string
  poster: string
}

export interface FormCheckpoint {
  id: CheckpointId
  label: string
  correctImage: string
  mistakeImage?: string
  do: string
  feel: string
  watchFor?: string
  mistake?: string
  why?: string
}

export interface FormGuide {
  liftId: string
  rep: FormGuideMediaPair
  orbit: FormGuideMediaPair
  overviewCue: string
  overviewNote: string
  checkpoints: readonly FormCheckpoint[]
}

export type FormGuideSelection = 'overview' | CheckpointId

const guideCache = new Map<string, FormGuide>()
const guideInFlight = new Map<string, Promise<FormGuide | undefined>>()

/** Synchronously returns a previously loaded FormGuide from memory. */
export function getCachedFormGuide(liftId: string): FormGuide | undefined {
  return guideCache.get(liftId)
}

/** Clears the in-memory FormGuide cache (intended for unit tests). */
export function clearFormGuideCache(): void {
  guideCache.clear()
  guideInFlight.clear()
}

/** Loads a lift's runtime-cached FormGuide JSON (`/form-guides/<liftId>.<hash>.json`), deduping concurrent fetches. */
export function loadFormGuide(liftId: string, fetchImpl?: typeof fetch): Promise<FormGuide | undefined> {
  if (!liftId || !hasFormGuide(liftId)) return Promise.resolve(undefined)
  const hit = guideCache.get(liftId)
  if (hit) return Promise.resolve(hit)
  const url = formGuideJsonUrl(liftId)
  if (!url) return Promise.resolve(undefined)
  const existing = guideInFlight.get(liftId)
  if (existing && !fetchImpl) return existing
  const fetcher = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  if (!fetcher) return Promise.resolve(undefined)

  const task = (async (): Promise<FormGuide | undefined> => {
    try {
      const res = await fetcher(url)
      if (!res.ok) return undefined
      const data = (await res.json()) as FormGuide | null
      if (!data || data.liftId !== liftId || !Array.isArray(data.checkpoints) || data.checkpoints.length === 0) {
        return undefined
      }
      guideCache.set(liftId, data)
      return data
    } catch {
      return undefined
    } finally {
      if (!fetchImpl) guideInFlight.delete(liftId)
    }
  })()

  if (!fetchImpl) guideInFlight.set(liftId, task)
  return task
}

/** React hook loading a lift's 3D Form Guide metadata lazily off the runtime cache. */
export function useFormGuide(liftId: string | undefined, enabled = true): FormGuide | undefined {
  const [loaded, setLoaded] = useState<FormGuide | undefined>(undefined)
  const cached = enabled && liftId && hasFormGuide(liftId) ? guideCache.get(liftId) : undefined

  useEffect(() => {
    if (!enabled || !liftId || !hasFormGuide(liftId) || guideCache.has(liftId)) return
    let alive = true
    void loadFormGuide(liftId).then((g) => {
      if (alive) setLoaded(g)
    })
    return () => {
      alive = false
    }
  }, [liftId, enabled])

  if (!enabled || !liftId || !hasFormGuide(liftId)) return undefined
  return cached ?? (loaded?.liftId === liftId ? loaded : undefined)
}

/** Adapts checkpoint or overview coaching copy to active coach (Theo/Tess) and style. */
export function formGuideCoachLine(
  cp: FormCheckpoint | null,
  isMistake: boolean,
  sex: 'male' | 'female',
  style: 'explain' | 'encouraging' | 'straight',
  overviewCue: string,
  overviewNote = 'Drag 360° to inspect setup, angles, and grounded feet from every side.',
): { headline: string; detail: string } {
  if (!cp) {
    if (style === 'straight') return { headline: overviewCue, detail: 'Check green joints below or drag 360° to inspect.' }
    return {
      headline: sex === 'male' ? overviewCue : `Stay steady: ${overviewCue.charAt(0).toLowerCase()}${overviewCue.slice(1)}`,
      detail: style === 'encouraging' ? 'Slow reps lock in your path. Tap 0.5× to watch the bottom pause.' : overviewNote,
    }
  }
  if (isMistake && cp.mistake) {
    const lead = sex === 'male' ? `${cp.mistake}.` : `Watch for ${cp.mistake.toLowerCase()}.`
    return {
      headline: style === 'straight' ? lead : `${lead} ${cp.do}`,
      detail: cp.why ?? '',
    }
  }
  const detail = style === 'encouraging' ? `${cp.feel} Hold that steady through every rep.` : cp.watchFor ? `${cp.feel} ${cp.watchFor}` : cp.feel
  return {
    headline: cp.do,
    detail: style === 'straight' ? (cp.watchFor ?? cp.feel) : detail,
  }
}

export { hasFormGuide }
