import { describe, expect, it } from 'vitest'
import { DEFAULT_BAR, DEFAULT_PLATES, loadBar } from './plates'

// Oracle: works in quarter units (every size, bar and total here is a multiple of 0.25) and shares no code
// with plates.ts. R[i][s] says whether one side can hold exactly s using sizes i.. of the descending list.
const Q = (x: number) => Math.round(x * 4)

function table(sizes: number[], limit: number): boolean[][] {
  const q = [...new Set(sizes.map(Q))].sort((a, b) => b - a)
  const R: boolean[][] = q.map(() => []).concat([[]])
  for (let s = 0; s <= limit; s++) R[q.length][s] = s === 0
  for (let i = q.length - 1; i >= 0; i--) for (let s = 0; s <= limit; s++) R[i][s] = R[i + 1][s] || (s >= q[i] && R[i][s - q[i]])
  return R
}

function oracle(bar: number, total: number, R: boolean[][]) {
  const Bq = Q(bar)
  const loadableAt = (t: number) => {
    const d = t - Bq
    return d >= 0 && d % 2 === 0 && d / 2 < R[0].length && R[0][d / 2]
  }
  const T = Q(total)
  let below: number | null = null
  for (let t = T - 1; t >= Bq; t--) if (loadableAt(t)) { below = t; break }
  let above: number | null = null
  for (let t = T + 1; t - Bq < 2 * R[0].length; t++) if (loadableAt(t)) { above = t; break }
  return { loadable: loadableAt(T), below, above }
}

/** Heaviest-first: each size's count is the largest that still leaves the rest loadable by lighter sizes. */
function isHeaviestFirst(perSide: number[], sizes: number[], R: boolean[][]): boolean {
  const q = [...new Set(sizes.map(Q))].sort((a, b) => b - a)
  const counts = q.map((s) => perSide.filter((p) => Q(p) === s).length)
  let rem = counts.reduce((a, c, i) => a + c * q[i], 0)
  for (let i = 0; i < q.length; i++) {
    let best = 0
    for (let c = Math.floor(rem / q[i]); c >= 0; c--) if (R[i + 1][rem - c * q[i]]) { best = c; break }
    if (counts[i] !== best) return false
    rem -= best * q[i]
  }
  return rem === 0
}

/** Independent check for small cases: enumerate every count vector, first hit (heaviest count descending) is the answer. */
function bruteForce(sizes: number[], side: number): number[] | null {
  const q = [...new Set(sizes.map(Q))].sort((a, b) => b - a)
  const go = (i: number, rem: number): number[] | null => {
    if (i === q.length) return rem === 0 ? [] : null
    for (let c = Math.floor(rem / q[i]); c >= 0; c--) {
      const rest = go(i + 1, rem - c * q[i])
      if (rest) return [...Array<number>(c).fill(q[i]), ...rest]
    }
    return null
  }
  return go(0, side)
}

function check(sizes: number[], bar: number, total: number, R: boolean[][], brute = false) {
  const got = loadBar(total, bar, sizes)
  const want = oracle(bar, total, R)
  expect(got.loadable).toBe(want.loadable)
  if (got.loadable) {
    const q = got.perSide.map(Q)
    expect(Q(bar) + 2 * q.reduce((a, b) => a + b, 0)).toBe(Q(total))
    for (const p of got.perSide) expect(sizes).toContain(p)
    expect(got.perSide).toEqual([...got.perSide].sort((a, b) => b - a))
    expect(isHeaviestFirst(got.perSide, sizes, R)).toBe(true)
    if (brute) expect(q).toEqual(bruteForce(sizes, (Q(total) - Q(bar)) / 2))
  } else {
    expect(got.below === null ? null : Q(got.below)).toBe(want.below)
    expect(got.above === null ? null : Q(got.above)).toBe(want.above)
  }
}

const subsets = (list: readonly number[]) =>
  Array.from({ length: 2 ** list.length }, (_, m) => list.filter((_, i) => m & (1 << i)))
const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)

describe('loadBar, every default plate subset', () => {
  const lbTotals = range(45, 1000, 5)
  const kgTotals = range(20, 455, 2.5)

  it('covers 192 lb totals x 64 subsets and 175 kg totals x 128 subsets', () => {
    expect(lbTotals).toHaveLength(192)
    expect(kgTotals).toHaveLength(175)
    let cases = 0
    for (const [unit, totals] of [['lb', lbTotals], ['kg', kgTotals]] as const) {
      for (const sizes of subsets(DEFAULT_PLATES[unit])) {
        const R = table(sizes, 2400)
        for (const total of totals) {
          check(sizes, DEFAULT_BAR[unit], total, R, true)
          cases++
        }
      }
    }
    expect(cases).toBe(12288 + 22400)
    expect(cases).toBe(34688)
    // Needs about 3.3 s alone; the default 5 s limit trips when the whole suite runs in parallel.
  }, 30_000)

  it('loads every one of those totals with the full default sets', () => {
    for (const t of lbTotals) expect(loadBar(t, 45, DEFAULT_PLATES.lb).loadable).toBe(true)
    for (const t of kgTotals) expect(loadBar(t, 20, DEFAULT_PLATES.kg).loadable).toBe(true)
  })
})

describe('loadBar, 1,000 random custom plate lists', () => {
  it('agrees with the oracle and with brute force', () => {
    let seed = 20261211
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
    let cases = 0
    for (let n = 0; n < 1000; n++) {
      const sizes = Array.from({ length: int(1, 7) }, () => int(1, 100) / 4)
      const bar = int(0, 180) / 4
      const total = bar + int(-20, 480) / 4
      check(sizes, bar, total, table(sizes, 600), true)
      cases++
    }
    expect(cases).toBe(1000)
  })
})

describe('loadBar examples', () => {
  it('185 lb is 45 + 25 a side', () => {
    expect(loadBar(185, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: true, perSide: [45, 25] })
  })
  it('85 kg is 25 + 5 + 2.5 a side', () => {
    expect(loadBar(85, 20, DEFAULT_PLATES.kg)).toEqual({ loadable: true, perSide: [25, 5, 2.5] })
  })
  it('165 lb is 45 + 10 + 5, not the fewer plates 35 + 25', () => {
    expect(loadBar(165, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: true, perSide: [45, 10, 5] })
  })
  it('does not get stuck on the heaviest plate: 145 lb with 35s and 25s is 25 + 25', () => {
    expect(loadBar(145, 45, [35, 25])).toEqual({ loadable: true, perSide: [25, 25] })
  })
  it('137.5 lb is not loadable and names 135 and 140', () => {
    expect(loadBar(137.5, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: false, below: 135, above: 140 })
  })
  it('1000 lb is 10 x 45 + 25 + 2.5 a side', () => {
    expect(loadBar(1000, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: true, perSide: [...Array(10).fill(45), 25, 2.5] })
  })
  it('the bare bar is loadable with no plates; below the bar is not', () => {
    expect(loadBar(45, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: true, perSide: [] })
    expect(loadBar(40, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: false, below: null, above: 45 })
    expect(loadBar(NaN, 45, DEFAULT_PLATES.lb)).toEqual({ loadable: false, below: null, above: 45 })
    expect(loadBar(100, NaN, DEFAULT_PLATES.lb)).toEqual({ loadable: false, below: null, above: null })
  })
  it('with no usable sizes only the bar loads', () => {
    expect(loadBar(100, 45, [0, -5, NaN])).toEqual({ loadable: false, below: 45, above: null })
  })
})
