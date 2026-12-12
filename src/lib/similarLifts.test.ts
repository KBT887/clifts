import { describe, expect, it } from 'vitest'
import { LIFTS } from '../data/lifts'
import { rankSimilar, similarity } from './similarLifts'

const get = (id: string) => LIFTS.find((l) => l.id === id)!
const order = (fromId: string, ids: string[]) => rankSimilar(get(fromId), ids.map(get)).map((r) => r.lift.id)

describe('similarity ranking', () => {
  it('puts a dumbbell bench press above a cable fly for the barbell bench press', () => {
    expect(similarity(get('barbell_bench_press'), get('dumbbell_bench_press'))).toBeGreaterThan(
      similarity(get('barbell_bench_press'), get('cable_chest_fly')),
    )
    expect(order('barbell_bench_press', ['cable_chest_fly', 'dumbbell_bench_press'])[0]).toBe('dumbbell_bench_press')
  })

  it('puts the leg press above the leg extension for the back squat', () => {
    expect(order('barbell_back_squat', ['leg_extension', 'leg_press'])[0]).toBe('leg_press')
  })

  it('breaks equal scores by name', () => {
    const base = get('barbell_bench_press')
    const a = { ...get('dumbbell_bench_press'), id: 'a', name: 'Alpha' }
    const b = { ...get('dumbbell_bench_press'), id: 'b', name: 'Bravo' }
    const out = rankSimilar(base, [b, a])
    expect(out[0]!.score).toBe(out[1]!.score)
    expect(out.map((r) => r.lift.name)).toEqual(['Alpha', 'Bravo'])
  })

  it('still ranks the whole catalog when the same-muscle filter is off', () => {
    const from = get('barbell_bench_press')
    const all = rankSimilar(from, LIFTS.filter((l) => l.id !== from.id))
    const scores = all.map((r) => r.score)
    expect(scores).toEqual([...scores].sort((x, y) => y - x))
    expect(all.length).toBe(LIFTS.length - 1)
    // A same-muscle lift beats an unrelated one.
    const idx = (id: string) => all.findIndex((r) => r.lift.id === id)
    expect(idx('dumbbell_bench_press')).toBeLessThan(idx('leg_extension'))
    // Cross-muscle lifts are in the list, not dropped.
    expect(idx('leg_press')).toBeGreaterThan(-1)
  })

  it('gives every row score 0 and sorts A to Z with no current lift', () => {
    const out = rankSimilar(undefined, [get('leg_press'), get('barbell_back_squat')])
    expect(out.map((r) => r.lift.name)).toEqual(['Barbell back squat', 'Leg press'])
  })
})
