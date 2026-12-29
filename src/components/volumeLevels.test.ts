import { describe, expect, it } from 'vitest'
import { muscleLevels, volumeSpoken, volumeText } from './volumeLevels'

describe('muscleLevels', () => {
  it('fills as done / target, capped at 1, when there is a plan', () => {
    expect(muscleLevels([{ muscle: 'chest', done: 5, target: 10 }, { muscle: 'quads', done: 14, target: 10 }])).toEqual({ chest: 0.5, quads: 1 })
  })
  it('shades logged work relative to the busiest muscle when there is no plan', () => {
    expect(muscleLevels([{ muscle: 'chest', done: 6, target: 0 }, { muscle: 'quads', done: 3, target: 0 }, { muscle: 'biceps', done: 0, target: 0 }])).toEqual({ chest: 1, quads: 0.5, biceps: 0 })
  })
  it('mixes planned and unplanned muscles', () => {
    expect(muscleLevels([{ muscle: 'chest', done: 5, target: 10 }, { muscle: 'quads', done: 8, target: 0 }])).toEqual({ chest: 0.5, quads: 1 })
  })
  it('is all zero when nothing was done', () => {
    expect(muscleLevels([{ muscle: 'chest', done: 0, target: 0 }])).toEqual({ chest: 0 })
  })
})

describe('volumeText', () => {
  it('omits "/0" when there is no target', () => {
    expect(volumeText(6, 0)).toBe('6')
    expect(volumeText(6, 10)).toBe('6/10')
    expect(volumeText(2.54, 10)).toBe('2.5/10')
    expect(volumeSpoken(6, 0)).toBe('6 sets')
    expect(volumeSpoken(1, 0)).toBe('1 set')
    expect(volumeSpoken(6, 10)).toBe('6 of 10 sets')
  })
})
