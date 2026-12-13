/** Epley: weight x (1 + reps / 30). Only 1 to 12 reps with a real load; a single is the exact weight. */
export function epley(weight: number, reps: number): number | null {
  if (!(weight > 0) || !Number.isInteger(reps) || reps < 1 || reps > 12) return null
  return reps === 1 ? weight : weight * (1 + reps / 30)
}
