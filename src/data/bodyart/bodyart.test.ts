import { describe, expect, it } from 'vitest'
import { MUSCLES } from '../muscles'
import female from './female'
import { MIXED_FIGURE, type FigureArt } from './index'
import male from './male'

// Path counts in react-native-body-highlighter 3.2.0 (front, back), outlines not included.
const SOURCE: [string, FigureArt, number, number][] = [
  ['male', male, 89, 70],
  ['female', female, 92, 66],
]
const box = (s: string) => s.split(' ').map(Number)

describe.each(SOURCE)('%s body art', (_, art, front, back) => {
  it('keeps every source path: muscles + detail match the package, plus one outline per view', () => {
    for (const [view, n] of [['front', front], ['back', back]] as const) {
      const v = art[view]
      expect(Object.values(v.muscles).flat().length + v.detail.length).toBe(n)
      expect(v.silhouette).toMatch(/^[Mm]/)
    }
  })

  it('gives no path to two muscles', () => {
    for (const view of ['front', 'back'] as const) {
      const all = [...Object.values(art[view].muscles).flat(), ...art[view].detail]
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it('has paths for every muscle in its tile view and a crop inside the viewBox', () => {
    for (const { id } of MUSCLES) {
      const tile = art.tiles[id]
      expect(art[tile.view].muscles[id]?.length, id).toBeGreaterThan(0)
      const [x, y, w, h] = box(tile.box)
      const [vx, vy, vw, vh] = box(art[tile.view].viewBox)
      expect(w, id).toBeGreaterThan(0)
      expect(x >= vx && y >= vy && x + w <= vx + vw && y + h <= vy + vh, `${id} crop ${tile.box} in ${art[tile.view].viewBox}`).toBe(true)
    }
  })

  it('has lats on both sides of the back, apart from upper back', () => {
    expect(art.back.muscles.lats).toHaveLength(2)
    expect(art.back.muscles.upper_back!.some((d) => art.back.muscles.lats!.includes(d))).toBe(false)
  })

  it('draws front and back at the same scale', () => {
    const [, , fw, fh] = box(art.front.viewBox)
    const [, , bw, bh] = box(art.back.viewBox)
    expect([fw, fh]).toEqual([bw, bh])
  })
})

it('mixed names one figure for every muscle', () => {
  expect(Object.keys(MIXED_FIGURE).sort()).toEqual(MUSCLES.map((m) => m.id).sort())
  expect(MIXED_FIGURE.chest).toBe('male')
  expect(MIXED_FIGURE.glutes).toBe('female')
})
