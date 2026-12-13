import { describe, expect, it } from 'vitest'
import { LIFTS } from './lifts'
import { SAMPLE_TODAY } from './sample'
import { SAMPLE_EXERCISES } from './sampleExercises'

describe('SAMPLE_EXERCISES', () => {
  it('covers every lift in SAMPLE_TODAY and matches LIFTS verbatim', () => {
    const expectedIds = SAMPLE_TODAY.lifts.map((l) => l.exerciseId)
    expect(SAMPLE_EXERCISES.map((e) => e.id)).toEqual(expectedIds)
    for (const ex of SAMPLE_EXERCISES) {
      const fromCatalog = LIFTS.find((l) => l.id === ex.id)
      expect(fromCatalog).toEqual(ex)
    }
  })
})
