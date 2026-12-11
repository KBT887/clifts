import { describe, expect, it } from 'vitest'
import { EQUIPMENT } from '../../data/equipment'
import { GYM_PRESETS } from '../../data/gymPresets'
import { GOALS, matchRoutine } from '../../lib/matcher'
import onboardingSrc from '../Onboarding.tsx?raw'
import {
  EXPERIENCE_OPTIONS,
  FALLBACK_GYMS,
  GOAL_DESCRIPTIONS,
  LENGTH_OPTIONS,
  SURVEY_STEPS,
  buildMatchInput,
  buildOnboardingProfile,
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

  it('lists all 5 survey steps in order with plain questions', () => {
    expect(SURVEY_STEPS.map((s) => s.id)).toEqual(['days', 'experience', 'goal', 'length', 'gym'])
    expect(SURVEY_STEPS.map((s) => s.question)).toEqual([
      'How many days a week?',
      'How much have you lifted?',
      'What is the priority?',
      'How long is a workout?',
      'Where do you train?',
    ])
    const empty = { days: null, experience: null, goal: null, length: null, gymId: null }
    expect(SURVEY_STEPS[0].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[0].isComplete({ ...empty, days: 3 }, null)).toBe(true)
    expect(SURVEY_STEPS[1].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[1].isComplete({ ...empty, experience: 'some' }, null)).toBe(true)
    expect(SURVEY_STEPS[2].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[2].isComplete({ ...empty, goal: 'balanced' }, null)).toBe(true)
    expect(SURVEY_STEPS[3].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[3].isComplete({ ...empty, length: 'long' }, null)).toBe(true)
    expect(SURVEY_STEPS[4].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[4].isComplete(empty, 'gym_home')).toBe(true)
  })

  it('offers three experience levels and only the two lengths the matcher supports', () => {
    expect(EXPERIENCE_OPTIONS.map((o) => o.id)).toEqual(['new', 'some', 'experienced'])
    expect(LENGTH_OPTIONS.map((o) => o.name)).toEqual(['Up to 40 minutes', 'About an hour or more'])
    for (const o of [...EXPERIENCE_OPTIONS, ...LENGTH_OPTIONS]) expect(o.description.length).toBeGreaterThan(5)
  })

  it('never includes the body figure choice in matcher input or saved onboarding profile', () => {
    const forbidden = ['bodyFigure', 'figure', 'gender', 'sex']
    const baseInput = buildMatchInput(3, 'balanced', GYM_PRESETS[0].equipmentIds, {})
    expect(Object.keys(baseInput).sort()).toEqual(['days', 'equipment', 'goal'])
    for (const key of forbidden) expect(key in baseInput).toBe(false)
    expect(matchRoutine(baseInput).days).toHaveLength(3)

    const tunedInput = buildMatchInput(4, 'upper', GYM_PRESETS[1].equipmentIds, { shortSessions: true })
    expect(Object.keys(tunedInput).sort()).toEqual(['days', 'equipment', 'goal', 'tuning'])
    for (const key of forbidden) expect(key in tunedInput).toBe(false)

    const baseProfile = buildOnboardingProfile(3, 'balanced', GYM_PRESETS[0].equipmentIds, {})
    expect(Object.keys(baseProfile).sort()).toEqual(['daysPerWeek', 'equipment', 'focus'])
    for (const key of forbidden) expect(key in baseProfile).toBe(false)

    const tunedProfile = buildOnboardingProfile(4, 'lower', GYM_PRESETS[2].equipmentIds, { beginner: true })
    expect(Object.keys(tunedProfile).sort()).toEqual(['daysPerWeek', 'equipment', 'focus', 'tuning'])
    for (const key of forbidden) expect(key in tunedProfile).toBe(false)

    // Guard against bypassing the builders in Onboarding.tsx.
    expect(onboardingSrc).toContain('matchRoutine(buildMatchInput(')
    expect(onboardingSrc).toContain('buildOnboardingProfile(')
    expect(onboardingSrc).toContain('replacePlan(plan.days, profile)')
    expect(onboardingSrc).not.toMatch(/buildMatchInput\([^)]*bodyFigure/i)
    expect(onboardingSrc).not.toMatch(/buildOnboardingProfile\([^)]*bodyFigure/i)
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
