import { describe, expect, it } from 'vitest'
import { BODY_FIGURE_OPTIONS } from '../../data/bodyart'
import { EQUIPMENT } from '../../data/equipment'
import { GYM_PRESETS } from '../../data/gymPresets'
import { DAY_OPTIONS, GOALS, matchRoutine } from '../../lib/matcher'
import onboardingSrc from '../Onboarding.tsx?raw'
import goalStepSrc from './GoalStep.tsx?raw'
import planPreviewSrc from './PlanPreview.tsx?raw'
import statsStepSrc from './StatsStep.tsx?raw'
import {
  DAY_DESCRIPTIONS,
  EXPERIENCE_OPTIONS,
  FALLBACK_GYMS,
  GOAL_DESCRIPTIONS,
  MAIN_GOAL_OPTIONS,
  MUSCLE_FOCUS_OPTIONS,
  ONBOARDING_FIGURE_OPTIONS,
  SURVEY_STEPS,
  buildMatchInput,
  buildOnboardingProfile,
  convertWeightText,
  findMatchingGymId,
  formatScheme,
  formatSwap,
  getSurveySteps,
  gymSubtitle,
  intentFromSavedProfile,
  liftName,
  parseBodyFigure,
  parseDays,
  parseGoal,
  parseGoalIntent,
  parseOptionalWeight,
  replacePlanNotice,
  resolveMatcherGoal,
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
  it('accepts valid days, goals, and body figures and rejects unknown values', () => {
    expect(parseDays(4)).toBe(4)
    expect(parseDays(7)).toBeNull()
    expect(parseGoal('lower')).toBe('lower')
    expect(parseGoal('unknown')).toBeNull()
    expect(parseBodyFigure('male')).toBe('male')
    expect(parseBodyFigure('female')).toBe('female')
    expect(parseBodyFigure('mixed')).toBe('mixed')
    expect(parseBodyFigure('other')).toBeNull()
  })

  it('covers every day option and goal with non-empty plain descriptions', () => {
    for (const d of DAY_OPTIONS) {
      expect(DAY_DESCRIPTIONS[d].length).toBeGreaterThan(10)
    }
    for (const g of GOALS) {
      expect(GOAL_DESCRIPTIONS[g.id].length).toBeGreaterThan(10)
    }
  })

  it('aligns body figure options to Male, Both/Prefer not to say, Female left-to-right', () => {
    expect(BODY_FIGURE_OPTIONS).toEqual([
      ['male', 'Male'],
      ['mixed', 'Both'],
      ['female', 'Female'],
    ])
    expect(ONBOARDING_FIGURE_OPTIONS).toEqual([
      { id: 'male', label: 'Male' },
      { id: 'mixed', label: 'Prefer not to say', subLabel: 'Shows both' },
      { id: 'female', label: 'Female' },
    ])
  })

  it('lists all 7 two-phase survey steps in order with plain questions', () => {
    expect(SURVEY_STEPS.map((s) => s.id)).toEqual(['days', 'experience', 'goal', 'gym', 'figure', 'stats', 'name'])
    expect(SURVEY_STEPS.map((s) => `${s.phase}:${s.phaseIndex}/${s.phaseTotal}`)).toEqual([
      'plan:1/4',
      'plan:2/4',
      'plan:3/4',
      'plan:4/4',
      'personalize:1/3',
      'personalize:2/3',
      'personalize:3/3',
    ])
    expect(SURVEY_STEPS.map((s) => s.question)).toEqual([
      'How many days a week can you lift?',
      'How long have you been lifting consistently?',
      'What is your main goal?',
      'Where do you train?',
      'Which body should the muscle map show?',
      'Your weight and height',
      'What should your coach call you?',
    ])
    const empty = { days: null, experience: null, goal: null, gymId: null }
    expect(SURVEY_STEPS[0].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[0].isComplete({ ...empty, days: 3 }, null)).toBe(true)
    expect(SURVEY_STEPS[1].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[1].isComplete({ ...empty, experience: 'some' }, null)).toBe(true)
    expect(SURVEY_STEPS[2].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[2].isComplete({ ...empty, goal: 'balanced' }, null)).toBe(true)
    expect(SURVEY_STEPS[3].isComplete(empty, null)).toBe(false)
    expect(SURVEY_STEPS[3].isComplete(empty, 'gym_home')).toBe(true)
    // Body figure step requires an explicit choice (or Skip in header) so users never land on the wrong silhouette by accident.
    expect(SURVEY_STEPS[4].isComplete(empty, null, null)).toBe(false)
    expect(SURVEY_STEPS[4].isComplete(empty, null, 'male')).toBe(true)
    // Optional weight & height step is complete when blank/valid, blocked only on invalid out-of-range input.
    expect(SURVEY_STEPS[5].isComplete(empty, null, null, true)).toBe(true)
    expect(SURVEY_STEPS[5].isComplete(empty, null, null, false)).toBe(false)
    // First-name step is optional (matches Privacy Policy): blank, spaces, or a name can all continue.
    expect(SURVEY_STEPS[6].isComplete(empty, null)).toBe(true)
    expect(SURVEY_STEPS[6].isComplete(empty, null, null, true, '   ')).toBe(true)
    expect(SURVEY_STEPS[6].isComplete(empty, null, null, true, ' Sam ')).toBe(true)
  })

  it('maps main training goals and optional muscle focus cleanly and restores legacy profiles', () => {
    expect(MAIN_GOAL_OPTIONS.map((o) => o.id)).toEqual(['muscle', 'strength', 'lean'])
    expect(MUSCLE_FOCUS_OPTIONS.map((o) => o.id)).toEqual(['balanced', 'upper', 'lower'])
    expect(parseGoalIntent('muscle')).toBe('muscle')
    expect(parseGoalIntent('lean')).toBe('lean')
    expect(parseGoalIntent('other')).toBeNull()

    expect(resolveMatcherGoal(null, 'balanced')).toBeNull()
    expect(resolveMatcherGoal('muscle', 'upper')).toBe('upper')
    expect(resolveMatcherGoal('lean', 'lower')).toBe('lower')
    expect(resolveMatcherGoal('strength', 'lower')).toBe('strength')

    // Saved explicit goalIntent restores cleanly.
    expect(intentFromSavedProfile('lower', 'lean')).toEqual({ goalIntent: 'lean', muscleFocus: 'lower' })
    // Legacy profiles without goalIntent default cleanly.
    expect(intentFromSavedProfile('strength')).toEqual({ goalIntent: 'strength', muscleFocus: 'balanced' })
    expect(intentFromSavedProfile('upper')).toEqual({ goalIntent: 'muscle', muscleFocus: 'upper' })
    expect(intentFromSavedProfile('balanced')).toEqual({ goalIntent: 'muscle', muscleFocus: 'balanced' })
  })

  it('keeps beginners on 4 plan steps and adds currentSplit right after experience for active lifters', () => {
    expect(getSurveySteps(null).map((s) => s.id)).toEqual(['days', 'experience', 'goal', 'gym', 'figure', 'stats', 'name'])
    expect(getSurveySteps('new').map((s) => s.id)).toEqual(['days', 'experience', 'goal', 'gym', 'figure', 'stats', 'name'])

    for (const exp of ['some', 'experienced'] as const) {
      const steps = getSurveySteps(exp)
      expect(steps.map((s) => s.id)).toEqual(['days', 'experience', 'currentSplit', 'goal', 'gym', 'figure', 'stats', 'name'])
      expect(steps.map((s) => `${s.phase}:${s.phaseIndex}/${s.phaseTotal}`)).toEqual([
        'plan:1/5',
        'plan:2/5',
        'plan:3/5',
        'plan:4/5',
        'plan:5/5',
        'personalize:1/3',
        'personalize:2/3',
        'personalize:3/3',
      ])
    }

    const existing = {
      splitId: 'body_part' as const,
      scheduleDays: [0, 1, 3, 4],
      dayFocuses: ['back', 'chest', 'legs', 'shoulders_arms'] as const,
      experience: 'experienced' as const,
      allowSpacingReorder: true,
    }
    const input = buildMatchInput(4, 'balanced', GYM_PRESETS[0].equipmentIds, {}, undefined, existing)
    expect(input.existingRoutine).toEqual(existing)
    const profile = buildOnboardingProfile(4, 'balanced', GYM_PRESETS[0].equipmentIds, {}, 'muscle', existing)
    expect(profile.existingRoutine).toEqual({
      splitId: 'body_part',
      scheduleDays: [0, 1, 3, 4],
      dayFocuses: ['back', 'chest', 'legs', 'shoulders_arms'],
      allowSpacingReorder: true,
    })
  })

  it('offers three experience levels with clear tenure copy', () => {
    expect(EXPERIENCE_OPTIONS.map((o) => o.id)).toEqual(['new', 'some', 'experienced'])
    for (const o of EXPERIENCE_OPTIONS) expect(o.description.length).toBeGreaterThan(20)
  })

  it('validates optional body weight against canonical bounds and converts cleanly between lb and kg', () => {
    expect(parseOptionalWeight('', 'lb')).toEqual({ empty: true, value: null })
    expect(parseOptionalWeight('182', 'lb')).toEqual({ empty: false, value: 182 })
    expect(parseOptionalWeight('82,5', 'kg')).toEqual({ empty: false, value: 82.5 })
    expect(parseOptionalWeight('12', 'lb')).toHaveProperty('error')
    expect(parseOptionalWeight('1200', 'lb')).toHaveProperty('error')
    expect(parseOptionalWeight('19', 'kg')).toHaveProperty('error')
    expect(parseOptionalWeight('501', 'kg')).toHaveProperty('error')

    expect(convertWeightText('182', 'lb', 'kg')).toBe('82.6')
    expect(convertWeightText('82.5', 'kg', 'lb')).toBe('181.9')
    expect(convertWeightText('', 'lb', 'kg')).toBe('')
    expect(convertWeightText('abc', 'lb', 'kg')).toBe('abc')
  })

  it('never includes display or body stats in matcher input, keeps bodyLog lazy, hides duplicate beginner chip, and avoids restricted copy', () => {
    const forbidden = ['bodyFigure', 'figure', 'gender', 'sex', 'height', 'heightCm', 'weight']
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

    // Guard against bypassing the builders or statically importing bodyLog in Onboarding.tsx.
    expect(onboardingSrc).toContain('matchRoutine(buildMatchInput(')
    expect(onboardingSrc).toContain('buildOnboardingProfile(')
    expect(onboardingSrc).toContain('replacePlan(plan.days, profile)')
    expect(onboardingSrc).not.toMatch(/buildMatchInput\([^)]*bodyFigure/i)
    expect(onboardingSrc).not.toMatch(/buildOnboardingProfile\([^)]*bodyFigure/i)
    expect(onboardingSrc).not.toMatch(/updateSettings\(\{\s*bodyFigure/)
    expect(onboardingSrc).toContain('prefPatch.bodyFigure = figureToSave')
    expect(onboardingSrc).not.toMatch(/^import\s+.*from\s+['"]\.\.\/db\/bodyLog['"]/m)
    expect(onboardingSrc).toContain("import('../db/bodyLog')")

    const leanProfile = buildOnboardingProfile(4, 'lower', GYM_PRESETS[2].equipmentIds, { busyStretch: true }, 'lean')
    expect(Object.keys(leanProfile).sort()).toEqual(['daysPerWeek', 'equipment', 'focus', 'goalIntent', 'tuning'])
    expect(leanProfile.goalIntent).toBe('lean')
    for (const key of forbidden) expect(key in leanProfile).toBe(false)

    // Guard: StatsStep and GoalStep copy never mentions BMI or calories.
    expect(statsStepSrc).not.toMatch(/\b(bmi|calories?)\b/i)
    expect(goalStepSrc).not.toMatch(/\b(bmi|calories?|spot reduction|guaranteed)\b/i)

    // Guard: PlanPreview filters out duplicate beginner chip.
    expect(planPreviewSrc).toContain("opt.id !== 'beginner'")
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
