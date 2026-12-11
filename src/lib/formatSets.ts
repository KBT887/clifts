/** Whole sets for display only: volume.ts counts a secondary muscle as half a set, but 20.5 reads as a bug. */
export function formatSets(n: number): number {
  return Math.round(n)
}
