import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from '../../data/equipment'
import { GYM_PRESETS } from '../../data/gymPresets'
import { GOALS } from '../../lib/matcher'
import {
  FALLBACK_GYMS,
  GOAL_DESCRIPTIONS,
  SURVEY_STEPS,
  findMatchingGymId,
  formatScheme,
  formatSwap,
  gymSubtitle,
  liftName,
  parseDays,
  parseGoal,
  replacePlanNotice,
  sameEquipmentSet,
} from './steps'

describe('gymSubtitle', () => {
  it('returns the preset blurb when a preset gym checklist is unchanged', () => {
    for (const preset of GYM_PRESETS) {
      expect(gymSubtitle({ id: preset.id, equipmentIds: [...preset.equipmentIds].reverse() })).toBe(preset.blurb)
    }
  })

  it('returns item count when a preset gym checklist was edited', () => {
    const edited = { id: 'gym_home', equipmentIds: ['barbell', 'squat_rack', 'flat_bench', 'pull_up_bar'] }
    expect(gymSubtitle(edited)).toBe(`4 of ${EQUIPMENT.length} items`)
  })

  it('returns item count for a custom gym even if its equipment matches a preset', () => {
    const custom = { id: 'gym_custom_1', equipmentIds: [...GYM_PRESETS[1].equipmentIds] }
    expect(gymSubtitle(custom)).toBe(`3 of ${EQUIPMENT.length} items`)
  })
})

describe('sameEquipmentSet and findMatchingGymId', () => {
  it('compares equipment ids regardless of order', () => {
    expect(sameEquipmentSet(['barbell', 'flat_bench'], ['flat_bench', 'barbell'])).toBe(true)
    expect(sameEquipmentSet(['barbell'], ['barbell', 'flat_bench'])).toBe(false)
  })

  it('matches stored equipment back to a gym option', () => {
    expect(findMatchingGymId(['adjustable_bench', 'dumbbells'], FALLBACK_GYMS)).toBe('gym_travel')
    expect(findMatchingGymId(['barbell'], FALLBACK_GYMS)).toBeNull()
  })
})

describe('profile parsing and step completion', () => {
  it('accepts valid days and goals and rejects unknown values', () => {
    expect(parseDays(4)).toBe(4)
    expect(parseDays(7)).toBeNull()
    expect(parseGoal('lower')).toBe('lower')
    expect(parseGoal('unknown')).toBeNull()
  })

  it('covers every goal with a non-empty plain description', () => {
    for (const g of GOALS) {
      expect(GOAL_DESCRIPTIONS[g.id].length).toBeGreaterThan(10)
    }
  })

  it('checks completion per step cleanly', () => {
    const empty = { days: null, goal: null, gymId: null }
    expect(SURVEY_STEPS[0].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[0].isComplete({ ...empty, days: 3 }, null)).toBe(true)
    expect(SURVEY_STEPS[1].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[1].isComplete({ ...empty, goal: 'balanced' }, null)).toBe(true)
    expect(SURVEY_STEPS[2].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[2].isComplete(empty, 'gym_home')).toBe(true)
  })
})

describe('plan formatting helpers', () => {
  it('looks up built-in lift names and falls back to the id', () => {
    expect(liftName('barbell_back_squat')).toBe('Barbell back squat')
    expect(liftName('custom_unknown')).toBe('custom_unknown')
  })

  it('formats set and rep schemes', () => {
    expect(formatScheme({ targetSets: 3, repMin: 6, repMax: 10 })).toBe('3 \u00d7 6\u201310')
    expect(formatScheme({ targetSets: 5, repMin: 5, repMax: 5 })).toBe('5 \u00d7 5')
  })

  it('formats swapped and dropped lifts', () => {
    expect(formatSwap({ dayName: 'Lower A', wantedId: 'barbell_back_squat', gotId: 'dumbbell_goblet_squat' })).toBe(
      'Barbell back squat, swapped for Dumbbell goblet squat',
    )
    expect(formatSwap({ dayName: 'Lower A', wantedId: 'barbell_back_squat', gotId: null })).toBe(
      'Barbell back squat, left out',
    )
  })

  it('formats the existing-routines replacement notice', () => {
    expect(replacePlanNotice(0)).toBeNull()
    expect(replacePlanNotice(1)).toBe('This replaces your current plan (1 routine).')
    expect(replacePlanNotice(4)).toBe('This replaces your current plan (4 routines).')
  })
})
