import { describe, expect, it } from 'vitest'
import {
  cleanProgressionRules,
  PROGRESSION_RULE_OPTIONS,
  PROGRESSION_RULES,
  ruleForLift,
  withLiftRule,
  type ProgressionRule,
} from './progressionRules'

describe('PROGRESSION_RULES metadata', () => {
  it('defines the three plain-language rules in order without jargon or hype', () => {
    expect(PROGRESSION_RULES.map((r) => [r.value, r.label])).toEqual([
      ['double', 'Reps first'],
      ['linear', 'Every session'],
      ['hold', 'Hold steady'],
    ])
    expect(PROGRESSION_RULE_OPTIONS).toEqual([
      ['double', 'Reps first'],
      ['linear', 'Every session'],
      ['hold', 'Hold steady'],
    ])
    for (const r of PROGRESSION_RULES) {
      expect(r.description).not.toMatch(/RPE|RIR|!/i)
    }
  })
})

describe('cleanProgressionRules', () => {
  it('returns an empty object for null, primitives, arrays, and invalid values', () => {
    expect(cleanProgressionRules(undefined)).toEqual({})
    expect(cleanProgressionRules(null)).toEqual({})
    expect(cleanProgressionRules('linear')).toEqual({})
    expect(cleanProgressionRules(42)).toEqual({})
    expect(cleanProgressionRules(['linear'])).toEqual({})
  })

  it('drops default double entries, empty keys, prototype keys, and unknown rule strings', () => {
    const dirty = JSON.parse(
      '{"barbell_bench_press":"linear","pull_up":"hold","barbell_back_squat":"double","bad_str":"rpe","bad_num":1,"bad_null":null,"":"linear","__proto__":"linear","constructor":"hold"}',
    )
    expect(cleanProgressionRules(dirty)).toEqual({
      barbell_bench_press: 'linear',
      pull_up: 'hold',
    })
  })
})

describe('ruleForLift and withLiftRule', () => {
  it('defaults missing or invalid entries to double and ignores Object prototype keys', () => {
    expect(ruleForLift(undefined, 'barbell_bench_press')).toBe('double')
    expect(ruleForLift({}, 'barbell_bench_press')).toBe('double')
    expect(ruleForLift({ barbell_bench_press: 'linear' }, 'barbell_bench_press')).toBe('linear')
    expect(ruleForLift({ pull_up: 'hold' }, 'pull_up')).toBe('hold')
    expect(ruleForLift({ bad: 'bogus' as ProgressionRule }, 'bad')).toBe('double')
    expect(ruleForLift({}, 'toString')).toBe('double')
    expect(ruleForLift({}, 'constructor')).toBe('double')
  })

  it('adds, updates, and removes entries immutably without storing double defaults', () => {
    const original: Record<string, ProgressionRule> = { barbell_bench_press: 'linear' }
    const added = withLiftRule(original, 'pull_up', 'hold')
    expect(added).toEqual({ barbell_bench_press: 'linear', pull_up: 'hold' })
    expect(original).toEqual({ barbell_bench_press: 'linear' })

    const switched = withLiftRule(added, 'barbell_bench_press', 'hold')
    expect(switched).toEqual({ barbell_bench_press: 'hold', pull_up: 'hold' })

    const reset = withLiftRule(switched, 'barbell_bench_press', 'double')
    expect(reset).toEqual({ pull_up: 'hold' })
    expect('barbell_bench_press' in reset).toBe(false)
  })
})
