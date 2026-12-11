import { describe, expect, it } from 'vitest'
import { nextPopTrack, startPopTrack } from './justLogged'

const s = (id: string, completed: boolean) => ({ id, completed })

describe('nextPopTrack', () => {
  it('does not pop rows that are already complete when the timeline appears', () => {
    const t = startPopTrack([s('a', true), s('b', false)])
    expect(nextPopTrack(t, [s('a', true), s('b', false)]).popped.size).toBe(0)
  })
  it('pops only the set that was just logged', () => {
    const t = startPopTrack([s('a', true), s('b', false), s('c', false)])
    expect([...nextPopTrack(t, [s('a', true), s('b', true), s('c', false)]).popped]).toEqual(['b'])
  })
  it('keeps a pop alive through an unrelated update, and a rapid second log adds to it', () => {
    let t = startPopTrack([s('a', false), s('b', false)])
    t = nextPopTrack(t, [s('a', true), s('b', false)])
    t = nextPopTrack(t, [s('a', true), s('b', true)])
    expect([...t.popped].sort()).toEqual(['a', 'b'])
  })
  it('does not pop when the person switches exercise, even to completed sets', () => {
    const t = startPopTrack([s('a', false)])
    expect(nextPopTrack(t, [s('x', true), s('y', false)]).popped.size).toBe(0)
  })
  it('does not pop an edited complete set', () => {
    const t = startPopTrack([s('a', true)])
    expect(nextPopTrack(t, [s('a', true)]).popped.size).toBe(0)
  })
  it('drops a pop once the set is no longer complete', () => {
    let t = startPopTrack([s('a', false)])
    t = nextPopTrack(t, [s('a', true)])
    expect(nextPopTrack(t, [s('a', false)]).popped.size).toBe(0)
  })
})
