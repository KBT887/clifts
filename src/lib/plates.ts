import type { UnitSystem } from '../db'

export const DEFAULT_BAR: Record<UnitSystem, number> = { lb: 45, kg: 20 }
export const DEFAULT_PLATES: Record<UnitSystem, readonly number[]> = {
  lb: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
}

export type BarLoad = { loadable: true; perSide: number[] } | { loadable: false; below: number | null; above: number | null }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * Plates for one side of the bar that add up to `total`: the combination with the most of the
 * heaviest size, then the most of the next, and so on. Not loadable: the nearest loadable totals.
 */
export function loadBar(total: number, bar: number, sizes: readonly number[]): BarLoad {
  if (!Number.isFinite(bar)) return { loadable: false, below: null, above: null }
  if (!Number.isFinite(total) || total < bar) return { loadable: false, below: null, above: bar }
  // Integer thousandths; a side holds half the total beyond the bar, so each plate counts twice.
  const barK = Math.round(bar * 1000)
  const diff = Math.round(total * 1000) - barK
  const byWeight = new Map<number, number>()
  for (const s of sizes) {
    const k = Math.round(s * 1000)
    if (Number.isFinite(s) && k > 0 && !byWeight.has(k)) byWeight.set(k, s)
  }
  const ks = [...byWeight.keys()].sort((a, b) => b - a)
  if (ks.length === 0) return diff === 0 ? { loadable: true, perSide: [] } : { loadable: false, below: bar, above: null }

  // Shrink to units of g so the tables stay small.
  // shortcut: table size grows with total / smallest step, cap typed weights at the input when the live session screen lands.
  const g = ks.reduce((acc, k) => gcd(acc, 2 * k), 0)
  const w = ks.map((k) => (2 * k) / g)
  const want = Math.floor(diff / g)
  const exact = diff % g === 0
  const size = want + Math.min(...w) + 1
  // reach[i][t]: t is a sum of sizes i.. (any count of each).
  const reach: Uint8Array[] = Array.from({ length: ks.length + 1 }, () => new Uint8Array(size + 1))
  reach[ks.length][0] = 1
  for (let i = ks.length - 1; i >= 0; i--) {
    for (let t = 0; t <= size; t++) reach[i][t] = reach[i + 1][t] || (t >= w[i] && reach[i][t - w[i]]) ? 1 : 0
  }

  if (exact && reach[0][want]) {
    const perSide: number[] = []
    let rem = want
    for (let i = 0; i < ks.length; i++) {
      let c = Math.floor(rem / w[i])
      while (!reach[i + 1][rem - c * w[i]]) c--
      rem -= c * w[i]
      for (let n = 0; n < c; n++) perSide.push(byWeight.get(ks[i])!)
    }
    return { loadable: true, perSide }
  }
  let lo = exact ? want - 1 : want
  while (!reach[0][lo]) lo--
  let hi = want + 1
  while (!reach[0][hi]) hi++
  return { loadable: false, below: (barK + lo * g) / 1000, above: (barK + hi * g) / 1000 }
}
