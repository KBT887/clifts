import { EQUIPMENT } from '../../data/equipment'
import { cleanFirstName } from '../../lib/encourage'
import { GYM_PRESETS } from '../../data/gymPresets'
import { LIFTS } from '../../data/lifts'
import type { BodyFigure, Exercise, RoutineSlot, Settings } from '../../db'
import {
  DAY_OPTIONS,
  GOALS,
  normalizeTuning,
  type DaysPerWeek,
  type ExistingRoutineInput,
  type GoalId,
  type MatchInput,
  type ScheduleTuning,
  type Swap,
} from '../../lib/matcher'
import { LB_PER_KG, toKg, type Unit } from '../../lib/units'

export type ExperienceId = 'new' | 'some' | 'experienced'
export type SplitMode = 'keep' | 'fresh'
export type GoalIntent = 'muscle' | 'strength' | 'lean'
export type MuscleFocus = 'balanced' | 'upper' | 'lower'

export interface OnboardingAnswers {
  days: DaysPerWeek | null
  experience: ExperienceId | null
  goal: GoalId | null
  gymId: string | null
}

export type StepId = 'days' | 'experience' | 'currentSplit' | 'goal' | 'gym' | 'figure' | 'stats' | 'name'
export type SurveyPhase = 'plan' | 'personalize'

export interface SurveyStep {
  id: StepId
  phase: SurveyPhase
  phaseIndex: number
  phaseTotal: number
  question: string
  subtitle?: string
  isComplete: (
    answers: OnboardingAnswers,
    resolvedGymId: string | null,
    selectedFigure?: BodyFigure | null,
    statsValid?: boolean,
    firstName?: string,
  ) => boolean
}

/** Ordered 7-step two-phase survey: 4 required plan inputs + 3 personalize steps (body and stats optional, first name required). */
export const SURVEY_STEPS: readonly SurveyStep[] = [
  {
    id: 'days',
    phase: 'plan',
    phaseIndex: 1,
    phaseTotal: 4,
    question: 'How many days a week can you lift?',
    subtitle: 'Pick what fits a normal week. Already lifting? You can keep your own split next.',
    isComplete: (a) => a.days !== null,
  },
  {
    id: 'experience',
    phase: 'plan',
    phaseIndex: 2,
    phaseTotal: 4,
    question: 'How long have you been lifting consistently?',
    subtitle: 'Sets your starting volume and how much coaching detail Theo and Tess give.',
    isComplete: (a) => a.experience !== null,
  },
  {
    id: 'goal',
    phase: 'plan',
    phaseIndex: 3,
    phaseTotal: 4,
    question: 'What is your main goal?',
    subtitle: 'Shapes your rep ranges, set volume, and how Theo and Tess coach you.',
    isComplete: (a) => a.goal !== null,
  },
  {
    id: 'gym',
    phase: 'plan',
    phaseIndex: 4,
    phaseTotal: 4,
    question: 'Where do you train?',
    subtitle: 'Matches your plan to the equipment you actually have.',
    isComplete: (_a, resolvedGymId) => resolvedGymId !== null,
  },
  {
    id: 'figure',
    phase: 'personalize',
    phaseIndex: 1,
    phaseTotal: 3,
    question: 'Which body should the muscle map show?',
    isComplete: (_a, _g, fig) => fig !== null && fig !== undefined,
  },
  {
    id: 'stats',
    phase: 'personalize',
    phaseIndex: 2,
    phaseTotal: 3,
    question: 'Your weight and height',
    subtitle: 'Optional. Pick your preferred unit for each independently.',
    isComplete: (_a, _g, _f, statsValid = true) => statsValid,
  },
  {
    id: 'name',
    phase: 'personalize',
    phaseIndex: 3,
    phaseTotal: 3,
    question: 'What should your coach call you?',
    isComplete: (_a, _g, _f, _s, firstName) => cleanFirstName(firstName) !== '',
  },
]

const CURRENT_SPLIT_STEP: SurveyStep = {
  id: 'currentSplit',
  phase: 'plan',
  phaseIndex: 3,
  phaseTotal: 5,
  question: 'How do you train right now?',
  subtitle: 'Keep your gym days and current split so we can fine tune it, or build a fresh plan.',
  isComplete: () => true,
}

