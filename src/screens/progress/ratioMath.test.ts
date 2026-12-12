import { describe, expect, it } from 'vitest'
import { bodyWeightAgeDays, strengthRatio } from './ratioMath'

const r = (e1rm: number | null | undefined, bodyWeight: number | null | undefined, unit: 'lb' | 'kg' = 'lb', bodyUnit: 'lb' | 'kg' = unit) =>
  strengthRatio({ e1rm, unit, bodyWeight, bodyUnit })

describe('strengthRatio', () => {
  it('divides in lb and names the next mark with its weight', () => {
    expect(r(250, 176.4)).toEqual({ ratio: 1.42, next: { mark: 1.5, weight: 265 } })
  })
  it('works in kg and rounds the next weight up to 2.5 kg', () => {
    expect(r(100, 80, 'kg')).toEqual({ ratio: 1.25, next: { mark: 1.5, weight: 120 } })
    expect(r(101, 83, 'kg')).toEqual({ ratio: 1.22, next: { mark: 1.25, weight: 105 } })
  })
  it('converts a body weight in another unit before dividing', () => {
    // 80 kg is 176.37 lb
    expect(r(250, 80, 'lb', 'kg')?.ratio).toBe(1.42)
    expect(r(100, 176.4, 'kg', 'lb')?.ratio).toBe(1.25)
  })
  it('moves to the mark above when exactly on a mark', () => {
    expect(r(150, 100)).toEqual({ ratio: 1.5, next: { mark: 1.75, weight: 175 } })
  })
  it('stays on the mark ahead when just under one', () => {
    expect(r(149, 100)?.next).toEqual({ mark: 1.5, weight: 150 })
  })
  it('starts at 0.25x for a very light lift', () => {
    expect(r(20, 200)).toEqual({ ratio: 0.1, next: { mark: 0.25, weight: 50 } })
  })
  it('has no next mark at or past 3x', () => {
    expect(r(300, 100)).toEqual({ ratio: 3, next: null })
    expect(r(450, 100)).toEqual({ ratio: 4.5, next: null })
  })
  it('returns the last mark, 3x, from 2.75x', () => {
    expect(r(275, 100)?.next).toEqual({ mark: 3, weight: 300 })
  })
  it('is null without a body weight or a usable e1RM', () => {
    expect(r(200, null)).toBeNull()
    expect(r(200, undefined)).toBeNull()
    expect(r(200, 0)).toBeNull()
    expect(r(0, 180)).toBeNull()
    expect(r(null, 180)).toBeNull()
    expect(r(undefined, 180)).toBeNull()
    expect(r(Number.NaN, 180)).toBeNull()
  })
  it('rounds the next weight up to 5 lb so the mark is really reached', () => {
    expect(r(100, 210)?.next).toEqual({ mark: 0.5, weight: 105 })
    expect(r(100, 211)?.next).toEqual({ mark: 0.5, weight: 110 })
  })
})

describe('bodyWeightAgeDays', () => {
  it('counts whole local days from a YYYY-MM-DD date', () => {
    const now = new Date(2026, 11, 12, 15).getTime()
    expect(bodyWeightAgeDays('2026-12-12', now)).toBe(0)
    expect(bodyWeightAgeDays('2026-09-13', now)).toBe(90)
    expect(bodyWeightAgeDays('2026-09-12', now)).toBe(91)
  })
})
