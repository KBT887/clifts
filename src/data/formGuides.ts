// Slim runtime loader & coaching helper for 3D Form Guides (copy lives in build-only scripts/form-guide-copy.mjs).
import { useCallback, useEffect, useState } from 'react'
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

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0
// Coach copy calls string methods on these (e.g. mistake.toLowerCase()), so a wrong type must fail validation, not crash render.
const isOptionalText = (v: unknown): boolean => v === undefined || typeof v === 'string'
const isMediaPair = (v: unknown): v is FormGuideMediaPair => {
  const m = v as Partial<FormGuideMediaPair> | null
  return typeof m === 'object' && m !== null && isText(m.video) && isText(m.poster)
}
const isCheckpoint = (v: unknown): v is FormCheckpoint => {
  const c = v as Partial<FormCheckpoint> | null
  return (
    typeof c === 'object' &&
    c !== null &&
    isText(c.id) &&
    isText(c.label) &&
    isText(c.correctImage) &&
    (c.mistakeImage === undefined || isText(c.mistakeImage)) &&
    typeof c.do === 'string' &&
    typeof c.feel === 'string' &&
    isOptionalText(c.watchFor) &&
    isOptionalText(c.mistake) &&
    isOptionalText(c.why)
  )
}

/** True when runtime JSON has every field the Form Guide renders: rep and orbit media, cues, and well-formed checkpoints. */
export function isValidFormGuide(data: unknown, liftId: string): data is FormGuide {
  const g = data as Partial<FormGuide> | null
  return (
    typeof g === 'object' &&
    g !== null &&
    g.liftId === liftId &&
    isMediaPair(g.rep) &&
    isMediaPair(g.orbit) &&
    typeof g.overviewCue === 'string' &&
    typeof g.overviewNote === 'string' &&
    Array.isArray(g.checkpoints) &&
    g.checkpoints.length > 0 &&
    g.checkpoints.every(isCheckpoint)
  )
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
      const data: unknown = await res.json()
      if (!isValidFormGuide(data, liftId)) return undefined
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

/**
 * - `missing`: this lift has no Form Guide at all (nothing to retry).
 * - `loading`: the JSON is being fetched.
 * - `error`: the fetch failed (offline, server error) or the JSON was malformed; `retry` refetches.
 */
export type FormGuideStatus = 'missing' | 'loading' | 'ready' | 'error'

export interface FormGuideState {
  guide: FormGuide | undefined
  status: FormGuideStatus
  retry: () => void
}

/** React hook loading a lift's 3D Form Guide metadata lazily off the runtime cache, with its load status. */
export function useFormGuideState(liftId: string | undefined, enabled = true): FormGuideState {
  const [result, setResult] = useState<{ key: string; guide: FormGuide | undefined } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const available = Boolean(enabled && liftId && hasFormGuide(liftId))
  const cached = available && liftId ? guideCache.get(liftId) : undefined
  const key = `${liftId ?? ''}#${attempt}`

  useEffect(() => {
    if (!enabled || !liftId || !hasFormGuide(liftId) || guideCache.has(liftId)) return
    let alive = true
    void loadFormGuide(liftId).then((g) => {
      if (alive) setResult({ key: `${liftId}#${attempt}`, guide: g })
    })
    return () => {
      alive = false
    }
  }, [liftId, enabled, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  if (!available) return { guide: undefined, status: 'missing', retry }
  if (cached) return { guide: cached, status: 'ready', retry }
  if (result?.key !== key) return { guide: undefined, status: 'loading', retry }
  return result.guide?.liftId === liftId ? { guide: result.guide, status: 'ready', retry } : { guide: undefined, status: 'error', retry }
}

/** React hook loading a lift's 3D Form Guide metadata lazily off the runtime cache. */
export function useFormGuide(liftId: string | undefined, enabled = true): FormGuide | undefined {
  return useFormGuideState(liftId, enabled).guide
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
