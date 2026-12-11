import { describe, expect, it } from 'vitest'
import { availableEquipment } from '../../data/equipment'
import { LIFTS } from '../../data/lifts'
import {
  equipmentKindLabel,
  equipmentName,
  filterLifts,
  formatGuidance,
  liftCountLabel,
  matchesSearch,
  missingEquipmentLabel,
  muscleName,
} from './filter'

describe('library filter helpers', () => {
  it('matches lift name and aliases case-insensitively', () => {
    const squat = LIFTS.find((l) => l.id === 'barbell_back_squat')!
    expect(matchesSearch(squat, '')).toBe(true)
    expect(matchesSearch(squat, '   ')).toBe(true)
    expect(matchesSearch(squat, 'back SQUAT')).toBe(true)
    expect(matchesSearch(squat, 'squat (barbell)')).toBe(true)
    expect(matchesSearch(squat, 'deadlift')).toBe(false)
  })

  it('filters by query, primary muscles and active gym equipment', () => {
    const dbOnly = availableEquipment(['dumbbells', 'flat_bench'])
    const quadsAll = filterLifts(LIFTS, { query: '', muscles: ['quads'], onlyGym: false, available: dbOnly })
    const quadsGym = filterLifts(LIFTS, { query: '', muscles: ['quads'], onlyGym: true, available: dbOnly })

    expect(quadsAll.some((l) => l.id === 'barbell_back_squat')).toBe(true)
    expect(quadsGym.some((l) => l.id === 'barbell_back_squat')).toBe(false)
    expect(quadsGym.some((l) => l.id === 'dumbbell_goblet_squat')).toBe(true)
    expect(quadsGym.every((l) => l.primaryMuscles.includes('quads'))).toBe(true)

    // Treats every lift as doable when no active gym profile is available.
    const noGym = filterLifts(LIFTS, { query: '', muscles: ['quads'], onlyGym: true, available: null })
    expect(noGym).toEqual(quadsAll)
  })

  it('matches any selected primary muscle, not secondary muscles', () => {
    const result = filterLifts(LIFTS, { query: '', muscles: ['glutes'], onlyGym: false, available: null })
    expect(result.every((l) => l.primaryMuscles.includes('glutes'))).toBe(true)
    // Barbell back squat lists glutes as secondary only.
    expect(result.some((l) => l.id === 'barbell_back_squat')).toBe(false)
  })

  it('formats missing equipment cleanly and preserves acronyms/proper nouns', () => {
    expect(missingEquipmentLabel({ requiredEquipment: ['barbell', 'squat_rack'] }, availableEquipment(['barbell']))).toBe('Needs squat rack')
    expect(missingEquipmentLabel({ requiredEquipment: ['barbell', 'squat_rack'] }, availableEquipment([]))).toBe('Needs barbell, squat rack')
    expect(missingEquipmentLabel({ requiredEquipment: ['ez_bar', 'smith_machine'] }, availableEquipment([]))).toBe('Needs EZ curl bar, Smith machine')
    expect(missingEquipmentLabel({ requiredEquipment: ['flat_bench'] }, availableEquipment(['adjustable_bench']))).toBeNull()
    expect(missingEquipmentLabel({ requiredEquipment: ['barbell'] }, null)).toBeNull()
  })

  it('formats guidance, counts and labels', () => {
    expect(formatGuidance({ defaultRepRange: { min: 6, max: 10 }, defaultRestSeconds: 150 })).toBe('6 to 10 reps, 150 s rest')
    expect(liftCountLabel(0)).toBe('0 lifts')
    expect(liftCountLabel(1)).toBe('1 lift')
    expect(liftCountLabel(32)).toBe('32 lifts')
    expect(muscleName('upper_back')).toBe('Upper back')
    expect(equipmentName('pull_up_bar')).toBe('Pull-up bar')
    expect(equipmentKindLabel('bodyweight')).toBe('Bodyweight')
  })
})
