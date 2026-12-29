import type { MuscleVolume } from '../lib/volume'

/** A set count to one decimal at most: 6, 2.5. */
export const setsText = (n: number): string => String(Math.round(n * 10) / 10)

/**
 * Shading level, 0 to 1, for each muscle on the body map. A muscle with a weekly target fills as done / target.
 * Without a plan (target 0) the level is relative to the muscle worked most this week, so logged work still shows.
 */
export function muscleLevels(volume: readonly Pick<MuscleVolume, 'muscle' | 'done' | 'target'>[]): Record<string, number> {
  const most = Math.max(0, ...volume.map((v) => v.done))
  return Object.fromEntries(
    volume.map((v) => [v.muscle, v.target > 0 ? Math.min(v.done / v.target, 1) : most > 0 ? v.done / most : 0]),
  )
}

/** "6/10" with a target, "6" without one: never "6/0". */
export const volumeText = (done: number, target: number): string => (target > 0 ? `${setsText(done)}/${setsText(target)}` : setsText(done))

/** Spoken form of `volumeText`. */
export const volumeSpoken = (done: number, target: number): string =>
  target > 0 ? `${setsText(done)} of ${setsText(target)} sets` : `${setsText(done)} ${done === 1 ? 'set' : 'sets'}`
