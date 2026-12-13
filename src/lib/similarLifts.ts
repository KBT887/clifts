import type { Exercise } from '../db/schema'

/** Weights: same main muscle matters most, then movement type, then kit, then how weight is loaded. */
const W = { mainMuscle: 30, category: 20, equipment: 12, loadMode: 8, muscleOverlap: 10 }

/** How alike two lifts are, higher is closer. Pure, from fields every Exercise has. */
export function similarity(from: Exercise, to: Exercise): number {
  const a = new Set([...from.primaryMuscles, ...from.secondaryMuscles])
  const b = new Set([...to.primaryMuscles, ...to.secondaryMuscles])
  const shared = [...a].filter((m) => b.has(m)).length
  const union = new Set([...a, ...b]).size
  return (
    (from.primaryMuscles[0] !== undefined && from.primaryMuscles[0] === to.primaryMuscles[0] ? W.mainMuscle : 0) +
    (from.progressionCategory === to.progressionCategory ? W.category : 0) +
    (from.equipment === to.equipment ? W.equipment : 0) +
    (from.loadMode === to.loadMode ? W.loadMode : 0) +
    (union ? (W.muscleOverlap * shared) / union : 0)
  )
}

/** Candidates closest to `from` first; equal scores fall back to A to Z. Returns scored rows. */
export function rankSimilar(from: Exercise | undefined, candidates: readonly Exercise[]): { lift: Exercise; score: number }[] {
  return candidates
    .map((lift) => ({ lift, score: from ? similarity(from, lift) : 0 }))
    .sort((x, y) => y.score - x.score || x.lift.name.localeCompare(y.lift.name))
}