/**
 * Beginners stay on the fast 4-step plan path; lifters already training consistently
 * get an extra step to keep and fine tune their current gym schedule and split.
 */
export function getSurveySteps(experience: ExperienceId | null): readonly SurveyStep[] {
  if (experience !== 'some' && experience !== 'experienced') return SURVEY_STEPS
  return [
    { ...SURVEY_STEPS[0], phaseIndex: 1, phaseTotal: 5 },
    { ...SURVEY_STEPS[1], phaseIndex: 2, phaseTotal: 5 },
    CURRENT_SPLIT_STEP,
    { ...SURVEY_STEPS[2], phaseIndex: 4, phaseTotal: 5 },
    { ...SURVEY_STEPS[3], phaseIndex: 5, phaseTotal: 5 },
    ...SURVEY_STEPS.slice(4),
  ]
}

export const DAY_DESCRIPTIONS: Record<DaysPerWeek, string> = {
  2: 'Full body \u00b7 tight schedule, hit every muscle twice',
  3: 'Full body \u00b7 classic Mon / Wed / Fri rhythm',
  4: 'Upper / Lower \u00b7 balanced strength and recovery',
  5: 'Push / Pull / Legs + Upper / Lower \u00b7 higher volume',
  6: 'Push / Pull / Legs twice \u00b7 dedicated daily focus',
}

export interface ChoiceOption<T extends string> {
  id: T
  name: string
  description: string
}

// Only "new" maps to a tuning key (beginner); the matcher has no finer experience levels.
export const EXPERIENCE_OPTIONS: readonly ChoiceOption<ExperienceId>[] = [
  {
    id: 'new',
    name: 'Starting out, or returning',
    description: 'New to weights or 3+ weeks off. Lighter starting sets and step-by-step cues.',
  },
  {
    id: 'some',
    name: 'Lifting consistently \u00b7 6 mo \u2013 2 yr',
    description: 'Comfortable with main lifts. Keep and fine tune your current split with steady weekly volume.',
  },
  {
    id: 'experienced',
    name: 'Experienced \u00b7 2+ years',
    description: 'Confident with barbell work and pacing. Keep and fine tune your current split at full working volume.',
  },
]

export const GOAL_DESCRIPTIONS: Record<GoalId, string> = {
  balanced: 'Even weekly work across upper and lower body, with heavy compounds first.',
  upper: 'More weekly sets for chest, back, shoulders, and arms while keeping legs steady.',
  lower: 'More weekly sets for quads, hamstrings, and glutes alongside steady upper-body work.',
  strength: 'Heavy lower-rep barbell compounds first, with focused accessory work to support them.',
}

export const MAIN_GOAL_OPTIONS: readonly ChoiceOption<GoalIntent>[] = [
  {
    id: 'muscle',
    name: 'Build muscle & physique',
    description: 'Bodybuilding volume in the 6\u201315 rep growth range across every major muscle.',
  },
  {
    id: 'strength',
    name: 'Get stronger',
    description: 'Heavy lower-rep barbell compounds first with full rest and focused support work.',
  },
  {
    id: 'lean',
    name: 'Lose weight & keep muscle',
    description: 'Recovery-friendly volume that protects your strength while cutting. Nutrition stays up to you.',
  },
]

export const MUSCLE_FOCUS_OPTIONS: readonly { id: MuscleFocus; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'upper', label: 'Upper body' },
  { id: 'lower', label: 'Lower & glutes' },
]

const GOAL_INTENTS: readonly GoalIntent[] = ['muscle', 'strength', 'lean']

export function parseGoalIntent(value: unknown): GoalIntent | null {
  return typeof value === 'string' && (GOAL_INTENTS as readonly string[]).includes(value) ? (value as GoalIntent) : null
}

export function resolveMatcherGoal(intent: GoalIntent | null, focus: MuscleFocus): GoalId | null {
  if (!intent) return null
  return intent === 'strength' ? 'strength' : focus
}

