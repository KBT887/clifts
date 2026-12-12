import { describe, expect, it } from 'vitest'
import { fitWithin, MAX_SIDE, THUMB_SIDE } from './photoImage'

describe('fitWithin', () => {
  it('scales a landscape photo by its width', () => {
    expect(fitWithin(4032, 3024, MAX_SIDE)).toEqual({ width: 1600, height: 1200 })
  })
  it('scales a portrait photo by its height', () => {
    expect(fitWithin(3024, 4032, MAX_SIDE)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(3024, 4032, THUMB_SIDE)).toEqual({ width: 240, height: 320 })
  })
  it('never enlarges a small image', () => {
    expect(fitWithin(800, 600, MAX_SIDE)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(1600, 1600, MAX_SIDE)).toEqual({ width: 1600, height: 1600 })
  })
  it('rounds and keeps at least one pixel on a very thin image', () => {
    expect(fitWithin(5000, 3, MAX_SIDE)).toEqual({ width: 1600, height: 1 })
    expect(fitWithin(1999, 1001, MAX_SIDE)).toEqual({ width: 1600, height: 801 })
  })
  it('refuses an image with no size', () => {
    expect(() => fitWithin(0, 100, MAX_SIDE)).toThrow()
    expect(() => fitWithin(Number.NaN, 100, MAX_SIDE)).toThrow()
  })
})
