/** Per-lift progression rule. Missing entries default to `'double'` (Reps first). */
export type ProgressionRule = 'double' | 'linear' | 'hold'

export interface ProgressionRuleMeta {
  value: ProgressionRule
  label: string
  description: string
}

export const PROGRESSION_RULES: readonly ProgressionRuleMeta[] = [
  {
    value: 'double',
    label: 'Reps first',
    description: 'Hit the top of your rep range on every working set, then add weight.',
  },
  {
    value: 'linear',
    label: 'Every session',
    description: 'Hit at least the bottom of your rep range on every working set to add weight next session.',
  },
  {
    value: 'hold',
    label: 'Hold steady',
    description: 'Keep the weight where it is. Progression and stall resets stay off for this lift.',
  },
]

export const PROGRESSION_RULE_OPTIONS: readonly [ProgressionRule, string][] = PROGRESSION_RULES.map(
  (r) => [r.value, r.label] as [ProgressionRule, string],
)

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const isNonDefaultRule = (v: unknown): v is 'linear' | 'hold' => v === 'linear' || v === 'hold'

/** Sanitizes an unknown/imported map of per-lift rules, keeping only valid non-default entries (`'linear' | 'hold'`). */
export function cleanProgressionRules(raw: unknown): Record<string, ProgressionRule> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, ProgressionRule> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!key || FORBIDDEN_KEYS.has(key)) continue
    if (isNonDefaultRule(value)) out[key] = value
  }
  return out
}

/** Resolves the effective progression rule for `exerciseId` (defaults to `'double'`). */
export function ruleForLift(
  rules: Record<string, ProgressionRule> | undefined,
  exerciseId: string,
): ProgressionRule {
  if (!rules || !exerciseId || FORBIDDEN_KEYS.has(exerciseId)) return 'double'
  if (!Object.prototype.hasOwnProperty.call(rules, exerciseId)) return 'double'
  const value = rules[exerciseId]
  return isNonDefaultRule(value) ? value : 'double'
}

/** Returns a new clean rule map with `exerciseId` set to `rule` (removing the key when set back to `'double'`). */
export function withLiftRule(
  rules: Record<string, ProgressionRule> | undefined,
  exerciseId: string,
  rule: ProgressionRule,
): Record<string, ProgressionRule> {
  const next = cleanProgressionRules(rules)
  if (!exerciseId || FORBIDDEN_KEYS.has(exerciseId)) return next
  if (isNonDefaultRule(rule)) next[exerciseId] = rule
  else delete next[exerciseId]
  return next
}