/** Restore Step 3 intent + optional muscle focus from a saved profile (including legacy profiles without goalIntent). */
export function intentFromSavedProfile(
  focus: GoalId | null,
  savedIntent?: unknown,
): { goalIntent: GoalIntent | null; muscleFocus: MuscleFocus } {
  const muscleFocus: MuscleFocus = focus === 'upper' || focus === 'lower' ? focus : 'balanced'
  const parsed = parseGoalIntent(savedIntent)
  if (parsed) return { goalIntent: parsed, muscleFocus }
  if (focus === 'strength') return { goalIntent: 'strength', muscleFocus: 'balanced' }
  if (focus !== null) return { goalIntent: 'muscle', muscleFocus }
  return { goalIntent: null, muscleFocus: 'balanced' }
}

export interface FigureChoice {
  id: BodyFigure
  label: string
  subLabel?: string
}

/** Showcase B 3-column order: Male (left), Prefer not to say / Shows both (center), Female (right). */
export const ONBOARDING_FIGURE_OPTIONS: readonly FigureChoice[] = [
  { id: 'male', label: 'Male' },
  { id: 'mixed', label: 'Prefer not to say', subLabel: 'Shows both' },
  { id: 'female', label: 'Female' },
]

export type OptionalWeightResult =
  | { empty: true; value: null }
  | { empty: false; value: number }
  | { error: string }

const MIN_WEIGHT_KG = 20
const MAX_WEIGHT_KG = 500

/** Validate optional body weight against bodyLog canonical bounds (20..500 kg / 45..1102 lb) without importing bodyLog. */
export function parseOptionalWeight(text: string, unit: Unit): OptionalWeightResult {
  const s = text.trim().replace(',', '.')
  if (s === '') return { empty: true, value: null }
  const lo = unit === 'lb' ? Math.ceil(MIN_WEIGHT_KG * LB_PER_KG) : MIN_WEIGHT_KG
  const hi = unit === 'lb' ? Math.floor(MAX_WEIGHT_KG * LB_PER_KG) : MAX_WEIGHT_KG
  const range = `Enter a value between ${lo} and ${hi} ${unit}.`
  if (!/^\d+(\.\d+)?$/.test(s)) return { error: range }
  const value = Number(s)
  const kg = toKg(value, unit)
  return Number.isFinite(value) && kg >= MIN_WEIGHT_KG && kg <= MAX_WEIGHT_KG ? { empty: false, value } : { error: range }
}

/** Convert an entered numeric body-weight string when toggling lb <-> kg; returns original text if blank or invalid. */
export function convertWeightText(text: string, from: Unit, to: Unit): string {
  if (from === to) return text
  const s = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(s)) return text
  const v = Number(s)
  if (!Number.isFinite(v) || v <= 0) return text
  const converted = from === 'lb' ? v / LB_PER_KG : v * LB_PER_KG
  return String(Number(converted.toFixed(1)))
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

const BODY_FIGURES: readonly BodyFigure[] = ['male', 'mixed', 'female']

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
  existingRoutine?: ExistingRoutineInput | null,
): MatchInput {
  const savedTuning = normalizeTuning(tuning)
  return {
    days,
    goal,
    equipment,
    ...(savedTuning ? { tuning: savedTuning } : {}),
    ...(hiddenIds && hiddenIds.size > 0 ? { hiddenIds } : {}),
    ...(existingRoutine ? { existingRoutine } : {}),
  }
}

/** Build the saved onboardingProfile from training answers only (never includes display preferences such as bodyFigure). */
export function buildOnboardingProfile(
  daysPerWeek: DaysPerWeek,
  focus: GoalId,
  equipment: readonly string[],
  tuning: ScheduleTuning,
  goalIntent?: GoalIntent | null,
  existingRoutine?: ExistingRoutineInput | null,
): NonNullable<Settings['onboardingProfile']> {
  const savedTuning = normalizeTuning(tuning)
  return {
    daysPerWeek,
    focus,
    equipment: [...equipment],
    ...(savedTuning ? { tuning: savedTuning } : {}),
    ...(goalIntent ? { goalIntent } : {}),
    ...(existingRoutine
      ? {
          existingRoutine: {
            splitId: existingRoutine.splitId,
            scheduleDays: [...existingRoutine.scheduleDays],
            dayFocuses: [...existingRoutine.dayFocuses],
            ...(existingRoutine.allowSpacingReorder !== undefined
              ? { allowSpacingReorder: Boolean(existingRoutine.allowSpacingReorder) }
              : {}),
          },
        }
      : {}),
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
