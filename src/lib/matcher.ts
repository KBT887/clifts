// CONTRACT STUB (Milestone 2). The exports and comments are the agreed interface: keep them, replace the bodies.
import type { PlanDay } from '../db/schema'

export const GOALS = [
  { id: 'balanced', name: 'Balanced strength and size' },
  { id: 'upper', name: 'Upper-body priority' },
  { id: 'lower', name: 'Lower-body and glute priority' },
  { id: 'strength', name: 'Pure barbell strength' },
] as const
export type GoalId = (typeof GOALS)[number]['id']

export const DAY_OPTIONS = [2, 3, 4, 5, 6] as const
export type DaysPerWeek = (typeof DAY_OPTIONS)[number]

export interface MatchInput {
  days: DaysPerWeek
  goal: GoalId
  /** A Gym Profile's checked equipment ids. Read only through availableEquipment / canDo. */
  equipment: readonly string[]
}

/** A lift the template wanted that this gym cannot do. `gotId` is null when the slot was dropped. */
export interface Swap {
  dayName: string
  wantedId: string
  gotId: string | null
}

export interface MatchedPlan {
  templateId: string
  templateName: string
  /** One entry per training day, `days.length === input.days`, each on its own `scheduleDay` (0 = Monday). */
  days: PlanDay[]
  swaps: Swap[]
}

/** Pure and deterministic: the same input always gives the same plan, and no slot needs equipment the gym lacks. */
export function matchRoutine(input: MatchInput): MatchedPlan {
  void input
  throw new Error('The routine matcher is not built yet.')
}

/** Everything wrong with a plan for this input; an empty list means valid. */
export function planProblems(plan: MatchedPlan, input: MatchInput): string[] {
  void plan
  void input
  throw new Error('The routine matcher is not built yet.')
}
