import { EQUIPMENT } from '../../data/equipment'
import { GYM_PRESETS } from '../../data/gymPresets'
import { LIFTS } from '../../data/lifts'
import type { BodyFigure, Exercise, RoutineSlot, Settings } from '../../db'
import {
  DAY_OPTIONS,
  GOALS,
  normalizeTuning,
  type DaysPerWeek,
  type GoalId,
  type MatchInput,
  type ScheduleTuning,
  type Swap,
} from '../../lib/matcher'

export type ExperienceId = 'new' | 'some' | 'experienced'

export interface OnboardingAnswers {
  days: DaysPerWeek | null
  experience: ExperienceId | null
  goal: GoalId | null
  gymId: string | null
}

export type StepId = 'days' | 'experience' | 'goal' | 'gym' | 'figure' | 'name'

export interface SurveyStep {
  id: StepId
  question: string
  isComplete: (answers: OnboardingAnswers, resolvedGymId: string | null, selectedFigure?: BodyFigure | null) => boolean
}

/** Ordered survey steps: four training inputs, muscle-map body preference (drawing only), and optional first name. */
export const SURVEY_STEPS: readonly SurveyStep[] = [
  { id: 'days', question: 'How many days a week?', isComplete: (a) => a.days !== null },
  { id: 'experience', question: 'How much have you lifted?', isComplete: (a) => a.experience !== null },
  { id: 'goal', question: 'What is the priority?', isComplete: (a) => a.goal !== null },
  { id: 'gym', question: 'Where do you train?', isComplete: (_a, resolvedGymId) => resolvedGymId !== null },
  { id: 'figure', question: 'Which body should the muscle map show?', isComplete: (_a, _g, fig) => fig !== null && fig !== undefined },
  { id: 'name', question: 'What should your coach call you?', isComplete: () => true },
]

export interface ChoiceOption<T extends string> {
  id: T
  name: string
  description: string
}

// Only "new" maps to a tuning key (beginner); the matcher has no finer experience levels.
export const EXPERIENCE_OPTIONS: readonly ChoiceOption<ExperienceId>[] = [
  { id: 'new', name: 'New, or coming back after a break', description: 'Lower starting sets while you build up.' },
  { id: 'some', name: 'Some experience', description: 'A year or so of regular lifting.' },
  { id: 'experienced', name: 'Experienced', description: 'Several years of regular lifting.' },
]

export const GOAL_DESCRIPTIONS: Record<GoalId, string> = {
  balanced: 'Even weekly work across upper and lower body, with heavy compounds first.',
  upper: 'More weekly sets for chest, back, shoulders, and arms while keeping legs steady.',
  lower: 'More weekly sets for quads, hamstrings, and glutes alongside steady upper-body work.',
  strength: 'Heavy lower-rep barbell compounds first, with focused accessory work to support them.',
}

export interface GymOption {
  id: string
  name: string
  equipmentIds: readonly string[]
  fromFallback: boolean
}

export const FALLBACK_GYMS: readonly GymOption[] = GYM_PRESETS.map((p) => ({
  id: p.id,
  name: p.name,
  equipmentIds: p.equipmentIds,
  fromFallback: true,
}))

const LIFTS_BY_ID: ReadonlyMap<string, Exercise> = new Map(LIFTS.map((l) => [l.id, l]))

export function sameEquipmentSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const setA = new Set(a)
  if (setA.size !== b.length) return false
  return b.every((id) => setA.has(id))
}

export function gymSubtitle(gym: { id: string; equipmentIds: readonly string[] }): string {
  const preset = GYM_PRESETS.find((p) => p.id === gym.id)
  if (preset && sameEquipmentSet(gym.equipmentIds, preset.equipmentIds)) return preset.blurb
  return `${gym.equipmentIds.length} of ${EQUIPMENT.length} items`
}

export function parseDays(value: number): DaysPerWeek | null {
  return (DAY_OPTIONS as readonly number[]).includes(value) ? (value as DaysPerWeek) : null
}

export function parseGoal(value: string): GoalId | null {
  return GOALS.some((g) => g.id === value) ? (value as GoalId) : null
}

const BODY_FIGURES: readonly BodyFigure[] = ['female', 'mixed', 'male']

export function parseBodyFigure(value: unknown): BodyFigure | null {
  return typeof value === 'string' && (BODY_FIGURES as readonly string[]).includes(value) ? (value as BodyFigure) : null
}

/** Build the matcher input from training answers only (never includes display preferences such as bodyFigure). */
export function buildMatchInput(
  days: DaysPerWeek,
  goal: GoalId,
  equipment: readonly string[],
  tuning: ScheduleTuning,
  hiddenIds?: ReadonlySet<string>,
): MatchInput {
  const savedTuning = normalizeTuning(tuning)
  return {
    days,
    goal,
    equipment,
    ...(savedTuning ? { tuning: savedTuning } : {}),
    ...(hiddenIds && hiddenIds.size > 0 ? { hiddenIds } : {}),
  }
}

/** Build the saved onboardingProfile from training answers only (never includes display preferences such as bodyFigure). */
export function buildOnboardingProfile(
  daysPerWeek: DaysPerWeek,
  focus: GoalId,
  equipment: readonly string[],
  tuning: ScheduleTuning,
): NonNullable<Settings['onboardingProfile']> {
  const savedTuning = normalizeTuning(tuning)
  return {
    daysPerWeek,
    focus,
    equipment: [...equipment],
    ...(savedTuning ? { tuning: savedTuning } : {}),
  }
}

export function findMatchingGymId(equipment: readonly string[], gyms: readonly GymOption[]): string | null {
  return gyms.find((g) => sameEquipmentSet(g.equipmentIds, equipment))?.id ?? null
}

export function liftById(id: string): Exercise | undefined {
  return LIFTS_BY_ID.get(id)
}

export function liftName(id: string): string {
  return LIFTS_BY_ID.get(id)?.name ?? id
}

export function formatScheme(slot: Pick<RoutineSlot, 'targetSets' | 'repMin' | 'repMax'>): string {
  const reps = slot.repMin === slot.repMax ? String(slot.repMin) : `${slot.repMin}\u2013${slot.repMax}`
  return `${slot.targetSets} \u00d7 ${reps}`
}

export function formatSwap(swap: Swap): string {
  const wanted = liftName(swap.wantedId)
  return swap.gotId ? `${wanted}, swapped for ${liftName(swap.gotId)}` : `${wanted}, left out`
}

export function replacePlanNotice(routineCount: number): string | null {
  if (routineCount <= 0) return null
  return `This replaces your current plan (${routineCount} ${routineCount === 1 ? 'routine' : 'routines'}).`
}
