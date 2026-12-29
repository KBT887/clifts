import { expect, test } from 'vitest'
import { regions } from './guide'
import { examples, frame, skeleton } from './guidePose'

test('every region animates with finite matrices and a projected landmark', () => {
  for (let id = 1; id < regions.length; id++) {
    const start = frame(id, 0, 0, 0)
    const end = frame(id, 1, 0, 0)
    expect(end.matrices).not.toEqual(start.matrices)
    expect([...end.anchor, ...end.offset, ...end.matrices].every(Number.isFinite)).toBe(true)
    expect(end.matrices).toHaveLength(8 * 16)
  }
})

test('squats, hinges and calf raises keep the toe grounded through the rep', () => {
  for (const id of [9, 11, 13, 15, 16]) {
    for (const rep of [0, .25, .5, .75, 1]) {
      const pose = skeleton(examples[id].pose(rep))
      const [, y, z] = pose.bones[6]([.125, -.885, .06])
      expect(y + pose.dy).toBeCloseTo(-.885)
      expect(z + pose.dz).toBeCloseTo(.06)
    }
  }
})
